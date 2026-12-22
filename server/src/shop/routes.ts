import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../auth/middleware.ts';
import { db, tx } from '../db/db.ts';
import { debit } from '../economy/wallet.ts';
import { grantItem } from '../inventory/items.ts';
import { AppError } from '../utils/errors.ts';

export const shopRouter = Router();

function parsePreview(s: string | null): any {
  if (!s) return null;
  try { return JSON.parse(s); } catch { return null; }
}

shopRouter.get('/', (_req, res) => {
  const items = db.prepare(`
    SELECT i.*, r.name as rarity_name, r.color as rarity_color, r.sort_order as rarity_order
    FROM items i LEFT JOIN rarities r ON r.id = i.rarity_id
    WHERE i.in_shop = 1 AND i.active = 1 AND i.archived_at IS NULL
    ORDER BY i.category, r.sort_order DESC, i.price ASC
  `).all() as any[];

  res.json({
    items: items.map(r => ({
      id: r.id, code: r.code, name: r.name, description: r.description,
      category: r.category, rarityId: r.rarity_id, rarityName: r.rarity_name,
      rarityColor: r.rarity_color, rarityOrder: r.rarity_order,
      price: r.price, assetPath: r.asset_path,
      previewConfig: parsePreview(r.preview_config),
      soulbound: r.soulbound === 1,
    })),
  });
});

shopRouter.post('/buy', requireAuth, (req, res, next) => {
  try {
    const body = z.object({
      itemId: z.number().int(),
      quantity: z.number().int().positive().default(1),
    }).parse(req.body);

    const item = db.prepare('SELECT * FROM items WHERE id = ?').get(body.itemId) as any;
    if (!item || item.in_shop !== 1 || item.active !== 1 || item.archived_at !== null) {
      throw new AppError('ITEM_NOT_FOUND', 'Товар недоступен', 404);
    }
    if (item.price == null || item.price <= 0) throw new AppError('VALIDATION', 'Товар без цены', 422);

    const total = item.price * body.quantity;
    let newBalance = 0;

    tx(() => {
      const t = debit(req.user!.userId, total, {
        reason: 'purchase', sourceType: 'shop', sourceId: item.id,
        note: `${body.quantity}x ${item.name}`,
      });
      newBalance = t.balanceAfter;
      grantItem(req.user!.userId, item.id, body.quantity, 'shop', item.id);
    });

    const io = (globalThis as any).__io;
    if (io) {
      io.to(`user:${req.user!.userId}`).emit('balance:update', { balance: newBalance });
      io.to(`user:${req.user!.userId}`).emit('notification', {
        type: 'purchase', text: `Куплено: ${item.name}${body.quantity > 1 ? ` ×${body.quantity}` : ''}`,
      });
    }
    res.json({ ok: true, newBalance });
  } catch (e) { next(e); }
});