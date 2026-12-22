import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin } from '../auth/middleware.ts';
import { db, now, tx } from '../db/db.ts';
import { consumeConfirmation } from '../confirmation/codes.ts';
import { createBackup } from '../backup/backup.ts';
import { AppError } from '../utils/errors.ts';

export const accountsRouter = Router();
accountsRouter.use(requireAdmin);

accountsRouter.post('/users/:id/archive', (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (id === req.adminUser!.userId) throw new AppError('FORBIDDEN', 'Нельзя архивировать себя', 403);
    const user = db.prepare('SELECT id, status FROM users WHERE id = ?').get(id) as any;
    if (!user) throw new AppError('NOT_FOUND', 'Пользователь не найден', 404);
    if (user.status === 'archived') throw new AppError('CONFLICT', 'Уже архивирован', 409);

    const ts = now();
    db.prepare("UPDATE users SET status = 'archived' WHERE id = ?").run(id);
    db.prepare('UPDATE user_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(ts, id);
    db.prepare(`
      INSERT INTO admin_audit_log (admin_id, action, target_type, target_id, created_at)
      VALUES (?, 'archive_user', 'user', ?, ?)
    `).run(req.adminUser!.userId, id, ts);

    res.json({ ok: true });
  } catch (e) { next(e); }
});

accountsRouter.post('/users/:id/unarchive', (req, res, next) => {
  try {
    const id = Number(req.params.id);
    db.prepare("UPDATE users SET status = 'active' WHERE id = ? AND status = 'archived'").run(id);
    db.prepare(`
      INSERT INTO admin_audit_log (admin_id, action, target_type, target_id, created_at)
      VALUES (?, 'unarchive_user', 'user', ?, ?)
    `).run(req.adminUser!.userId, id, now());
    res.json({ ok: true });
  } catch (e) { next(e); }
});

accountsRouter.post('/users/:id/delete', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const body = z.object({
      reason: z.string().min(1),
      confirmationCode: z.string(),
      force: z.boolean().optional(),
    }).parse(req.body);

    if (id === req.adminUser!.userId) throw new AppError('FORBIDDEN', 'Нельзя удалить себя', 403);
    const user = db.prepare('SELECT id, nickname FROM users WHERE id = ?').get(id) as any;
    if (!user) throw new AppError('NOT_FOUND', 'Пользователь не найден', 404);

    // Проверка «пустоты» только без force
    if (!body.force) {
      const footprint = {
        matches: (db.prepare('SELECT COUNT(*) as c FROM match_players WHERE user_id = ?').get(id) as any).c,
        transactions: (db.prepare('SELECT COUNT(*) as c FROM transactions WHERE user_id = ?').get(id) as any).c,
        inventory: (db.prepare('SELECT COUNT(*) as c FROM user_inventory WHERE user_id = ?').get(id) as any).c,
        achievements: (db.prepare('SELECT COUNT(*) as c FROM user_achievements WHERE user_id = ?').get(id) as any).c,
        caseOpenings: (db.prepare('SELECT COUNT(*) as c FROM case_openings WHERE user_id = ?').get(id) as any).c,
        sales: (db.prepare('SELECT COUNT(*) as c FROM sales WHERE user_id = ?').get(id) as any).c,
      };
      const nonZero = Object.entries(footprint).filter(([, v]) => v > 0);
      if (nonZero.length > 0) {
        throw new AppError(
          'VALIDATION',
          `Аккаунт не пустой: ${nonZero.map(([k, v]) => `${k}=${v}`).join(', ')}. Используйте архивацию или «Удалить с историей».`,
          422,
        );
      }
    }

    consumeConfirmation(
      req.adminUser!.userId,
      'delete_user',
      { userId: id, reason: body.reason, force: !!body.force },
      body.confirmationCode,
    );
    await createBackup('delete-user-' + id);

    const ts = now();
    try {
      tx(() => {
        if (body.force) {
          // Каскадное удаление всех зависимостей
          db.prepare('DELETE FROM user_equipped WHERE user_id = ?').run(id);
          db.prepare('DELETE FROM user_inventory WHERE user_id = ?').run(id);
          db.prepare('DELETE FROM user_achievements WHERE user_id = ?').run(id);
          db.prepare('DELETE FROM case_openings WHERE user_id = ? OR revoked_by = ?').run(id, id);
          db.prepare('DELETE FROM case_openings WHERE user_id = ?').run(id);
          db.prepare('DELETE FROM user_case_pity WHERE user_id = ?').run(id);
          db.prepare('DELETE FROM user_case_limit_overrides WHERE user_id = ?').run(id);
          db.prepare('DELETE FROM user_case_opens WHERE user_id = ?').run(id);
          db.prepare('DELETE FROM sales WHERE user_id = ?').run(id);
          db.prepare('DELETE FROM transactions WHERE user_id = ?').run(id);
          db.prepare('DELETE FROM promo_redemptions WHERE user_id = ?').run(id);
          db.prepare('DELETE FROM rating_history WHERE user_id = ?').run(id);
          db.prepare('DELETE FROM profile_stats WHERE user_id = ?').run(id);
          db.prepare('DELETE FROM match_players WHERE user_id = ?').run(id);
          db.prepare('DELETE FROM room_players WHERE user_id = ?').run(id);
          db.prepare('DELETE FROM room_moderators WHERE user_id = ?').run(id);
          db.prepare('DELETE FROM bazaar_listings WHERE seller_id = ? OR buyer_id = ?').run(id, id);
          db.prepare('UPDATE admin_audit_log SET admin_id = ? WHERE admin_id = ?').run(req.adminUser!.userId, id);
        } else {
          // Пользователь пуст, но всё равно чистим 1:1
          db.prepare('DELETE FROM user_equipped WHERE user_id = ?').run(id);
        }
        db.prepare('DELETE FROM user_roles WHERE user_id = ?').run(id);
        db.prepare('DELETE FROM user_blocks WHERE user_id = ?').run(id);
        db.prepare('DELETE FROM user_sessions WHERE user_id = ?').run(id);
        db.prepare('DELETE FROM login_attempts WHERE user_id = ?').run(id);
        db.prepare('DELETE FROM device_accounts WHERE user_id = ?').run(id);
        db.prepare('DELETE FROM nickname_requests WHERE user_id = ?').run(id);
        db.prepare('DELETE FROM wallets WHERE user_id = ?').run(id);
        db.prepare('DELETE FROM profile_stats WHERE user_id = ?').run(id);
        db.prepare('DELETE FROM users WHERE id = ?').run(id);
        db.prepare(`
          INSERT INTO admin_audit_log (admin_id, action, target_type, target_id, reason, created_at)
          VALUES (?, 'delete_user', 'user', ?, ?, ?)
        `).run(req.adminUser!.userId, id, body.reason + (body.force ? ' (force)' : ''), ts);
      });
    } catch (e: any) {
      throw new AppError('VALIDATION', `Не удалось удалить: ${e.message}`, 422);
    }

    res.json({ ok: true });
  } catch (e) { next(e); }
});