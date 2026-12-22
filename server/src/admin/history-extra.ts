import { Router } from 'express';
import { requireAdmin } from '../auth/middleware.ts';
import { db } from '../db/db.ts';

export const historyExtraRouter = Router();
historyExtraRouter.use(requireAdmin);

historyExtraRouter.get('/case-openings', (req, res) => {
  const limit = Math.min(Number(req.query.limit || 100), 500);
  const rows = db.prepare(`
    SELECT co.*, u.nickname as user_nick, i.name as item_name,
           r.name as rarity_name, r.color as rarity_color, c.name as case_name
    FROM case_openings co
    JOIN users u ON u.id = co.user_id
    JOIN items i ON i.id = co.item_id
    JOIN rarities r ON r.id = co.rarity_id
    JOIN cases c ON c.id = co.case_id
    ORDER BY co.created_at DESC LIMIT ?
  `).all(limit) as any[];
  res.json({
    openings: rows.map(r => ({
      id: r.id, userId: r.user_id, userNick: r.user_nick,
      caseId: r.case_id, caseName: r.case_name,
      itemId: r.item_id, itemName: r.item_name,
      rarityName: r.rarity_name, rarityColor: r.rarity_color,
      pityTriggered: r.pity_triggered === 1,
      revokedAt: r.revoked_at, createdAt: r.created_at,
    })),
  });
});

historyExtraRouter.get('/sales', (req, res) => {
  const limit = Math.min(Number(req.query.limit || 100), 500);
  const rows = db.prepare(`
    SELECT s.*, u.nickname as user_nick, i.name as item_name
    FROM sales s
    JOIN users u ON u.id = s.user_id
    JOIN items i ON i.id = s.item_id
    ORDER BY s.created_at DESC LIMIT ?
  `).all(limit) as any[];
  res.json({
    sales: rows.map(r => ({
      id: r.id, userId: r.user_id, userNick: r.user_nick,
      itemId: r.item_id, itemName: r.item_name,
      quantity: r.quantity, unitPrice: r.unit_price, total: r.total,
      revokedAt: r.revoked_at, createdAt: r.created_at,
    })),
  });
});

historyExtraRouter.get('/audit', (req, res) => {
  const limit = Math.min(Number(req.query.limit || 100), 500);
  const rows = db.prepare(`
    SELECT al.*, u.nickname as admin_nick FROM admin_audit_log al
    JOIN users u ON u.id = al.admin_id
    ORDER BY al.created_at DESC LIMIT ?
  `).all(limit) as any[];
  res.json({ audit: rows });
});