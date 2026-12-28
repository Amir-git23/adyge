import crypto from 'node:crypto';
import { db, now, tx } from '../db/db.ts';
import { AppError } from '../utils/errors.ts';
import { grantItem, removeItem } from '../inventory/items.ts';
import { debit } from '../economy/wallet.ts';

export interface ActiveVersion {
  id: number; version: number;
  tiers: Array<{ rarityId: number; weight: number }>;
  items: Array<{ itemId: number; rarityId: number; weight: number }>;
  pityRules: Array<{ id: number; minRarityId: number; thresholdN: number }>;
}

export function getActiveVersion(caseId: number): ActiveVersion | null {
  const v = db.prepare('SELECT id, version FROM case_versions WHERE case_id = ? AND active = 1').get(caseId) as any;
  if (!v) return null;
  const tiers = db.prepare('SELECT rarity_id, weight FROM case_tiers WHERE version_id = ?').all(v.id) as any[];
  const items = db.prepare('SELECT item_id, rarity_id, weight FROM case_items WHERE version_id = ?').all(v.id) as any[];
  const pity = db.prepare('SELECT id, min_rarity_id, threshold_n FROM case_pity_rules WHERE version_id = ? AND active = 1').all(v.id) as any[];
  return {
    id: v.id, version: v.version,
    tiers: tiers.map(t => ({ rarityId: t.rarity_id, weight: t.weight })),
    items: items.map(i => ({ itemId: i.item_id, rarityId: i.rarity_id, weight: i.weight })),
    pityRules: pity.map(p => ({ id: p.id, minRarityId: p.min_rarity_id, thresholdN: p.threshold_n })),
  };
}

export function getDailyUsage(userId: number, caseId: number): { used: number; limit: number | null; remaining: number | null } {
  const d = new Date();
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const ov = db.prepare('SELECT daily_limit FROM user_case_limit_overrides WHERE user_id = ? AND case_id = ?').get(userId, caseId) as any;
  const def = db.prepare('SELECT default_daily_limit FROM case_limits WHERE case_id = ?').get(caseId) as any;
  const limit = ov ? ov.daily_limit : (def?.default_daily_limit ?? null);
  const u = db.prepare('SELECT count FROM user_case_opens WHERE user_id = ? AND case_id = ? AND day = ?').get(userId, caseId, day) as any;
  const used = u?.count ?? 0;
  return { used, limit, remaining: limit == null ? null : Math.max(0, limit - used) };
}

export function getCaseWithChances(userId: number, caseId: number) {
  const c = db.prepare(`SELECT c.*, ki.name as key_name FROM cases c JOIN items ki ON ki.id = c.key_item_id WHERE c.id = ?`).get(caseId) as any;
  if (!c) return null;
  const av = getActiveVersion(caseId);
  if (!av) return null;

  const tierTotal = av.tiers.reduce((s, t) => s + t.weight, 0);
  const tierProb: Record<number, number> = {};
  for (const t of av.tiers) tierProb[t.rarityId] = tierTotal > 0 ? t.weight / tierTotal : 0;

  const itemsByRarity: Record<number, typeof av.items> = {};
  for (const it of av.items) {
    if (!itemsByRarity[it.rarityId]) itemsByRarity[it.rarityId] = [];
    itemsByRarity[it.rarityId].push(it);
  }
  const itemProb: Record<number, number> = {};
  for (const [rid, its] of Object.entries(itemsByRarity)) {
    const total = its.reduce((s, i) => s + i.weight, 0);
    for (const it of its) itemProb[it.itemId] = (tierProb[Number(rid)] || 0) * (total > 0 ? it.weight / total : 0);
  }

  const itemsOut = av.items.map(it => {
    const info = db.prepare(`
      SELECT i.id, i.code, i.name, i.category, i.preview_config, i.asset_path,
             r.name as rn, r.color as rc, r.sort_order as ro
      FROM items i LEFT JOIN rarities r ON r.id = i.rarity_id WHERE i.id = ?
    `).get(it.itemId) as any;
    if (!info) return null;
    let previewConfig: any = null;
    try { previewConfig = info.preview_config ? JSON.parse(info.preview_config) : null; } catch {}
    return {
      itemId: it.itemId, code: info.code, name: info.name, category: info.category,
      previewConfig, assetPath: info.asset_path,
      rarityId: it.rarityId, rarityName: info.rn, rarityColor: info.rc, rarityOrder: info.ro ?? 0,
      probability: itemProb[it.itemId] || 0,
    };
  }).filter(Boolean);
  itemsOut.sort((a: any, b: any) => b.probability - a.probability);

  let pityRule: any = null;
  if (av.pityRules.length > 0) {
    const pr = av.pityRules[0];
    const r = db.prepare('SELECT name FROM rarities WHERE id = ?').get(pr.minRarityId) as any;
    pityRule = { minRarityId: pr.minRarityId, minRarityName: r?.name || '?', thresholdN: pr.thresholdN };
  }

  const u = getDailyUsage(userId, caseId);

  return {
    id: c.id, code: c.code, name: c.name, description: c.description,
    kind: c.kind || 'box',
    ticketPrice: c.ticket_price,
    keyItemId: c.key_item_id, keyName: c.key_name,
    versionId: av.id, version: av.version, active: c.active === 1,
    items: itemsOut, pityRule,
    dailyLimit: u.limit, dailyLimitUsed: u.used, dailyLimitRemaining: u.remaining,
  };
}

