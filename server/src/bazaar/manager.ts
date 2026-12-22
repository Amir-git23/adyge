import { db, now, tx } from '../db/db.ts';
import { AppError } from '../utils/errors.ts';
import { getBalance, credit, debit } from '../economy/wallet.ts';
import { grantItem, removeItem } from '../inventory/items.ts';

function safeParse(s: string | null): any {
  if (!s) return null;
  try { return JSON.parse(s); } catch { return null; }
}

export function listActive(userId: number) {
  const rows = db.prepare(`
    SELECT bl.*, u.nickname as seller_nick,
           i.name as item_name, i.category as item_category,
           i.preview_config, i.asset_path,
           r.name as rarity_name, r.color as rarity_color
    FROM bazaar_listings bl
    JOIN users u ON u.id = bl.seller_id
    JOIN items i ON i.id = bl.item_id
    LEFT JOIN rarities r ON r.id = i.rarity_id
    WHERE bl.status = 'active'
    ORDER BY bl.created_at DESC
  `).all() as any[];
  return rows.map(r => ({
    id: r.id, sellerId: r.seller_id, sellerNick: r.seller_nick,
    itemId: r.item_id, itemName: r.item_name, itemCategory: r.item_category,
    previewConfig: safeParse(r.preview_config), assetPath: r.asset_path,
    rarityName: r.rarity_name, rarityColor: r.rarity_color,
    quantity: r.quantity, pricePerUnit: r.price_per_unit,
    totalPrice: r.quantity * r.price_per_unit,
    createdAt: r.created_at, isMine: r.seller_id === userId,
  }));
}

export function listMy(userId: number) {
  const rows = db.prepare(`
    SELECT bl.*, i.name as item_name, i.category as item_category,
           i.preview_config, i.asset_path,
           r.name as rarity_name, r.color as rarity_color
    FROM bazaar_listings bl
    JOIN items i ON i.id = bl.item_id
    LEFT JOIN rarities r ON r.id = i.rarity_id
    WHERE bl.seller_id = ?
    ORDER BY bl.created_at DESC LIMIT 100
  `).all(userId) as any[];
  return rows.map(r => ({
    id: r.id, itemId: r.item_id, itemName: r.item_name,
    itemCategory: r.item_category, previewConfig: safeParse(r.preview_config),
    assetPath: r.asset_path,
    rarityName: r.rarity_name, rarityColor: r.rarity_color,
    quantity: r.quantity, pricePerUnit: r.price_per_unit,
    totalPrice: r.quantity * r.price_per_unit,
    status: r.status, createdAt: r.created_at,
    reviewReason: r.review_reason,
    buyerId: r.buyer_id, soldAt: r.sold_at,
  }));
}

export function createListing(userId: number, itemId: number, quantity: number, pricePerUnit: number) {
  if (quantity <= 0) throw new AppError('VALIDATION', 'Количество должно быть > 0', 422);
  if (pricePerUnit <= 0) throw new AppError('VALIDATION', 'Цена должна быть > 0', 422);

  const item = db.prepare('SELECT * FROM items WHERE id = ?').get(itemId) as any;
  if (!item) throw new AppError('ITEM_NOT_FOUND', 'Предмет не найден', 404);
  if (item.archived_at !== null || item.active !== 1) throw new AppError('VALIDATION', 'Предмет недоступен для продажи', 422);
  if (item.soulbound === 1) throw new AppError('FORBIDDEN', 'Soulbound нельзя выставить на Бэзэр', 403);
  if (item.category === 'key') throw new AppError('FORBIDDEN', 'Ключи нельзя выставлять на Бэзэр', 403);

  const inv = db.prepare('SELECT quantity FROM user_inventory WHERE user_id = ? AND item_id = ?')
    .get(userId, itemId) as { quantity: number } | undefined;
  if (!inv || inv.quantity < quantity) throw new AppError('VALIDATION', 'Недостаточно экземпляров', 422);

  // Если будет снят последний экземпляр — запоминаем слоты, чтобы уведомить клиент
  const eqRows = db.prepare('SELECT slot FROM user_equipped WHERE user_id = ? AND item_id = ?')
    .all(userId, itemId) as Array<{ slot: string }>;
  const willRemoveAll = inv.quantity === quantity;
  const unequippedSlots = willRemoveAll ? eqRows.map(r => r.slot) : [];

  const ts = now();
  let listingId = 0;
  tx(() => {
    if (!removeItem(userId, itemId, quantity)) throw new AppError('VALIDATION', 'Не удалось снять предмет', 422);
    const info = db.prepare(`
      INSERT INTO bazaar_listings (seller_id, item_id, quantity, price_per_unit, status, created_at)
      VALUES (?, ?, ?, ?, 'pending', ?)
    `).run(userId, itemId, quantity, pricePerUnit, ts);
    listingId = Number(info.lastInsertRowid);
  });
  return { listingId, unequippedSlots };
}

export function cancelListing(userId: number, listingId: number) {
  const row = db.prepare('SELECT * FROM bazaar_listings WHERE id = ?').get(listingId) as any;
  if (!row) throw new AppError('NOT_FOUND', 'Объявление не найдено', 404);
  if (row.seller_id !== userId) throw new AppError('FORBIDDEN', 'Это не ваше объявление', 403);
  if (!['pending', 'active'].includes(row.status)) throw new AppError('CONFLICT', 'Нельзя отменить', 409);

  tx(() => {
    grantItem(userId, row.item_id, row.quantity, 'bazaar_cancel', listingId);
    db.prepare("UPDATE bazaar_listings SET status = 'cancelled', updated_at = ? WHERE id = ?")
      .run(now(), listingId);
  });
}

