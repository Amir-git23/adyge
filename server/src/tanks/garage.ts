import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../auth/middleware.ts';
import { requireAdmin } from '../auth/middleware.ts';
import { db, now, tx } from '../db/db.ts';
import { AppError } from '../utils/errors.ts';
import { debit, getBalance } from '../economy/wallet.ts';
import { getSetting, setSetting } from '../db/db.ts';
import { broadcastRoomState } from '../rooms/manager.ts';
import {
  TANK_CATALOG, UPGRADE_LINES, UPGRADE_MAX_LEVEL, tankById, upgradeCost, normalizeUpgrades, normalizeCamo, effectiveStats, catalogBalance,
  CLASS_NAMES, type TankDef, type UpgradeLine, type Loadout, type Upgrades, type CamoPattern,
} from '../../../games/tanks/catalog.ts';
import { CAMO_CATEGORY, CAMO_SLOT, parsePreview } from './cosmetics.ts';

// ─── «Танки»: каталог (с правками ведущего), гараж игроков и покупки ────────────
// Каталог по умолчанию — games/tanks/catalog.ts. Ведущий может менять цены, отключать
// машины и подправлять характеристики в админке: правки лежат одной JSON-записью
// (system_settings, ключ tanks.catalog) и накладываются на базовый каталог.
// Покупки идут через общий кошелёк (debit) с reason tank_buy / tank_upgrade — видны в истории.

const CATALOG_KEY = 'tanks.catalog';
const FREE_TANK = 'aslan';

export interface TankOverrides {
  tanks: Record<string, { price?: number; disabled?: boolean; stats?: Partial<TankDef['stats']>; name?: string }>;
}

function defaultOverrides(): TankOverrides { return { tanks: {} }; }

function readOverrides(): TankOverrides {
  const raw = getSetting<TankOverrides | null>(CATALOG_KEY);
  const src = raw && typeof raw === 'object' ? raw : {};
  return { tanks: (src as any).tanks && typeof (src as any).tanks === 'object' ? (src as any).tanks : {} };
}

/** Каталог с учётом правок ведущего */
export function effectiveCatalog(): TankDef[] {
  const ov = readOverrides().tanks;
  return TANK_CATALOG.map(base => {
    const o = ov[base.id];
    if (!o) return base;
    const merged: TankDef = { ...base, stats: { ...base.stats } };
    if (typeof o.name === 'string' && o.name.trim()) merged.name = o.name.trim().slice(0, 24);
    if (typeof o.price === 'number' && Number.isFinite(o.price)) merged.price = Math.max(0, Math.round(o.price));
    if (typeof o.disabled === 'boolean') merged.disabled = o.disabled;
    if (o.stats && typeof o.stats === 'object') {
      for (const k of Object.keys(merged.stats) as Array<keyof TankDef['stats']>) {
        const v = (o.stats as any)[k];
        if (typeof v === 'number' && Number.isFinite(v) && v > 0) (merged.stats as any)[k] = k === 'armor' ? Math.min(0.8, v) : v;
      }
    }
    return merged;
  });
}

export function getTanksConfig() {
  const catalog = effectiveCatalog();
  return {
    overrides: readOverrides(),
    catalog: catalog.map(t => ({ id: t.id, name: t.name, class: t.class, className: CLASS_NAMES[t.class], description: t.description, price: t.price, disabled: !!t.disabled, stats: t.stats, power: catalogBalance().find(b => b.id === t.id) })),
    balance: catalogBalance(),
    lines: UPGRADE_LINES,
    maxLevel: UPGRADE_MAX_LEVEL,
  };
}

const statsSchema = z.object({
  hp: z.number().positive().max(1000).optional(), speed: z.number().positive().max(1000).optional(), armor: z.number().min(0).max(0.8).optional(),
  damage: z.number().positive().max(500).optional(), reload: z.number().positive().max(20).optional(), shellSpeed: z.number().positive().max(5000).optional(),
  shellLife: z.number().positive().max(10).optional(), turnRate: z.number().positive().max(30).optional(), turretTurn: z.number().positive().max(40).optional(),
  radius: z.number().positive().max(60).optional(),
}).strict();