export function openCase(userId: number, caseId: number) {
  const c = db.prepare('SELECT * FROM cases WHERE id = ?').get(caseId) as any;
  if (!c) throw new AppError('NOT_FOUND', 'Кейс не найден', 404);
  if (c.active !== 1 || c.archived_at !== null) throw new AppError('VALIDATION', 'Кейс недоступен', 422);

  const av = getActiveVersion(caseId);
  if (!av) throw new AppError('VALIDATION', 'Нет активной версии', 422);

  const usage = getDailyUsage(userId, caseId);
  if (usage.limit !== null && usage.used >= usage.limit) {
    throw new AppError('CASE_LIMIT', `Дневной лимит исчерпан (${usage.used}/${usage.limit})`, 422);
  }

  const kind = c.kind || 'box';

  // Проверка оплаты: lottery — валюта, box — ключ
  if (kind === 'lottery') {
    if (!c.ticket_price || c.ticket_price <= 0) {
      throw new AppError('VALIDATION', 'Для лотереи не задана цена билета', 422);
    }
  } else {
    const keyInv = db.prepare('SELECT quantity FROM user_inventory WHERE user_id = ? AND item_id = ?').get(userId, c.key_item_id) as any;
    if (!keyInv || keyInv.quantity < 1) throw new AppError('NO_KEY', 'Нет ключа', 422);
  }

  const pityRow = db.prepare('SELECT counter FROM user_case_pity WHERE user_id = ? AND case_id = ?').get(userId, caseId) as any;
  const counter = pityRow?.counter ?? 0;
  const pityRule = av.pityRules[0];
  let pityTriggered = false;
  let picked: { itemId: number; rarityId: number; weight: number } | null = null;
  let rollTier = 0, rollItem = 0;

  if (pityRule && counter + 1 >= pityRule.thresholdN) {
    const minOrder = (db.prepare('SELECT sort_order FROM rarities WHERE id = ?').get(pityRule.minRarityId) as any)?.sort_order ?? 0;
    const eligibleIds = (db.prepare('SELECT id FROM rarities WHERE active = 1 AND sort_order >= ?').all(minOrder) as any[]).map(r => r.id);
    const eligibleItems = av.items.filter(i => eligibleIds.includes(i.rarityId));
    if (eligibleItems.length > 0) {
      const total = eligibleItems.reduce((s, i) => s + i.weight, 0);
      const roll = crypto.randomInt(0, Math.max(1, total));
      let acc = 0;
      for (const it of eligibleItems) { acc += it.weight; if (roll < acc) { picked = it; break; } }
      picked = picked || eligibleItems[0];
      pityTriggered = true;
      rollItem = roll;
    }
  }

  if (!picked) {
    const tierTotal = av.tiers.reduce((s, t) => s + t.weight, 0);
    if (tierTotal <= 0) throw new AppError('VALIDATION', 'Нулевые веса', 422);
    rollTier = crypto.randomInt(0, tierTotal);
    let acc = 0; let rarityId: number | null = null;
    for (const t of av.tiers) { acc += t.weight; if (rollTier < acc) { rarityId = t.rarityId; break; } }
    if (rarityId == null) rarityId = av.tiers[av.tiers.length - 1].rarityId;

    const inR = av.items.filter(i => i.rarityId === rarityId);
    if (inR.length === 0) throw new AppError('VALIDATION', 'В редкости нет предметов', 422);
    const total = inR.reduce((s, i) => s + i.weight, 0);
    rollItem = crypto.randomInt(0, total);
    let accI = 0;
    for (const it of inR) { accI += it.weight; if (rollItem < accI) { picked = it; break; } }
    picked = picked || inR[0];
  }

  const ts = now();
  const rarity = db.prepare('SELECT name, color, sort_order FROM rarities WHERE id = ?').get(picked!.rarityId) as any;
  const item = db.prepare('SELECT name, category, preview_config, asset_path FROM items WHERE id = ?').get(picked!.itemId) as any;
  let previewConfig: any = null;
  try { previewConfig = item.preview_config ? JSON.parse(item.preview_config) : null; } catch {}

  const openingId = tx(() => {
    if (kind === 'lottery') {
      debit(userId, c.ticket_price, {
        reason: 'lottery_ticket', sourceType: 'case', sourceId: c.id,
        note: `Билет лотереи ${c.name}`,
      });
    } else {
      if (!removeItem(userId, c.key_item_id, 1)) throw new AppError('NO_KEY', 'Нет ключа', 422);
    }

    grantItem(userId, picked!.itemId, 1, 'case', c.id);

    const info = db.prepare(`
      INSERT INTO case_openings (user_id,case_id,version_id,roll_tier,roll_item,rarity_id,item_id,pity_triggered,key_consumed,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)
    `).run(userId, c.id, av.id, rollTier, rollItem, picked!.rarityId, picked!.itemId,
      pityTriggered ? 1 : 0, kind === 'lottery' ? 0 : 1, ts);

    if (pityTriggered) {
      db.prepare(`INSERT INTO user_case_pity (user_id,case_id,counter,updated_at) VALUES (?,?,0,?)
        ON CONFLICT(user_id, case_id) DO UPDATE SET counter = 0, updated_at = excluded.updated_at`)
        .run(userId, c.id, ts);
    } else {
      db.prepare(`INSERT INTO user_case_pity (user_id,case_id,counter,updated_at) VALUES (?,?,1,?)
        ON CONFLICT(user_id, case_id) DO UPDATE SET counter = counter + 1, updated_at = excluded.updated_at`)
        .run(userId, c.id, ts);
    }

    const d = new Date();
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    db.prepare(`INSERT INTO user_case_opens (user_id,case_id,day,count) VALUES (?,?,?,1)
      ON CONFLICT(user_id, case_id, day) DO UPDATE SET count = count + 1`).run(userId, c.id, day);

    return Number(info.lastInsertRowid);
  });

  return {
    openingId, itemId: picked!.itemId, itemName: item.name,
    itemCategory: item.category, previewConfig, assetPath: item.asset_path,
    rarityId: picked!.rarityId, rarityName: rarity.name, rarityColor: rarity.color,
    rarityOrder: rarity.sort_order ?? 0,
    rollTier, rollItem, pityTriggered, versionId: av.id,
    keyConsumed: kind !== 'lottery',
    ticketPaid: kind === 'lottery' ? c.ticket_price : 0,
    kind,
  };
}

