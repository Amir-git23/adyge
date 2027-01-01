import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../auth/middleware.ts';
import { db, now, tx } from '../db/db.ts';
import { credit } from '../economy/wallet.ts';
import { broadcastRoomState } from '../rooms/manager.ts';
import { AppError } from '../utils/errors.ts';

export const inventoryRouter = Router();

/** После смены экипировки: владельцу — событие (телефон сразу обновляет тему, аватар, титул),
 *  а комнате — свежее состояние (ТВ и остальные игроки сразу видят новый облик игрока) */
function notifyEquipped(userId: number) {
  const io = (globalThis as any).__io;
  if (!io) return;
  const rows = db.prepare('SELECT slot, item_id FROM user_equipped WHERE user_id = ?').all(userId) as Array<{ slot: string; item_id: number }>;
  io.to(`user:${userId}`).emit('equipped:changed', { equipped: Object.fromEntries(rows.map(r => [r.slot, r.item_id])) });
  const rooms = db.prepare('SELECT DISTINCT room_id FROM room_players WHERE user_id = ? AND left_at IS NULL').all(userId) as Array<{ room_id: number }>;
  for (const r of rooms) broadcastRoomState(r.room_id);
}

function parsePreview(s: string | null): any {
  if (!s) return null;
  try { return JSON.parse(s); } catch { return null; }
}

inventoryRouter.get('/', requireAuth, (req, res) => {
  const rows = db.prepare(`
    SELECT ui.item_id, ui.quantity, ui.source, ui.granted_at,
      i.*, r.name as rarity_name, r.color as rarity_color, r.sort_order as rarity_order
    FROM user_inventory ui
    JOIN items i ON i.id = ui.item_id
    LEFT JOIN rarities r ON r.id = i.rarity_id
    WHERE ui.user_id = ?
    ORDER BY r.sort_order DESC, i.name ASC
  `).all(req.user!.userId) as any[];
  const equipped = db.prepare('SELECT slot, item_id FROM user_equipped WHERE user_id = ?')
    .all(req.user!.userId) as Array<{ slot: string; item_id: number }>;
  const eqMap: Record<string, number> = {};
  for (const e of equipped) eqMap[e.slot] = e.item_id;

  res.json({
    items: rows.map(r => ({
      itemId: r.item_id, quantity: r.quantity, source: r.source, grantedAt: r.granted_at,
      code: r.code, name: r.name, description: r.description, category: r.category,
      rarityId: r.rarity_id, rarityName: r.rarity_name,
      rarityColor: r.rarity_color, rarityOrder: r.rarity_order,
      assetPath: r.asset_path, sellPrice: r.sell_price,
      previewConfig: parsePreview(r.preview_config),
      soulbound: r.soulbound === 1, archived: r.archived_at !== null,
    })),
    equipped: eqMap,
  });
});