export function saveTanksConfig(patch: unknown, adminId: number): TankOverrides {
  const body = z.object({ tanks: z.record(z.string(), z.object({ price: z.number().min(0).max(1_000_000).optional(), disabled: z.boolean().optional(), name: z.string().max(24).optional(), stats: statsSchema.optional() }).strict()) }).parse(patch);
  const cur = readOverrides();
  const before = JSON.stringify(cur);
  const next: TankOverrides = { tanks: { ...cur.tanks } };
  for (const [id, o] of Object.entries(body.tanks)) {
    if (!tankById(id)) continue; // неизвестные машины не сохраняем
    const prev = next.tanks[id] || {};
    const merged: TankOverrides['tanks'][string] = { ...prev };
    if (o.price !== undefined) { if (o.price === TANK_CATALOG.find(t => t.id === id)!.price) delete merged.price; else merged.price = o.price; }
    if (o.disabled !== undefined) { if (!o.disabled) delete merged.disabled; else merged.disabled = true; }
    if (o.name !== undefined) { if (o.name === TANK_CATALOG.find(t => t.id === id)!.name) delete merged.name; else merged.name = o.name; }
    if (o.stats !== undefined) merged.stats = { ...(prev.stats || {}), ...o.stats };
    if (Object.keys(merged).length) next.tanks[id] = merged; else delete next.tanks[id];
  }
  setSetting(CATALOG_KEY, next, adminId);
  db.prepare(`INSERT INTO admin_audit_log (admin_id, action, target_type, reason, before_json, after_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(adminId, 'tanks_catalog_change', 'system', 'settings', before, JSON.stringify(next), now());
  return next;
}

/** Сброс правок машины к базовым значениям */
export function resetTankConfig(id: string, adminId: number): void {
  const cur = readOverrides();
  if (!cur.tanks[id]) return;
  delete cur.tanks[id];
  setSetting(CATALOG_KEY, cur, adminId);
}

// ─── Гараж ──────────────────────────────────────────────────────────────────────

export interface OwnedTank { id: string; owned: boolean; selected: boolean; upgrades: Upgrades; acquiredBy: string | null }

export function ensureStarter(userId: number): void {
  db.prepare(`INSERT OR IGNORE INTO tank_garage (user_id, tank_id, acquired_at, acquired_by) VALUES (?, ?, ?, 'default')`).run(userId, FREE_TANK, now());
  db.prepare(`INSERT OR IGNORE INTO tank_selected (user_id, tank_id, updated_at) VALUES (?, ?, ?)`).run(userId, FREE_TANK, now());
}

export function getGarage(userId: number): { selected: string; balance: number; tanks: OwnedTank[] } {
  ensureStarter(userId);
  const owned = db.prepare(`SELECT tank_id, acquired_by FROM tank_garage WHERE user_id = ?`).all(userId) as Array<{ tank_id: string; acquired_by: string }>;
  const sel = db.prepare(`SELECT tank_id FROM tank_selected WHERE user_id = ?`).get(userId) as { tank_id: string } | undefined;
  const ups = db.prepare(`SELECT tank_id, line, level FROM tank_upgrades WHERE user_id = ?`).all(userId) as Array<{ tank_id: string; line: string; level: number }>;
  const catalog = effectiveCatalog();
  const byTank: Record<string, Upgrades> = {};
  for (const u of ups) { byTank[u.tank_id] = normalizeUpgrades({ ...(byTank[u.tank_id] || {}), [u.line]: u.level }); }
  const ownedSet = new Set(owned.map(o => o.tank_id));
  const selected = sel?.tank_id && ownedSet.has(sel.tank_id) ? sel.tank_id : FREE_TANK;
  return {
    selected,
    balance: getBalance(userId),
    tanks: catalog.map(t => ({ id: t.id, owned: ownedSet.has(t.id), selected: selected === t.id, upgrades: byTank[t.id] || normalizeUpgrades(null), acquiredBy: owned.find(o => o.tank_id === t.id)?.acquired_by ?? null })),
  };
}

export class GarageError extends AppError {
  constructor(code: 'NOT_FOUND' | 'DISABLED' | 'ALREADY_OWNED' | 'NOT_OWNED' | 'MAX_LEVEL' | 'VALIDATION', message: string, status = 422) { super(code, message, status); }
}

function usableTank(id: string): TankDef {
  const t = effectiveCatalog().find(x => x.id === id);
  if (!t) throw new GarageError('NOT_FOUND', 'Такой машины нет', 404);
  if (t.disabled) throw new GarageError('DISABLED', 'Машина недоступна');
  return t;
}

export function buyTank(userId: number, tankId: string): { tank: TankDef; balance: number } {
  const t = usableTank(tankId);
  return tx(() => {
    ensureStarter(userId);
    const has = db.prepare(`SELECT 1 FROM tank_garage WHERE user_id = ? AND tank_id = ?`).get(userId, tankId);
    if (has) throw new GarageError('ALREADY_OWNED', 'Машина уже в гараже');
    let balance = getBalance(userId);
    if (t.price > 0) balance = debit(userId, t.price, { reason: 'tank_buy', sourceType: 'tank', note: `${tankId} («${t.name}»)` }).balanceAfter;
    db.prepare(`INSERT INTO tank_garage (user_id, tank_id, acquired_at, acquired_by) VALUES (?, ?, ?, 'shop')`).run(userId, tankId, now());
    return { tank: t, balance };
  });
}

export function buyUpgrade(userId: number, tankId: string, lineRaw: string): { level: number; cost: number; balance: number } {
  const t = usableTank(tankId);
  const line = UPGRADE_LINES.find(l => l.id === lineRaw)?.id as UpgradeLine | undefined;
  if (!line) throw new GarageError('VALIDATION', 'Неизвестная линия улучшения');
  return tx(() => {
    ensureStarter(userId);
    const has = db.prepare(`SELECT 1 FROM tank_garage WHERE user_id = ? AND tank_id = ?`).get(userId, tankId);
    if (!has) throw new GarageError('NOT_OWNED', 'Сначала купите машину');
    const row = db.prepare(`SELECT level FROM tank_upgrades WHERE user_id = ? AND tank_id = ? AND line = ?`).get(userId, tankId, line) as { level: number } | undefined;
    const level = row?.level || 0;
    if (level >= UPGRADE_MAX_LEVEL) throw new GarageError('MAX_LEVEL', 'Максимальный уровень');
    const cost = upgradeCost(t.price, level);
    const balance = cost > 0 ? debit(userId, cost, { reason: 'tank_upgrade', sourceType: 'tank', note: `${tankId}/${line}→${level + 1}` }).balanceAfter : getBalance(userId);
    db.prepare(`INSERT INTO tank_upgrades (user_id, tank_id, line, level) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, tank_id, line) DO UPDATE SET level = excluded.level`)
      .run(userId, tankId, line, level + 1);
    return { level: level + 1, cost, balance };
  });
}

export function selectTank(userId: number, tankId: string): string {
  usableTank(tankId);
  ensureStarter(userId);
  const has = db.prepare(`SELECT 1 FROM tank_garage WHERE user_id = ? AND tank_id = ?`).get(userId, tankId);
  if (!has) throw new GarageError('NOT_OWNED', 'Машина не куплена');
  db.prepare(`INSERT INTO tank_selected (user_id, tank_id, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET tank_id = excluded.tank_id, updated_at = excluded.updated_at`).run(userId, tankId, now());
  return tankId;
}

/** Выдать машину игроку (поддержка/награда) — без списания */
export function grantTank(adminId: number, userId: string | number, tankId: string): void {
  const t = tankById(tankId);
  if (!t) throw new GarageError('NOT_FOUND', 'Такой машины нет', 404);
  const uid = Number(userId);
  const u = db.prepare(`SELECT id, nickname FROM users WHERE id = ? OR nickname = ?`).get(uid, String(userId)) as { id: number; nickname: string } | undefined;
  if (!u) throw new GarageError('NOT_FOUND', 'Игрок не найден', 404);
  tx(() => {
    ensureStarter(u.id);
    db.prepare(`INSERT INTO tank_garage (user_id, tank_id, acquired_at, acquired_by) VALUES (?, ?, ?, 'admin') ON CONFLICT DO NOTHING`).run(u.id, tankId, now());
    db.prepare(`INSERT INTO admin_audit_log (admin_id, action, target_type, target_id, reason, created_at) VALUES (?, 'tank_grant', 'user', ?, ?, ?)`)
      .run(adminId, u.id, `Выдана машина ${tankId} («${t.name}») игроку ${u.nickname}`, now());
  });
}

/** Сбросить улучшения машины игрока (поддержка) */
export function resetUpgrades(adminId: number, userId: number, tankId: string): void {
  tx(() => {
    db.prepare(`DELETE FROM tank_upgrades WHERE user_id = ? AND tank_id = ?`).run(userId, tankId);
    db.prepare(`INSERT INTO admin_audit_log (admin_id, action, target_type, target_id, reason, created_at) VALUES (?, 'tank_upgrades_reset', 'user', ?, ?, ?)`)
      .run(adminId, userId, `Сброшены улучшения машины ${tankId}`, now());
  });
}

/** Загрузки для матча: выбранная машина, её улучшения и камуфляж (для createUserState через провайдер) */
export function loadoutsFor(userIds: number[]): Record<number, Loadout> {
  const out: Record<number, Loadout> = {};
  const catalog = effectiveCatalog();
  for (const uid of userIds) {
    const sel = db.prepare(`SELECT tank_id FROM tank_selected WHERE user_id = ?`).get(uid) as { tank_id: string } | undefined;
    const owned = db.prepare(`SELECT 1 FROM tank_garage WHERE user_id = ? AND tank_id = ?`).get(uid, sel?.tank_id || '');
    const tankId = sel?.tank_id && owned && catalog.some(t => t.id === sel.tank_id && !t.disabled) ? sel.tank_id : FREE_TANK;
    const ups = db.prepare(`SELECT line, level FROM tank_upgrades WHERE user_id = ? AND tank_id = ?`).all(uid, tankId) as Array<{ line: string; level: number }>;
    const upgrades: Record<string, number> = {};
    for (const u of ups) upgrades[u.line] = u.level;
    out[uid] = { tankId, upgrades: normalizeUpgrades(upgrades) };
    // камуфляж — только когда надет и предмет действующий; испорченный preview_config → без рисунка
    const eq = equippedCamoRow(uid);
    const camo = eq ? normalizeCamo(parsePreview(eq.preview_config)) : null;
    if (camo) out[uid].camo = camo;
  }
  return out;
}

function equippedCamoRow(userId: number): { item_id: number; preview_config: string | null } | undefined {
  return db.prepare(`SELECT ue.item_id, i.preview_config FROM user_equipped ue JOIN items i ON i.id = ue.item_id
    WHERE ue.user_id = ? AND ue.slot = ? AND i.category = ? AND i.active = 1 AND i.archived_at IS NULL`).get(userId, CAMO_SLOT, CAMO_CATEGORY) as { item_id: number; preview_config: string | null } | undefined;
}

// ─── Камуфляж ───────────────────────────────────────────────────────────────────

export interface GarageCamo {
  code: string; name: string;
  pattern: CamoPattern | null; colors: string[];
  rarityName: string | null; rarityColor: string | null;
  owned: boolean; equipped: boolean;
  price: number | null; inShop: boolean;
}

/** Все камуфляжи каталога с признаком «в инвентаре» и «надет» — для раздела гаража в телефоне */
export function getCamos(userId: number): GarageCamo[] {
  const rows = db.prepare(`SELECT i.id, i.code, i.name, i.preview_config, i.price, i.in_shop, r.name AS rarity_name, r.color AS rarity_color
    FROM items i LEFT JOIN rarities r ON r.id = i.rarity_id
    WHERE i.category = ? AND i.active = 1 AND i.archived_at IS NULL
    ORDER BY r.sort_order ASC, i.id ASC`).all(CAMO_CATEGORY) as Array<{ id: number; code: string; name: string; preview_config: string | null; price: number | null; in_shop: number; rarity_name: string | null; rarity_color: string | null }>;
  const owned = new Set((db.prepare(`SELECT ui.item_id FROM user_inventory ui JOIN items i ON i.id = ui.item_id WHERE ui.user_id = ? AND i.category = ? AND ui.quantity > 0`)
    .all(userId, CAMO_CATEGORY) as Array<{ item_id: number }>).map(r => r.item_id));
  const eq = equippedCamoRow(userId);
  return rows.map(r => {
    const c = normalizeCamo(parsePreview(r.preview_config));
    return {
      code: r.code, name: r.name, pattern: c?.pattern ?? null, colors: c?.colors ?? [],
      rarityName: r.rarity_name, rarityColor: r.rarity_color,
      owned: owned.has(r.id), equipped: eq?.item_id === r.id && owned.has(r.id),
      price: r.price, inShop: r.in_shop === 1,
    };
  });
}

/** После смены экипировки — как в inventory/routes.ts: владельцу событие, комнатам — свежее состояние */
function notifyEquipped(userId: number): void {
  const io = (globalThis as any).__io;
  if (!io) return;
  const rows = db.prepare('SELECT slot, item_id FROM user_equipped WHERE user_id = ?').all(userId) as Array<{ slot: string; item_id: number }>;
  io.to(`user:${userId}`).emit('equipped:changed', { equipped: Object.fromEntries(rows.map(r => [r.slot, r.item_id])) });
  const rooms = db.prepare('SELECT DISTINCT room_id FROM room_players WHERE user_id = ? AND left_at IS NULL').all(userId) as Array<{ room_id: number }>;
  for (const r of rooms) broadcastRoomState(r.room_id);
}

/** Надеть камуфляж (нужен в инвентаре) или снять ('none' / null). Возвращает код надетого или null */
export function setCamo(userId: number, code: string | null | undefined): string | null {
  if (!code || code === 'none') {
    db.prepare('DELETE FROM user_equipped WHERE user_id = ? AND slot = ?').run(userId, CAMO_SLOT);
    notifyEquipped(userId);
    return null;
  }
  const it = db.prepare(`SELECT id FROM items WHERE code = ? AND category = ? AND active = 1 AND archived_at IS NULL`).get(code, CAMO_CATEGORY) as { id: number } | undefined;
  if (!it) throw new GarageError('NOT_FOUND', 'Такого камуфляжа нет', 404);
  const has = db.prepare('SELECT 1 FROM user_inventory WHERE user_id = ? AND item_id = ? AND quantity > 0').get(userId, it.id);
  if (!has) throw new GarageError('NOT_OWNED', 'Этого камуфляжа у вас нет');
  db.prepare(`INSERT INTO user_equipped (user_id,slot,item_id,equipped_at) VALUES (?,?,?,?)
    ON CONFLICT(user_id, slot) DO UPDATE SET item_id = excluded.item_id, equipped_at = excluded.equipped_at`).run(userId, CAMO_SLOT, it.id, now());
  notifyEquipped(userId);
  return code;
}

/** Провайдер для менеджера комнат: гаражи + каталог на момент старта */
export const tanksLoadoutProvider = {
  loadouts: (userIds: number[]) => loadoutsFor(userIds),
  catalog: () => effectiveCatalog(),
};

/** Эффективные характеристики машины игрока — для гаража в телефоне */
export function garageDetails(userId: number) {
  const g = getGarage(userId);
  const catalog = effectiveCatalog();
  return {
    ...g,
    camos: getCamos(userId),
    details: g.tanks.map(t => {
      const def = catalog.find(c => c.id === t.id)!;
      const st = effectiveStats(def, t.upgrades);
      return { id: t.id, stats: st, next: UPGRADE_LINES.map(l => ({ line: l.id, level: t.upgrades[l.id], max: UPGRADE_MAX_LEVEL, cost: t.upgrades[l.id] >= UPGRADE_MAX_LEVEL ? 0 : upgradeCost(def.price, t.upgrades[l.id]) })) };
    }),
  };
}

// ─── Роутеры ────────────────────────────────────────────────────────────────────

export const tanksRouter = Router();
tanksRouter.get('/catalog', (_req, res) => res.json(getTanksConfig()));
tanksRouter.use(requireAuth);
tanksRouter.get('/garage', (req, res) => res.json(garageDetails(req.user!.userId)));
tanksRouter.post('/buy', (req, res, next) => {
  try {
    const b = z.object({ tankId: z.string().min(1).max(32) }).parse(req.body);
    const r = buyTank(req.user!.userId, b.tankId);
    res.json({ ok: true, tankId: r.tank.id, balance: r.balance });
  } catch (e) { next(e); }
});
tanksRouter.post('/upgrade', (req, res, next) => {
  try {
    const b = z.object({ tankId: z.string().min(1).max(32), line: z.string().min(1).max(16) }).parse(req.body);
    const r = buyUpgrade(req.user!.userId, b.tankId, b.line);
    res.json({ ok: true, ...r });
  } catch (e) { next(e); }
});
tanksRouter.post('/select', (req, res, next) => {
  try {
    const b = z.object({ tankId: z.string().min(1).max(32) }).parse(req.body);
    res.json({ ok: true, tankId: selectTank(req.user!.userId, b.tankId) });
  } catch (e) { next(e); }
});
// камуфляж: код предмета, 'none' или null — снять
tanksRouter.post('/camo', (req, res, next) => {
  try {
    const b = z.object({ code: z.string().min(1).max(64).nullable().optional() }).parse(req.body);
    res.json({ ok: true, code: setCamo(req.user!.userId, b.code) });
  } catch (e) { next(e); }
});

export const adminTanksRouter = Router();
adminTanksRouter.use(requireAdmin);
adminTanksRouter.get('/config', (_req, res) => res.json(getTanksConfig()));
adminTanksRouter.put('/config', (req, res, next) => {
  try { res.json({ ok: true, overrides: saveTanksConfig(req.body, req.adminUser!.userId), config: getTanksConfig() }); }
  catch (e) { next(e); }
});
adminTanksRouter.post('/config/:id/reset', (req, res) => {
  resetTankConfig(String(req.params.id), req.adminUser!.userId);
  res.json({ ok: true, config: getTanksConfig() });
});
adminTanksRouter.post('/grant', (req, res, next) => {
  try {
    const b = z.object({ userId: z.union([z.number(), z.string()]), tankId: z.string() }).parse(req.body);
    grantTank(req.adminUser!.userId, b.userId, b.tankId);
    res.json({ ok: true });
  } catch (e) { next(e); }
});
adminTanksRouter.post('/upgrades/reset', (req, res, next) => {
  try {
    const b = z.object({ userId: z.number(), tankId: z.string() }).parse(req.body);
    resetUpgrades(req.adminUser!.userId, b.userId, b.tankId);
    res.json({ ok: true });
  } catch (e) { next(e); }
});
adminTanksRouter.get('/garage/:userId', (req, res) => {
  const uid = Number(req.params.userId);
  if (!Number.isFinite(uid)) return res.status(422).json({ error: { code: 'VALIDATION', message: 'userId должен быть числом' } });
  res.json(getGarage(uid));
});