export function buyListing(buyerId: number, listingId: number) {
  const row = db.prepare('SELECT * FROM bazaar_listings WHERE id = ?').get(listingId) as any;
  if (!row) throw new AppError('NOT_FOUND', 'Объявление не найдено', 404);
  if (row.status !== 'active') throw new AppError('CONFLICT', 'Объявление недоступно', 409);
  if (row.seller_id === buyerId) throw new AppError('VALIDATION', 'Нельзя купить своё объявление', 422);

  const total = row.quantity * row.price_per_unit;
  const ts = now();

  tx(() => {
    debit(buyerId, total, {
      reason: 'bazaar_buy', sourceType: 'bazaar', sourceId: listingId,
      note: `Покупка на Бэзэре`,
    });
    credit(row.seller_id, total, {
      reason: 'bazaar_sell', sourceType: 'bazaar', sourceId: listingId,
      note: `Продажа на Бэзэре`,
    });
    grantItem(buyerId, row.item_id, row.quantity, 'bazaar', listingId);
    db.prepare("UPDATE bazaar_listings SET status = 'sold', buyer_id = ?, sold_at = ?, updated_at = ? WHERE id = ?")
      .run(buyerId, ts, ts, listingId);
  });

  return { sellerId: row.seller_id, total };
}

// ==================== ADMIN ====================

export function adminList(status?: string) {
  const w = status ? 'WHERE bl.status = ?' : '';
  const params = status ? [status] : [];
  const rows = db.prepare(`
    SELECT bl.*,
           su.nickname as seller_nick,
           bu.nickname as buyer_nick,
           au.nickname as reviewer_nick,
           i.name as item_name, i.category as item_category,
           i.preview_config, i.asset_path,
           r.name as rarity_name, r.color as rarity_color
    FROM bazaar_listings bl
    JOIN users su ON su.id = bl.seller_id
    LEFT JOIN users bu ON bu.id = bl.buyer_id
    LEFT JOIN users au ON au.id = bl.reviewed_by
    JOIN items i ON i.id = bl.item_id
    LEFT JOIN rarities r ON r.id = i.rarity_id
    ${w}
    ORDER BY bl.created_at DESC LIMIT 300
  `).all(...params) as any[];
  return rows.map(r => ({
    id: r.id, sellerId: r.seller_id, sellerNick: r.seller_nick,
    buyerId: r.buyer_id, buyerNick: r.buyer_nick,
    itemId: r.item_id, itemName: r.item_name, itemCategory: r.item_category,
    previewConfig: safeParse(r.preview_config), assetPath: r.asset_path,
    rarityName: r.rarity_name, rarityColor: r.rarity_color,
    quantity: r.quantity, pricePerUnit: r.price_per_unit,
    totalPrice: r.quantity * r.price_per_unit,
    status: r.status, createdAt: r.created_at,
    reviewerNick: r.reviewer_nick, reviewedAt: r.reviewed_at,
    reviewReason: r.review_reason, soldAt: r.sold_at,
  }));
}

export function adminApprove(listingId: number, adminId: number) {
  const row = db.prepare('SELECT * FROM bazaar_listings WHERE id = ?').get(listingId) as any;
  if (!row) throw new AppError('NOT_FOUND', 'Объявление не найдено', 404);
  if (row.status !== 'pending') throw new AppError('CONFLICT', 'Можно одобрять только pending', 409);
  db.prepare(`
    UPDATE bazaar_listings SET status = 'active', reviewed_by = ?, reviewed_at = ?, updated_at = ?
    WHERE id = ?
  `).run(adminId, now(), now(), listingId);
  return { sellerId: row.seller_id };
}

export function adminReject(listingId: number, adminId: number, reason: string) {
  const row = db.prepare('SELECT * FROM bazaar_listings WHERE id = ?').get(listingId) as any;
  if (!row) throw new AppError('NOT_FOUND', 'Объявление не найдено', 404);
  if (row.status !== 'pending') throw new AppError('CONFLICT', 'Можно отклонять только pending', 409);
  tx(() => {
    grantItem(row.seller_id, row.item_id, row.quantity, 'bazaar_reject', listingId);
    db.prepare(`
      UPDATE bazaar_listings SET status = 'rejected', reviewed_by = ?, reviewed_at = ?, review_reason = ?, updated_at = ?
      WHERE id = ?
    `).run(adminId, now(), reason, now(), listingId);
  });
  return { sellerId: row.seller_id };
}

export function adminRevoke(listingId: number, adminId: number, reason: string) {
  const row = db.prepare('SELECT * FROM bazaar_listings WHERE id = ?').get(listingId) as any;
  if (!row) throw new AppError('NOT_FOUND', 'Объявление не найдено', 404);
  if (row.status !== 'active') throw new AppError('CONFLICT', 'Можно отзывать только active', 409);
  tx(() => {
    grantItem(row.seller_id, row.item_id, row.quantity, 'bazaar_revoke', listingId);
    db.prepare(`
      UPDATE bazaar_listings SET status = 'cancelled', reviewed_by = ?, reviewed_at = ?, review_reason = ?, updated_at = ?
      WHERE id = ?
    `).run(adminId, now(), reason, now(), listingId);
  });
  return { sellerId: row.seller_id };
}