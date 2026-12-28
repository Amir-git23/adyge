import { Router } from 'express';
import { requireAuth } from '../auth/middleware.ts';
import { db } from '../db/db.ts';
import { getCaseWithChances, openCase, getDailyUsage } from './logic.ts';
import { AppError } from '../utils/errors.ts';
import { getBalance } from '../economy/wallet.ts';

export const casesRouter = Router();

casesRouter.get('/', requireAuth, (req, res) => {
  const rows = db.prepare(`
    SELECT c.*, ki.name as key_name, ki.color as key_color FROM cases c JOIN items ki ON ki.id = c.key_item_id
    WHERE c.active = 1 AND c.archived_at IS NULL ORDER BY c.id DESC
  `).all() as any[];

  res.json({
    cases: rows.map(c => {
      const k = db.prepare('SELECT quantity FROM user_inventory WHERE user_id = ? AND item_id = ?')
        .get(req.user!.userId, c.key_item_id) as any;
      const u = getDailyUsage(req.user!.userId, c.id);
      return {
        id: c.id, code: c.code, name: c.name, description: c.description,
        kind: c.kind || 'box',
        ticketPrice: c.ticket_price,
        color: c.color || c.key_color || null,
        keyItemId: c.key_item_id, keyName: c.key_name,
        keysOwned: k?.quantity ?? 0,
        dailyLimit: u.limit, dailyLimitUsed: u.used, dailyLimitRemaining: u.remaining,
        balance: getBalance(req.user!.userId),
      };
    }),
  });
});

casesRouter.get('/openings/me', requireAuth, (req, res) => {
  const limit = Math.min(Number(req.query.limit || 50), 200);
  const rows = db.prepare(`
    SELECT co.*, i.name as item_name, r.name as rarity_name, r.color as rarity_color, c.name as case_name
    FROM case_openings co
    JOIN items i ON i.id = co.item_id
    JOIN rarities r ON r.id = co.rarity_id
    JOIN cases c ON c.id = co.case_id
    WHERE co.user_id = ? AND co.revoked_at IS NULL
    ORDER BY co.created_at DESC LIMIT ?
  `).all(req.user!.userId, limit) as any[];
  res.json({
    openings: rows.map(r => ({
      id: r.id, caseId: r.case_id, caseName: r.case_name,
      itemId: r.item_id, itemName: r.item_name,
      rarityId: r.rarity_id, rarityName: r.rarity_name, rarityColor: r.rarity_color,
      pityTriggered: r.pity_triggered === 1, createdAt: r.created_at,
    })),
  });
});

casesRouter.get('/:id', requireAuth, (req, res, next) => {
  try {
    const c = getCaseWithChances(req.user!.userId, Number(req.params.id));
    if (!c) throw new AppError('NOT_FOUND', 'Кейс не найден', 404);
    res.json({ case: c });
  } catch (e) { next(e); }
});

casesRouter.post('/:id/open', requireAuth, (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const result = openCase(req.user!.userId, id);
    const io = (globalThis as any).__io;
    if (io) {
      io.to(`user:${req.user!.userId}`).emit('case:opened', {
        caseId: id, itemId: result.itemId, itemName: result.itemName,
        rarityId: result.rarityId, rarityName: result.rarityName, rarityColor: result.rarityColor,
        pityTriggered: result.pityTriggered, kind: result.kind,
      });
      io.to(`user:${req.user!.userId}`).emit('notification', {
        type: 'case_open', text: `Выпало: ${result.itemName} (${result.rarityName})`,
      });
      io.to(`user:${req.user!.userId}`).emit('balance:update', { balance: getBalance(req.user!.userId) });
    }
    res.json({ ok: true, result });
  } catch (e) { next(e); }
});