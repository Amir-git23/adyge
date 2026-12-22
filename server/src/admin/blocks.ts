import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin } from '../auth/middleware.ts';
import { db, now } from '../db/db.ts';
import { blockUser, unblockUser } from '../blocks/manager.ts';
import { AppError } from '../utils/errors.ts';

export const blocksRouter = Router();
blocksRouter.use(requireAdmin);

blocksRouter.post('/users/:id/block', (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const body = z.object({
      reason: z.string().min(1).max(500),
      untilAt: z.number().int().nullable().optional(), // null = бессрочно
    }).parse(req.body);

    if (id === req.adminUser!.userId) {
      throw new AppError('FORBIDDEN', 'Нельзя заблокировать самого себя', 403);
    }
    const user = db.prepare('SELECT id FROM users WHERE id = ?').get(id);
    if (!user) throw new AppError('NOT_FOUND', 'Пользователь не найден', 404);

    const ts = now();
    blockUser(id, body.reason, body.untilAt ?? null, req.adminUser!.userId);
    db.prepare('UPDATE user_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(ts, id);

    db.prepare(`
      INSERT INTO admin_audit_log (admin_id, action, target_type, target_id, reason, created_at)
      VALUES (?, 'block_user', 'user', ?, ?, ?)
    `).run(req.adminUser!.userId, id, body.reason, ts);

    const io = (globalThis as any).__io;
    if (io) {
      io.to(`user:${id}`).emit('session:end-all', { reason: 'blocked' });
      io.to(`user:${id}`).emit('notification', {
        type: 'blocked', text: `Аккаунт заблокирован: ${body.reason}`,
      });
      // Обновить комнаты, откуда кикнули
      const rooms = db.prepare(
        'SELECT room_id FROM room_players WHERE user_id = ? AND left_at IS NULL',
      ).all(id) as any[];
      for (const r of rooms) io.to(`room:${r.room_id}`).emit('room:state', null);
    }

    res.json({ ok: true });
  } catch (e) { next(e); }
});

blocksRouter.post('/users/:id/unblock', (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const user = db.prepare('SELECT id FROM users WHERE id = ?').get(id);
    if (!user) throw new AppError('NOT_FOUND', 'Пользователь не найден', 404);

    const revoked = unblockUser(id, req.adminUser!.userId);
    db.prepare(`
      INSERT INTO admin_audit_log (admin_id, action, target_type, target_id, reason, created_at)
      VALUES (?, 'unblock_user', 'user', ?, 'manual', ?)
    `).run(req.adminUser!.userId, id, now());

    res.json({ ok: true, revokedBlocks: revoked });
  } catch (e) { next(e); }
});

blocksRouter.get('/users/:id/blocks', (req, res) => {
  const id = Number(req.params.id);
  const rows = db.prepare(`
    SELECT b.*, a.nickname as admin_nick
    FROM user_blocks b JOIN users a ON a.id = b.created_by
    WHERE b.user_id = ? ORDER BY b.id DESC
  `).all(id) as any[];
  res.json({
    blocks: rows.map(r => ({
      id: r.id, reason: r.reason, untilAt: r.until_at,
      createdBy: r.created_by, createdByNick: r.admin_nick,
      createdAt: r.created_at,
      revokedAt: r.revoked_at, isActive: r.revoked_at === null,
    })),
  });
});