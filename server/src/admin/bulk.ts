import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin } from '../auth/middleware.ts';
import { db, now, tx } from '../db/db.ts';
import { credit, debit } from '../economy/wallet.ts';
import { grantItem } from '../inventory/items.ts';
import { consumeConfirmation } from '../confirmation/codes.ts';
import { createBackup } from '../backup/backup.ts';
import { AppError } from '../utils/errors.ts';

export const bulkRouter = Router();
bulkRouter.use(requireAdmin);

function resolveUsers(filter: any): any[] {
  const where: string[] = [];
  const params: any[] = [];
  if (Array.isArray(filter?.userIds) && filter.userIds.length) {
    where.push(`id IN (${filter.userIds.map(() => '?').join(',')})`);
    params.push(...filter.userIds);
  } else {
    if (filter?.status) { where.push('status = ?'); params.push(filter.status); }
    if (filter?.nicknameLike) { where.push('nickname LIKE ?'); params.push(`%${filter.nicknameLike}%`); }
    if (!where.length) throw new AppError('VALIDATION', 'Нужен фильтр или список userIds', 422);
  }
  const ws = 'WHERE ' + where.join(' AND ');
  return db.prepare(`
    SELECT id, nickname, status,
      (SELECT balance FROM wallets WHERE user_id = users.id) as balance
    FROM users ${ws} ORDER BY id
  `).all(...params) as any[];
}

bulkRouter.post('/preview', (req, res, next) => {
  try {
    const body = z.object({
      filter: z.any(),
      operation: z.enum(['currency', 'item', 'block']),
      amount: z.number().int().optional(),
      itemId: z.number().int().optional(),
      quantity: z.number().int().optional(),
      untilAt: z.number().int().nullable().optional(),
    }).parse(req.body);

    const users = resolveUsers(body.filter);
    let total = 0;
    if (body.operation === 'currency' && body.amount) total = Math.abs(body.amount) * users.length;
    res.json({ ok: true, count: users.length, users: users.slice(0, 100), total });
  } catch (e) { next(e); }
});

bulkRouter.post('/execute', async (req, res, next) => {
  try {
    const body = z.object({
      filter: z.any(),
      operation: z.enum(['currency', 'item', 'block']),
      amount: z.number().int().optional(),
      itemId: z.number().int().optional(),
      quantity: z.number().int().optional(),
      untilAt: z.number().int().nullable().optional(),
      reason: z.string().min(1),
      note: z.string().optional(),
      confirmationCode: z.string(),
    }).parse(req.body);

    const users = resolveUsers(body.filter);
    if (!users.length) throw new AppError('VALIDATION', 'Нет пользователей под фильтр', 422);

    consumeConfirmation(
      req.adminUser!.userId,
      'bulk_' + body.operation,
      {
        filter: body.filter, operation: body.operation, amount: body.amount,
        itemId: body.itemId, quantity: body.quantity, untilAt: body.untilAt, reason: body.reason,
      },
      body.confirmationCode,
    );

    await createBackup('bulk-' + body.operation);

    const ts = now();
    let processed = 0;
    const errors: string[] = [];

    tx(() => {
      for (const u of users) {
        try {
          if (body.operation === 'currency' && body.amount) {
            if (body.amount > 0) {
              credit(u.id, body.amount, {
                reason: 'admin', sourceType: 'admin_bulk',
                adminId: req.adminUser!.userId,
                note: body.reason + (body.note ? ': ' + body.note : ''),
              });
            } else {
              debit(u.id, Math.abs(body.amount), {
                reason: 'admin', sourceType: 'admin_bulk',
                adminId: req.adminUser!.userId,
                note: body.reason + (body.note ? ': ' + body.note : ''),
                allowNegative: true,
              });
            }
          } else if (body.operation === 'item' && body.itemId) {
            grantItem(u.id, body.itemId, body.quantity || 1, 'admin', undefined, req.adminUser!.userId);
          } else if (body.operation === 'block') {
            db.prepare('UPDATE users SET status = ? WHERE id = ?').run('blocked', u.id);
            db.prepare(`
              INSERT INTO user_blocks (user_id, reason, until_at, created_by, created_at)
              VALUES (?, ?, ?, ?, ?)
            `).run(u.id, body.reason, body.untilAt ?? null, req.adminUser!.userId, ts);
          }
          processed++;
        } catch (e: any) {
          errors.push(`#${u.id} ${u.nickname}: ${e.message}`);
        }
      }

      db.prepare(`
        INSERT INTO admin_audit_log (admin_id, action, target_type, reason, before_json, after_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(
        req.adminUser!.userId, 'bulk_' + body.operation, 'users', body.reason,
        JSON.stringify({ count: users.length }), JSON.stringify({ processed, errors: errors.length }), ts,
      );
    })();

    res.json({ ok: true, processed, errors });
  } catch (e) { next(e); }
});