inventoryRouter.post('/sell', requireAuth, (req, res, next) => {
  try {
    const body = z.object({
      itemId: z.number().int(),
      quantity: z.number().int().positive(),
    }).parse(req.body);

    const item = db.prepare('SELECT * FROM items WHERE id = ?').get(body.itemId) as any;
    if (!item) throw new AppError('ITEM_NOT_FOUND', 'Предмет не найден', 404);
    if (item.sell_price == null || item.sell_price <= 0) throw new AppError('VALIDATION', 'Предмет не продаётся', 422);
    if (item.soulbound === 1) throw new AppError('FORBIDDEN', 'soulbound — продать нельзя', 403);

    const inv = db.prepare('SELECT quantity FROM user_inventory WHERE user_id = ? AND item_id = ?')
      .get(req.user!.userId, body.itemId) as { quantity: number } | undefined;
    if (!inv) throw new AppError('ITEM_NOT_FOUND', 'Нет в инвентаре', 404);
    if (inv.quantity < body.quantity) throw new AppError('VALIDATION', 'Недостаточно экземпляров', 422);
    if (inv.quantity - body.quantity < 1) throw new AppError('VALIDATION', 'Нельзя продать последний экземпляр', 422);

    const total = item.sell_price * body.quantity;
    const ts = now();
    let newBalance = 0;

    tx(() => {
      db.prepare('UPDATE user_inventory SET quantity = quantity - ? WHERE user_id = ? AND item_id = ?')
        .run(body.quantity, req.user!.userId, body.itemId);
      const t = credit(req.user!.userId, total, {
        reason: 'sale', sourceType: 'sale', note: `${body.quantity}x ${item.name}`,
      });
      newBalance = t.balanceAfter;
      db.prepare('INSERT INTO sales (user_id,item_id,quantity,unit_price,total,transaction_id,created_at) VALUES (?,?,?,?,?,?,?)')
        .run(req.user!.userId, body.itemId, body.quantity, item.sell_price, total, t.id, ts);
    });

    const io = (globalThis as any).__io;
    if (io) io.to(`user:${req.user!.userId}`).emit('balance:update', { balance: newBalance });

    res.json({ ok: true, total, newBalance });
  } catch (e) { next(e); }
});

inventoryRouter.post('/equip', requireAuth, (req, res, next) => {
  try {
    const body = z.object({
      slot: z.string().min(1).max(64),
      itemId: z.number().int().nullable(),
    }).parse(req.body);

    if (body.itemId === null) {
      db.prepare('DELETE FROM user_equipped WHERE user_id = ? AND slot = ?').run(req.user!.userId, body.slot);
      notifyEquipped(req.user!.userId);
      return res.json({ ok: true });
    }

    const inv = db.prepare('SELECT 1 FROM user_inventory WHERE user_id = ? AND item_id = ?').get(req.user!.userId, body.itemId);
    if (!inv) throw new AppError('ITEM_NOT_FOUND', 'Нет в инвентаре', 404);

    const item = db.prepare('SELECT category, preview_config FROM items WHERE id = ?').get(body.itemId) as { category: string; preview_config: string | null };
    let cfg: any = null;
    try { cfg = item.preview_config ? JSON.parse(item.preview_config) : null; } catch {}

    if (body.slot === 'theme' || body.slot.startsWith('theme:')) {
      if (item.category !== 'cosmetic_theme') {
        throw new AppError('VALIDATION', 'Слот темы требует косметическую тему', 422);
      }
      const appliesTo = cfg?.appliesTo || 'global';
      if (body.slot === 'theme') {
        if (appliesTo !== 'global') {
          throw new AppError('VALIDATION', `Эта тема для игры ${appliesTo} — используйте слот theme:${appliesTo}`, 422);
        }
      } else {
        const gameId = body.slot.slice('theme:'.length);
        if (appliesTo !== 'global' && appliesTo !== gameId) {
          throw new AppError('VALIDATION', `Тема предназначена для игры ${appliesTo}`, 422);
        }
      }
    } else {
      const expected: Record<string, string> = {
        emote_set: 'cosmetic_emote',
        animation_set: 'cosmetic_animation',
        avatar: 'avatar',
        title: 'title',
        tank_camouflage: 'tank_camouflage',
      };
      const exp = expected[body.slot];
      if (!exp) throw new AppError('VALIDATION', `Неизвестный слот ${body.slot}`, 422);
      if (item.category !== exp) throw new AppError('VALIDATION', `Слот ${body.slot} требует ${exp}`, 422);
    }

    db.prepare(`INSERT INTO user_equipped (user_id,slot,item_id,equipped_at) VALUES (?,?,?,?)
      ON CONFLICT(user_id, slot) DO UPDATE SET item_id = excluded.item_id, equipped_at = excluded.equipped_at`)
      .run(req.user!.userId, body.slot, body.itemId, now());

    notifyEquipped(req.user!.userId);
    res.json({ ok: true });
  } catch (e) { next(e); }
});