import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin } from '../auth/middleware.ts';
import { db, now, tx } from '../db/db.ts';
import { debit } from '../economy/wallet.ts';
import { grantItem } from '../inventory/items.ts';
import { consumeConfirmation } from '../confirmation/codes.ts';
import { AppError } from '../utils/errors.ts';

export const revertsRouter = Router();
revertsRouter.use(requireAdmin);

revertsRouter.post('/sales/:id', (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const body = z.object({ reason: z.string().min(1), confirmationCode: z.string() }).parse(req.body);
    const sale = db.prepare('SELECT * FROM sales WHERE id = ?').get(id) as any;
    if (!sale) throw new AppError('NOT_FOUND', 'Продажа не найдена', 404);
    if (sale.revoked_at) throw new AppError('CONFLICT', 'Уже отозвана', 409);

    consumeConfirmation(
      req.adminUser!.userId,
      'revoke_sale',
      { saleId: id, reason: body.reason },
      body.confirmationCode,
    );

    const ts = now();
    tx(() => {
      grantItem(sale.user_id, sale.item_id, sale.quantity, 'admin', id, req.adminUser!.userId);
      debit(sale.user_id, sale.total, {
        reason: 'refund', sourceType: 'sale', sourceId: id,
        adminId: req.adminUser!.userId, note: body.reason, allowNegative: true,
      });
      db.prepare('UPDATE sales SET revoked_at = ?, revoked_by = ? WHERE id = ?')
        .run(ts, req.adminUser!.userId, id);
      db.prepare(`
        INSERT INTO admin_audit_log (admin_id, action, target_type, target_id, reason, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(req.adminUser!.userId, 'revoke_sale', 'sale', id, body.reason, ts);
    })();

    res.json({ ok: true });
  } catch (e) { next(e); }
});

revertsRouter.post('/case-openings/:id', (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const body = z.object({ reason: z.string().min(1), confirmationCode: z.string() }).parse(req.body);
    const o = db.prepare('SELECT * FROM case_openings WHERE id = ?').get(id) as any;
    if (!o) throw new AppError('NOT_FOUND', 'Открытие не найдено', 404);
    if (o.revoked_at) throw new AppError('CONFLICT', 'Уже откачено', 409);

    consumeConfirmation(
      req.adminUser!.userId,
      'revoke_case_opening',
      { openingId: id, reason: body.reason },
      body.confirmationCode,
    );

    const ts = now();
    tx(() => {
      const inv = db.prepare('SELECT quantity FROM user_inventory WHERE user_id = ? AND item_id = ?')
        .get(o.user_id, o.item_id) as any;
      if (!inv || inv.quantity < 1) throw new AppError('VALIDATION', 'У игрока нет предмета', 422);
      if (inv.quantity === 1) {
        db.prepare('DELETE FROM user_inventory WHERE user_id = ? AND item_id = ?').run(o.user_id, o.item_id);
        // снимаем с экипировки, если предмет был надет
        db.prepare('DELETE FROM user_equipped WHERE user_id = ? AND item_id = ?').run(o.user_id, o.item_id);
      } else {
        db.prepare('UPDATE user_inventory SET quantity = quantity - 1 WHERE user_id = ? AND item_id = ?')
          .run(o.user_id, o.item_id);
      }

      const cr = db.prepare('SELECT key_item_id FROM cases WHERE id = ?').get(o.case_id) as any;
      const exKey = db.prepare('SELECT quantity FROM user_inventory WHERE user_id = ? AND item_id = ?')
        .get(o.user_id, cr.key_item_id) as any;
      if (exKey) {
        db.prepare('UPDATE user_inventory SET quantity = quantity + 1 WHERE user_id = ? AND item_id = ?')
          .run(o.user_id, cr.key_item_id);
      } else {
        db.prepare(`
          INSERT INTO user_inventory (user_id, item_id, quantity, source, granted_at)
          VALUES (?, ?, 1, 'admin', ?)
        `).run(o.user_id, cr.key_item_id, ts);
      }

      db.prepare('UPDATE case_openings SET revoked_at = ?, revoked_by = ? WHERE id = ?')
        .run(ts, req.adminUser!.userId, id);
      db.prepare(`
        INSERT INTO admin_audit_log (admin_id, action, target_type, target_id, reason, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(req.adminUser!.userId, 'revoke_case_opening', 'case_opening', id, body.reason, ts);
    })();

    const io = (globalThis as any).__io;
    if (io) {
      io.to(`user:${o.user_id}`).emit('equipped:changed', {});
      io.to(`user:${o.user_id}`).emit('notification', {
        type: 'case_revoked',
        text: 'Открытие кейса отменено администратором',
      });
    }

    res.json({ ok: true });
  } catch (e) { next(e); }
});