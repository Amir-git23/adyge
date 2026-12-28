import { db, now } from '../db/db.ts';
import { AppError } from '../utils/errors.ts';

export interface Item {
  id: number; code: string; name: string; description: string | null;
  category: string; rarityId: number | null;
  rarityName: string | null; rarityColor: string | null; rarityOrder: number | null;
  assetPath: string | null; previewConfig: any;
  price: number | null; sellPrice: number | null;
  soulbound: boolean; inShop: boolean; active: boolean; archivedAt: number | null;
  color: string | null;
}

const SEL = `SELECT i.*, r.name as rarity_name, r.color as rarity_color, r.sort_order as rarity_order
  FROM items i LEFT JOIN rarities r ON r.id = i.rarity_id`;

function safeParse(s: string | null): any {
  if (!s) return null;
  try { return JSON.parse(s); } catch { return null; }
}

const map = (r: any): Item => ({
  id: r.id, code: r.code, name: r.name, description: r.description,
  category: r.category, rarityId: r.rarity_id,
  rarityName: r.rarity_name, rarityColor: r.rarity_color, rarityOrder: r.rarity_order,
  assetPath: r.asset_path,
  previewConfig: safeParse(r.preview_config),
  price: r.price, sellPrice: r.sell_price,
  soulbound: r.soulbound === 1, inShop: r.in_shop === 1,
  active: r.active === 1, archivedAt: r.archived_at,
  color: r.color ?? null,
});

export function getItem(id: number): Item | null {
  const r = db.prepare(`${SEL} WHERE i.id = ?`).get(id) as any;
  return r ? map(r) : null;
}

export function listItems(opts: { includeArchived?: boolean; inShopOnly?: boolean } = {}): Item[] {
  const w: string[] = [];
  if (!opts.includeArchived) w.push('i.archived_at IS NULL');
  if (opts.inShopOnly) w.push('i.in_shop = 1 AND i.active = 1');
  const ws = w.length ? 'WHERE ' + w.join(' AND ') : '';
  return (db.prepare(`${SEL} ${ws} ORDER BY i.id DESC`).all() as any[]).map(map);
}

export function createItem(d: {
  code: string; name: string; description?: string; category: string;
  rarityId?: number | null; assetPath?: string | null; previewConfig?: any;
  price?: number | null; sellPrice?: number | null;
  soulbound?: boolean; inShop?: boolean; color?: string | null;
}): Item {
  if (!/^[a-z0-9_]+$/i.test(d.code)) throw new AppError('VALIDATION', 'Код предмета: буквы/цифры/_', 422);
  if (db.prepare('SELECT id FROM items WHERE code = ?').get(d.code)) throw new AppError('CONFLICT', 'Код занят', 409);
  const i = db.prepare(`
    INSERT INTO items (code,name,description,category,rarity_id,asset_path,preview_config,color,
                       price,sell_price,soulbound,in_shop,active,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,1,?)
  `).run(
    d.code, d.name, d.description || null, d.category,
    d.rarityId ?? null, d.assetPath ?? null,
    d.previewConfig ? JSON.stringify(d.previewConfig) : null,
    d.color || null,
    d.price ?? null, d.sellPrice ?? null,
    d.soulbound ? 1 : 0, d.inShop ? 1 : 0, now(),
  );
  return getItem(Number(i.lastInsertRowid))!;
}

export function updateItem(id: number, d: Partial<{
  name: string; description: string; category: string;
  rarityId: number | null; assetPath: string | null; previewConfig: any;
  price: number | null; sellPrice: number | null;
  soulbound: boolean; inShop: boolean; active: boolean; color: string | null;
}>): Item {
  if (!getItem(id)) throw new AppError('NOT_FOUND', 'Предмет не найден', 404);
  const sets: string[] = []; const v: any[] = [];
  if (d.name !== undefined) { sets.push('name = ?'); v.push(d.name); }
  if (d.description !== undefined) { sets.push('description = ?'); v.push(d.description); }
  if (d.category !== undefined) { sets.push('category = ?'); v.push(d.category); }
  if (d.rarityId !== undefined) { sets.push('rarity_id = ?'); v.push(d.rarityId); }
  if (d.assetPath !== undefined) { sets.push('asset_path = ?'); v.push(d.assetPath); }
  if (d.previewConfig !== undefined) {
    sets.push('preview_config = ?');
    v.push(d.previewConfig ? JSON.stringify(d.previewConfig) : null);
  }
  if (d.price !== undefined) { sets.push('price = ?'); v.push(d.price); }
  if (d.sellPrice !== undefined) { sets.push('sell_price = ?'); v.push(d.sellPrice); }
  if (d.soulbound !== undefined) { sets.push('soulbound = ?'); v.push(d.soulbound ? 1 : 0); }
  if (d.inShop !== undefined) { sets.push('in_shop = ?'); v.push(d.inShop ? 1 : 0); }
  if (d.active !== undefined) { sets.push('active = ?'); v.push(d.active ? 1 : 0); }
  if (d.color !== undefined) { sets.push('color = ?'); v.push(d.color || null); }
  if (sets.length) {
    sets.push('updated_at = ?'); v.push(now()); v.push(id);
    db.prepare(`UPDATE items SET ${sets.join(', ')} WHERE id = ?`).run(...v);
  }
  return getItem(id)!;
}

export function archiveItem(id: number): void {
  db.prepare('UPDATE items SET archived_at = ?, active = 0, in_shop = 0 WHERE id = ?').run(now(), id);
}

