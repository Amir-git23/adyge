import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin } from '../auth/middleware.ts';
import { db, now } from '../db/db.ts';
import { AppError } from '../utils/errors.ts';

export const adminPromosRouter = Router();
adminPromosRouter.use(requireAdmin);

adminPromosRouter.get('/', (_req, res) => {
  const rows = db.prepare('SELECT * FROM promo_codes ORDER BY id DESC').all() as any[];
  res.json({ promos: rows.map(r => ({
    id: r.id, code: r.code, type: r.type,
    currencyAmount: r.currency_amount, itemId: r.item_id, itemQuantity: r.item_quantity,
    maxActivations: r.max_activations, perUserLimit: r.per_user_limit,
    usedCount: r.used_count, expiresAt: r.expires_at, active: r.active === 1, createdAt: r.created_at,
  })) });
});

adminPromosRouter.post('/', (req, res, next) => {
  try {
    const b = z.object({
      code: z.string().min(2).max(64),
      type: z.enum(['currency', 'item', 'combo']),
      currencyAmount: z.number().int().positive().nullable().optional(),
      itemId: z.number().int().nullable().optional(),
      itemQuantity: z.number().int().positive().nullable().optional(),
      maxActivations: z.number().int().positive().nullable().optional(),
      perUserLimit: z.number().int().positive().default(1),
      expiresAt: z.number().int().nullable().optional(),
    }).parse(req.body);

    const code = b.code.trim().toUpperCase();
    if (db.prepare('SELECT id FROM promo_codes WHERE code = ?').get(code)) throw new AppError('CONFLICT', 'Код занят', 409);
    if ((b.type === 'currency' || b.type === 'combo') && !b.currencyAmount) throw new AppError('VALIDATION', 'Нужна сумма', 422);
    if ((b.type === 'item' || b.type === 'combo') && !b.itemId) throw new AppError('VALIDATION', 'Нужен предмет', 422);

    const i = db.prepare(`INSERT INTO promo_codes (code,type,currency_amount,item_id,item_quantity,max_activations,per_user_limit,expires_at,active,created_by,created_at)
      VALUES (?,?,?,?,?,?,?,?,1,?,?)`)
      .run(code, b.type, b.currencyAmount ?? null, b.itemId ?? null, b.itemQuantity ?? null,
        b.maxActivations ?? null, b.perUserLimit ?? 1, b.expiresAt ?? null, req.adminUser!.userId, now());
    res.json({ ok: true, id: Number(i.lastInsertRowid) });
  } catch (e) { next(e); }
});

adminPromosRouter.patch('/:id', (req, res, next) => {
  try {
    const b = z.object({ active: z.boolean().optional() }).parse(req.body);
    if (b.active !== undefined) db.prepare('UPDATE promo_codes SET active = ? WHERE id = ?').run(b.active ? 1 : 0, Number(req.params.id));
    res.json({ ok: true });
  } catch (e) { next(e); }
});

adminPromosRouter.post('/:id/revoke-redemption/:rid', (req, res, next) => {
  try {
    const rid = Number(req.params.rid);
    const r = db.prepare('SELECT * FROM promo_redemptions WHERE id = ?').get(rid) as any;
    if (!r) throw new AppError('NOT_FOUND', 'Не найдено', 404);
    if (r.revoked_at) throw new AppError('CONFLICT', 'Уже отозвано', 409);
    db.prepare('UPDATE promo_redemptions SET revoked_at = ?, revoked_by = ? WHERE id = ?').run(now(), req.adminUser!.userId, rid);
    res.json({ ok: true });
  } catch (e) { next(e); }
});