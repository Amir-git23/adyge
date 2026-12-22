import { db } from '../db/db.ts';
import { AppError } from '../utils/errors.ts';

export interface Rarity {
  id: number; code: string; name: string; color: string;
  sortOrder: number; active: boolean;
}
const map = (r: any): Rarity => ({
  id: r.id, code: r.code, name: r.name, color: r.color,
  sortOrder: r.sort_order, active: r.active === 1,
});

export function listRarities(includeInactive = false): Rarity[] {
  const sql = includeInactive
    ? 'SELECT * FROM rarities ORDER BY sort_order ASC, id ASC'
    : 'SELECT * FROM rarities WHERE active = 1 ORDER BY sort_order ASC, id ASC';
  return (db.prepare(sql).all() as any[]).map(map);
}
export function getRarity(id: number): Rarity | null {
  const r = db.prepare('SELECT * FROM rarities WHERE id = ?').get(id) as any;
  return r ? map(r) : null;
}
export function createRarity(d: { code: string; name: string; color: string; sortOrder: number; active?: boolean }): Rarity {
  if (!/^[a-z0-9_]+$/i.test(d.code)) throw new AppError('VALIDATION', 'Код редкости: буквы/цифры/_', 422);
  if (db.prepare('SELECT id FROM rarities WHERE code = ?').get(d.code)) throw new AppError('CONFLICT', 'Код занят', 409);
  const i = db.prepare('INSERT INTO rarities (code,name,color,sort_order,active) VALUES (?,?,?,?,?)')
    .run(d.code, d.name, d.color, d.sortOrder, d.active === false ? 0 : 1);
  return getRarity(Number(i.lastInsertRowid))!;
}
export function updateRarity(id: number, d: Partial<{ name: string; color: string; sortOrder: number; active: boolean }>): Rarity {
  if (!getRarity(id)) throw new AppError('NOT_FOUND', 'Редкость не найдена', 404);
  const sets: string[] = []; const v: any[] = [];
  if (d.name !== undefined) { sets.push('name = ?'); v.push(d.name); }
  if (d.color !== undefined) { sets.push('color = ?'); v.push(d.color); }
  if (d.sortOrder !== undefined) { sets.push('sort_order = ?'); v.push(d.sortOrder); }
  if (d.active !== undefined) { sets.push('active = ?'); v.push(d.active ? 1 : 0); }
  if (sets.length) { v.push(id); db.prepare(`UPDATE rarities SET ${sets.join(', ')} WHERE id = ?`).run(...v); }
  return getRarity(id)!;
}