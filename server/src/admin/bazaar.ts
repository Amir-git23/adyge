import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin } from '../auth/middleware.ts';
import {
  adminList, adminApprove, adminReject, adminRevoke,
} from '../bazaar/manager.ts';
import { db, now } from '../db/db.ts';

export const adminBazaarRouter = Router();
adminBazaarRouter.use(requireAdmin);

adminBazaarRouter.get('/', (req, res) => {
  const status = req.query.status ? String(req.query.status) : undefined;
  res.json({ listings: adminList(status) });
});

adminBazaarRouter.post('/:id/approve', (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const r = adminApprove(id, req.adminUser!.userId);
    db.prepare(`
      INSERT INTO admin_audit_log (admin_id, action, target_type, target_id, created_at)
      VALUES (?, 'bazaar_approve', 'bazaar_listing', ?, ?)
    `).run(req.adminUser!.userId, id, now());
    const io = (globalThis as any).__io;
    if (io) io.to(`user:${r.sellerId}`).emit('notification', {
      type: 'bazaar_approved', text: 'Ваш лот одобрен и выставлен на Бэзэр',
    });
    res.json({ ok: true });
  } catch (e) { next(e); }
});

adminBazaarRouter.post('/:id/reject', (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const body = z.object({ reason: z.string().min(1) }).parse(req.body);
    const r = adminReject(id, req.adminUser!.userId, body.reason);
    db.prepare(`
      INSERT INTO admin_audit_log (admin_id, action, target_type, target_id, reason, created_at)
      VALUES (?, 'bazaar_reject', 'bazaar_listing', ?, ?, ?)
    `).run(req.adminUser!.userId, id, body.reason, now());
    const io = (globalThis as any).__io;
    if (io) io.to(`user:${r.sellerId}`).emit('notification', {
      type: 'bazaar_rejected', text: `Лот отклонён: ${body.reason}`,
    });
    res.json({ ok: true });
  } catch (e) { next(e); }
});

adminBazaarRouter.post('/:id/revoke', (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const body = z.object({ reason: z.string().min(1) }).parse(req.body);
    const r = adminRevoke(id, req.adminUser!.userId, body.reason);
    db.prepare(`
      INSERT INTO admin_audit_log (admin_id, action, target_type, target_id, reason, created_at)
      VALUES (?, 'bazaar_revoke', 'bazaar_listing', ?, ?, ?)
    `).run(req.adminUser!.userId, id, body.reason, now());
    const io = (globalThis as any).__io;
    if (io) io.to(`user:${r.sellerId}`).emit('notification', {
      type: 'bazaar_revoked', text: `Лот снят с Бэзэра: ${body.reason}`,
    });
    res.json({ ok: true });
  } catch (e) { next(e); }
});