export function simulateCase(caseId: number, n: number) {
  const av = getActiveVersion(caseId);
  if (!av) throw new AppError('VALIDATION', 'Нет активной версии', 422);
  const tierTotal = av.tiers.reduce((s, t) => s + t.weight, 0);
  if (tierTotal <= 0) throw new AppError('VALIDATION', 'Нулевые веса', 422);

  const pityRule = av.pityRules[0];
  const minOrder = pityRule
    ? ((db.prepare('SELECT sort_order FROM rarities WHERE id = ?').get(pityRule.minRarityId) as any)?.sort_order ?? 0)
    : 0;
  const eligibleIds = pityRule
    ? (db.prepare('SELECT id FROM rarities WHERE active = 1 AND sort_order >= ?').all(minOrder) as any[]).map(r => r.id)
    : [];
  const eligibleItems = av.items.filter(i => eligibleIds.includes(i.rarityId));

  const byRarity: Record<string, number> = {};
  const byItem: Record<string, number> = {};
  let pityTriggers = 0;
  let counter = 0;

  for (let i = 0; i < n; i++) {
    let rarityId: number | null = null;
    let itemId: number | null = null;

    if (pityRule && counter + 1 >= pityRule.thresholdN && eligibleItems.length > 0) {
      const total = eligibleItems.reduce((s, it) => s + it.weight, 0);
      const roll = crypto.randomInt(0, Math.max(1, total));
      let acc = 0; let p = eligibleItems[0];
      for (const it of eligibleItems) { acc += it.weight; if (roll < acc) { p = it; break; } }
      rarityId = p.rarityId; itemId = p.itemId;
      counter = 0; pityTriggers++;
    } else {
      const rt = crypto.randomInt(0, tierTotal);
      let acc = 0;
      for (const t of av.tiers) { acc += t.weight; if (rt < acc) { rarityId = t.rarityId; break; } }
      if (rarityId == null) rarityId = av.tiers[av.tiers.length - 1].rarityId;

      const its = av.items.filter(x => x.rarityId === rarityId);
      const total = its.reduce((s, x) => s + x.weight, 0);
      const ri = crypto.randomInt(0, total);
      let a = 0;
      for (const it of its) { a += it.weight; if (ri < a) { itemId = it.itemId; break; } }
      if (itemId == null) itemId = its[its.length - 1].itemId;
      counter++;
    }

    const r = db.prepare('SELECT name FROM rarities WHERE id = ?').get(rarityId!) as any;
    const it = db.prepare('SELECT name FROM items WHERE id = ?').get(itemId!) as any;
    byRarity[r.name] = (byRarity[r.name] || 0) + 1;
    byItem[it.name] = (byItem[it.name] || 0) + 1;
  }
  return { total: n, byRarity, byItem, pityTriggers };
}
export function rollCasePrize(caseId: number): {
  itemId: number; rarityId: number; rarityName: string; rarityColor: string;
  itemName: string; itemCategory: string; previewConfig: any; assetPath: string | null;
  rarityOrder: number;
  rollTier: number; rollItem: number; versionId: number;
} {
  const c = db.prepare('SELECT * FROM cases WHERE id = ?').get(caseId) as any;
  if (!c) throw new AppError('NOT_FOUND', 'Кейс не найден', 404);
  const av = getActiveVersion(caseId);
  if (!av) throw new AppError('VALIDATION', 'Нет активной версии', 422);
  const tierTotal = av.tiers.reduce((s, t) => s + t.weight, 0);
  if (tierTotal <= 0) throw new AppError('VALIDATION', 'Нулевые веса', 422);

  const rollTier = crypto.randomInt(0, tierTotal);
  let acc = 0; let rarityId: number | null = null;
  for (const t of av.tiers) { acc += t.weight; if (rollTier < acc) { rarityId = t.rarityId; break; } }
  if (rarityId == null) rarityId = av.tiers[av.tiers.length - 1].rarityId;

  const inR = av.items.filter(i => i.rarityId === rarityId);
  if (inR.length === 0) throw new AppError('VALIDATION', 'В редкости нет предметов', 422);
  const total = inR.reduce((s, i) => s + i.weight, 0);
  const rollItem = crypto.randomInt(0, total);
  let accI = 0; let picked = inR[0];
  for (const it of inR) { accI += it.weight; if (rollItem < accI) { picked = it; break; } }

  const rarity = db.prepare('SELECT name, color, sort_order FROM rarities WHERE id = ?').get(picked.rarityId) as any;
  const item = db.prepare('SELECT name, category, preview_config, asset_path FROM items WHERE id = ?').get(picked.itemId) as any;
  let pc: any = null; try { pc = item.preview_config ? JSON.parse(item.preview_config) : null; } catch {}

  return {
    itemId: picked.itemId, rarityId: picked.rarityId,
    rarityName: rarity.name, rarityColor: rarity.color, rarityOrder: rarity.sort_order ?? 0,
    itemName: item.name, itemCategory: item.category,
    previewConfig: pc, assetPath: item.asset_path,
    rollTier, rollItem, versionId: av.id,
  };
}