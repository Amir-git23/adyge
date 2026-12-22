import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin } from '../auth/middleware.ts';
import { db, now, tx } from '../db/db.ts';
import { AppError } from '../utils/errors.ts';

export const nicknameRequestsRouter = Router();
nicknameRequestsRouter.use(requireAdmin);

nicknameRequestsRouter.get('/', (req, res) => {
  const status = req.query.status ? String(req.query.status) : 'pending';
  const rows = db.prepare(`
    SELECT nr.*, u.nickname as current_nick
    FROM nickname_requests nr JOIN users u ON u.id = nr.user_id
    WHERE nr.status = ? ORDER BY nr.created_at DESC LIMIT 200
  `).all(status) as any[];
  res.json({
    requests: rows.map(r => ({
      id: r.id, userId: r.user_id, currentNickname: r.current_nick,
      oldNickname: r.old_nickname, newNickname: r.new_nickname,
      status: r.status, createdAt: r.created_at,
      reviewedBy: r.reviewed_by, reviewedAt: r.reviewed_at,
      rejectReason: r.reject_reason,
    })),
  });
});

nicknameRequestsRouter.post('/:id/approve', (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const row = db.prepare('SELECT * FROM nickname_requests WHERE id = ?').get(id) as any;
    if (!row) throw new AppError('NOT_FOUND', 'Заявка не найдена', 404);
    if (row.status !== 'pending') throw new AppError('CONFLICT', 'Заявка уже обработана', 409);

    const taken = db.prepare('SELECT id FROM users WHERE nickname = ? AND id != ?')
      .get(row.new_nickname, row.user_id);
    if (taken) throw new AppError('CONFLICT', 'Новый ник уже занят', 409);

    const ts = now();
    tx(() => {
      db.prepare('UPDATE users SET nickname = ? WHERE id = ?').run(row.new_nickname, row.user_id);
      db.prepare(`
        UPDATE nickname_requests SET status = 'approved', reviewed_by = ?, reviewed_at = ?
        WHERE id = ?
      `).run(req.adminUser!.userId, ts, id);
      db.prepare(`
        INSERT INTO admin_audit_log (admin_id, action, target_type, target_id, created_at)
        VALUES (?, 'approve_nickname', 'nickname_request', ?, ?)
      `).run(req.adminUser!.userId, id, ts);
    })();

    const io = (globalThis as any).__io;
    if (io) {
      io.to(`user:${row.user_id}`).emit('notification', {
        type: 'nickname_approved', text: `Ник изменён на ${row.new_nickname}`,
      });
    }
    res.json({ ok: true });
  } catch (e) { next(e); }
});

nicknameRequestsRouter.post('/:id/reject', (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const body = z.object({ reason: z.string().min(1).max(500) }).parse(req.body);
    const row = db.prepare('SELECT * FROM nickname_requests WHERE id = ?').get(id) as any;
    if (!row) throw new AppError('NOT_FOUND', 'Заявка не найдена', 404);
    if (row.status !== 'pending') throw new AppError('CONFLICT', 'Заявка уже обработана', 409);

    const ts = now();
    db.prepare(`
      UPDATE nickname_requests SET status = 'rejected', reviewed_by = ?, reviewed_at = ?, reject_reason = ?
      WHERE id = ?
    `).run(req.adminUser!.userId, ts, body.reason, id);
    db.prepare(`
      INSERT INTO admin_audit_log (admin_id, action, target_type, target_id, reason, created_at)
      VALUES (?, 'reject_nickname', 'nickname_request', ?, ?, ?)
    `).run(req.adminUser!.userId, id, body.reason, ts);

    const io = (globalThis as any).__io;
    if (io) {
      io.to(`user:${row.user_id}`).emit('notification', {
        type: 'nickname_rejected', text: `Заявка отклонена: ${body.reason}`,
      });
    }
    res.json({ ok: true });
  } catch (e) { next(e); }
});