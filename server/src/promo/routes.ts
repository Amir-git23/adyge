import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../auth/middleware.ts';
import { db, now, tx } from '../db/db.ts';
import { credit } from '../economy/wallet.ts';
import { grantItem } from '../inventory/items.ts';
import { AppError } from '../utils/errors.ts';

export const promoRouter = Router();

promoRouter.post('/redeem', requireAuth, (req, res, next) => {
  try {
    const body = z.object({ code: z.string().min(1).max(64) }).parse(req.body);
    const code = body.code.trim().toUpperCase();

    const promo = db.prepare('SELECT * FROM promo_codes WHERE code = ?').get(code) as any;
    if (!promo || promo.active !== 1) throw new AppError('PROMO_INVALID', 'Промокод недействителен', 404);
    if (promo.expires_at && promo.expires_at < now()) throw new AppError('PROMO_INVALID', 'Срок истёк', 422);
    if (promo.max_activations != null && promo.used_count >= promo.max_activations)
      throw new AppError('PROMO_INVALID', 'Лимит активаций исчерпан', 422);

    const used = db.prepare('SELECT COUNT(*) as c FROM promo_redemptions WHERE promo_id = ? AND user_id = ? AND revoked_at IS NULL')
      .get(promo.id, req.user!.userId) as any;
    if (used.c >= (promo.per_user_limit ?? 1)) throw new AppError('PROMO_INVALID', 'Вы уже активировали этот код', 422);

    const ts = now();
    let newBalance: number | null = null;
    tx(() => {
      db.prepare('INSERT INTO promo_redemptions (promo_id, user_id, redeemed_at) VALUES (?,?,?)').run(promo.id, req.user!.userId, ts);
      db.prepare('UPDATE promo_codes SET used_count = used_count + 1 WHERE id = ?').run(promo.id);
      if ((promo.type === 'currency' || promo.type === 'combo') && promo.currency_amount > 0) {
        const t = credit(req.user!.userId, promo.currency_amount, {
          reason: 'promo', sourceType: 'promo', sourceId: promo.id, note: `Промокод ${code}`,
        });
        newBalance = t.balanceAfter;
      }
      if ((promo.type === 'item' || promo.type === 'combo') && promo.item_id) {
        grantItem(req.user!.userId, promo.item_id, promo.item_quantity || 1, 'promo', promo.id);
      }
    });
    const io = (globalThis as any).__io;
    if (io && newBalance !== null) io.to(`user:${req.user!.userId}`).emit('balance:update', { balance: newBalance });

    res.json({ ok: true, promo: { type: promo.type, currencyAmount: promo.currency_amount, itemId: promo.item_id, itemQuantity: promo.item_quantity } });
  } catch (e) { next(e); }
});