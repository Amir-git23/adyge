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
// ==================== СИД: ИКОНКИ ДЛЯ «ДОЖДЯ» И АВАТАРОВ ====================
/**
 * Уникальные иконки (категория cosmetic_icon), которые игрок покупает в магазине
 * и экипирует в слот `icon`. Экипированная иконка:
 *  1) показывается в профиле и в лобби у имени игрока;
 *  2) используется в анимации «дождя» на ТВ, когда игрок говорит или голосует.
 * previewConfig: { emoji, color } — цвет подкрашивает дождь и бейдж.
 */
const ICON_SEED: Array<{ code: string; name: string; desc: string; emoji: string; color: string; price: number }> = [
  { code: 'icon_snowman', name: 'Снежный человек', desc: 'Легендарный альмаст с гор. Пусть все знают, что ты — тайна.', emoji: '☃️', color: '#a5f3fc', price: 250 },
  { code: 'icon_eagle', name: 'Орёл', desc: 'Царь горных небес. Взгляд орла не упускает ничего.', emoji: '🦅', color: '#fbbf24', price: 200 },
  { code: 'icon_wolf', name: 'Волк', desc: 'Ночная стая слышит всё. Верный друг следопыта.', emoji: '🐺', color: '#94a3b8', price: 200 },
  { code: 'icon_deer', name: 'Олень', desc: 'Благородный хозяин горных троп.', emoji: '🦌', color: '#d97706', price: 200 },
  { code: 'icon_goat', name: 'Горный козёл', desc: 'Заберётся туда, где не был даже альмаст.', emoji: '🐐', color: '#a3a3a3', price: 180 },
  { code: 'icon_flame', name: 'Пламя очага', desc: 'Домашний огонь, который не гаснет даже в бурю.', emoji: '🔥', color: '#f97316', price: 150 },
  { code: 'icon_sun', name: 'Горное солнце', desc: 'Согревает аул с самого утра.', emoji: '☀️', color: '#facc15', price: 150 },
  { code: 'icon_moon', name: 'Луна', desc: 'Свидетель всех ночных тайн.', emoji: '🌙', color: '#c4b5fd', price: 150 },
  { code: 'icon_star', name: 'Звезда', desc: 'Просто и ярко. Классика горного неба.', emoji: '⭐', color: '#fde047', price: 100 },
  { code: 'icon_honey', name: 'Мёд', desc: 'Сладкая жизнь. Пасечник аула approves.', emoji: '🍯', color: '#f59e0b', price: 120 },
  { code: 'icon_tea', name: 'Горный чай', desc: 'Травы с высокогорных лугов. Гость не уйдёт без чашки.', emoji: '🍵', color: '#4ade80', price: 120 },
  { code: 'icon_bread', name: 'Чурек', desc: 'Свежий хлеб — символ гостеприимства.', emoji: '🍞', color: '#fdba74', price: 120 },
  { code: 'icon_corn', name: 'Кукуруза', desc: 'Золотые початки с придорожных полей.', emoji: '🌽', color: '#fbbf24', price: 100 },
  { code: 'icon_storm', name: 'Гроза', desc: 'Для тех, кто привносит драму в каждый раунд.', emoji: '⛈️', color: '#818cf8', price: 300 },
  { code: 'icon_rainbow', name: 'Радуга', desc: 'После самой тёмной ночи всегда будет радуга.', emoji: '🌈', color: '#f472b6', price: 300 },
];

export function ensureShopIconItems(): void {
  for (const it of ICON_SEED) {
    const exists = db.prepare('SELECT id FROM items WHERE code = ?').get(it.code);
    if (exists) continue;
    db.prepare(`
      INSERT INTO items (code, name, description, category, rarity_id, asset_path, preview_config,
                         price, sell_price, soulbound, in_shop, active, created_at)
      VALUES (?, ?, ?, 'cosmetic_icon', NULL, NULL, ?, ?, ?, 0, 1, 1, ?)
    `).run(it.code, it.name, it.desc, JSON.stringify({ emoji: it.emoji, color: it.color }), it.price, Math.round(it.price * 0.4), now());
  }
}
