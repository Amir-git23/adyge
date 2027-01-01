import { db, now, tx } from '../db/db.ts';
import type { CamoSpec } from '../../../games/tanks/catalog.ts';

// ─── Камуфляжи «Танков»: предметы-косметика, «Танковый кейс» и заливка при старте ──
// Камуфляж — предмет категории tank_camouflage: рисунок (CamoSpec) лежит в preview_config,
// на бой влияния нет. Надетый камуфляж хранится в user_equipped (слот tank_camouflage);
// его читает гараж (tanksLoadoutProvider) и отдаёт в загрузке матча, а ТВ рисует поверх корпуса.
// Заливка идемпотентна: существующие записи не трогает (ведущий мог их править).

export const CAMO_CATEGORY = 'tank_camouflage';
export const CAMO_SLOT = 'tank_camouflage';
export const CAMO_CASE_CODE = 'tanks_camo_case';
/** У кейса обязан быть ключ (key_item_id NOT NULL, список кейсов JOIN-ит предметы) — даже у лотереи */
const CAMO_TICKET_CODE = 'tank_case_ticket';

export interface CamoItemDef {
  code: string; name: string; description: string;
  /** код редкости в таблице rarities */
  rarity: string;
  /** вес в кейсе (относительный) */
  weight: number;
  camo: CamoSpec;
  /** цена в магазине; без цены — только из кейса */
  price?: number;
}

export const TANK_CAMO_ITEMS: CamoItemDef[] = [
  { code: 'camo_stripes_ash', name: 'Пепельные полосы', description: 'Косые серые полосы — как дым над полем', rarity: 'common', weight: 30, price: 120, camo: { pattern: 'stripes', colors: ['#2f3a44', '#8d9aa5', '#c9d1d8'] } },
  { code: 'camo_spots_steppe', name: 'Степные пятна', description: 'Пятна выгоревшей травы и солнца', rarity: 'common', weight: 30, price: 120, camo: { pattern: 'spots', colors: ['#7a8a4a', '#b9a46a', '#4f5d33'] } },
  { code: 'camo_desert_dune', name: 'Барханные волны', description: 'Песчаные волны знойной пустыни', rarity: 'rare', weight: 12, camo: { pattern: 'desert', colors: ['#d9b26a', '#b0803f', '#efe0b8'] } },
  { code: 'camo_forest_grove', name: 'Лесная роща', description: 'Зелёные кроны и бурая земля', rarity: 'rare', weight: 12, camo: { pattern: 'forest', colors: ['#2f5d34', '#6b4b2a', '#1f3d24'] } },
  { code: 'camo_winter_pass', name: 'Зимний перевал', description: 'Снежные пятна на бледной броне', rarity: 'epic', weight: 8, camo: { pattern: 'winter', colors: ['#dfe8ee', '#ffffff', '#9fb4c4'] } },
  { code: 'camo_tiger_night', name: 'Ночной тигр', description: 'Чёрные полосы с янтарным отливом', rarity: 'epic', weight: 5, camo: { pattern: 'tiger', colors: ['#15181d', '#c7862b', '#e9b45a'] } },
  { code: 'camo_digital_storm', name: 'Цифровой шторм', description: 'Пиксельный рисунок грозового неба', rarity: 'legendary', weight: 2.5, camo: { pattern: 'digital', colors: ['#1e3a5f', '#3b6ea8', '#8fb8e0', '#0f1f33'] } },
  { code: 'camo_ashen_king', name: 'Пепельный король', description: 'Чёрно-золотые полосы — корона коллекции', rarity: 'mythic', weight: 0.5, camo: { pattern: 'tiger', colors: ['#0b0c10', '#d4a437', '#f1d27a'] } },
];

/** Цена билета «Танкового кейса» */
export const CAMO_CASE_TICKET_PRICE = 150;
/** Выкуп за повтор из кейса — по редкости */
const SELL_BY_RARITY: Record<string, number> = { common: 40, rare: 50, epic: 70, legendary: 120, mythic: 250 };
/** Имена редкостей по умолчанию — запасной поиск, если коды в таблице другие */
const RARITY_NAMES: Record<string, string> = { common: 'Обычная', rare: 'Редкая', epic: 'Эпическая', legendary: 'Легендарная', mythic: 'Мифическая' };

function rarityId(code: string): number | null {
  const byCode = db.prepare('SELECT id FROM rarities WHERE code = ?').get(code) as { id: number } | undefined;
  if (byCode) return byCode.id;
  const byName = db.prepare('SELECT id FROM rarities WHERE name = ?').get(RARITY_NAMES[code]) as { id: number } | undefined;
  return byName?.id ?? null;
}

/** JSON из preview_config или null, если запись испорчена */
export function parsePreview(s: string | null): any {
  if (!s) return null;
  try { return JSON.parse(s); } catch { return null; }
}

/** Залить камуфляжи, билет и «Танковый кейс» (повторный вызов ничего не меняет) */
export function ensureTankCosmeticsSeed(): void {
  tx(() => {
    const ts = now();
    const ids: Record<string, number> = {};
    for (const d of TANK_CAMO_ITEMS) {
      const rid = rarityId(d.rarity);
      if (!rid) { console.warn(`[tanks-camo] нет редкости «${d.rarity}» — камуфляж ${d.code} пропущен`); continue; }
      db.prepare(`INSERT INTO items (code,name,description,category,rarity_id,preview_config,color,price,sell_price,soulbound,in_shop,active,created_at)
        VALUES (?,?,?,?,?,?,?,?,?,0,?,1,?) ON CONFLICT(code) DO NOTHING`)
        .run(d.code, d.name, d.description, CAMO_CATEGORY, rid, JSON.stringify(d.camo), d.camo.colors[0], d.price ?? null, SELL_BY_RARITY[d.rarity] ?? 40, d.price ? 1 : 0, ts);
      ids[d.code] = (db.prepare('SELECT id FROM items WHERE code = ?').get(d.code) as { id: number }).id;
    }
    if (db.prepare('SELECT 1 FROM cases WHERE code = ?').get(CAMO_CASE_CODE)) return;
    const seedCount = Object.keys(ids).length;
    if (!seedCount) { console.warn('[tanks-camo] кейс не создан: нет ни одного камуфляжа'); return; }
    // билет: ключ кейса, в лотерее не расходуется (оплата — ticket_price из кошелька)
    db.prepare(`INSERT INTO items (code,name,description,category,rarity_id,color,price,sell_price,soulbound,in_shop,active,created_at)
      VALUES (?,?,?,?,?, ?,NULL,NULL,0,0,1,?) ON CONFLICT(code) DO NOTHING`)
      .run(CAMO_TICKET_CODE, 'Билет танкового кейса', 'Нужен только для кейса «Танковый кейс»: открытие оплачивается из кошелька', 'key', rarityId('common'), '#8b5cf6', ts);
    const ticketId = (db.prepare('SELECT id FROM items WHERE code = ?').get(CAMO_TICKET_CODE) as { id: number }).id;
    const names = TANK_CAMO_ITEMS.filter(d => ids[d.code]).map(d => d.name);
    const cid = Number(db.prepare(`INSERT INTO cases (code,name,description,key_item_id,kind,ticket_price,color,active,created_at) VALUES (?,?,?,?,'lottery',?,?,1,?)`)
      .run(CAMO_CASE_CODE, 'Танковый кейс', `${seedCount} камуфляжей для машин — от обычных до мифического «${names[names.length - 1]}». На бой не влияет.`, ticketId, CAMO_CASE_TICKET_PRICE, '#8b5cf6', ts).lastInsertRowid);
    const vid = Number(db.prepare(`INSERT INTO case_versions (case_id,version,active,created_by,created_at) VALUES (?,1,1,NULL,?)`).run(cid, ts).lastInsertRowid);
    // Веса в БД целые: 2,5 и 0,5 умножаем на 2 (пропорции те же: 30/30/12/12/8/5/2,5/0,5 → 60/60/24/24/16/10/5/1)
    const tiers = new Map<number, number>();
    for (const d of TANK_CAMO_ITEMS) {
      const itemId = ids[d.code]; if (!itemId) continue;
      const rid = (db.prepare('SELECT rarity_id FROM items WHERE id = ?').get(itemId) as { rarity_id: number }).rarity_id;
      const w = Math.round(d.weight * 2);
      db.prepare('INSERT INTO case_items (version_id,item_id,rarity_id,weight) VALUES (?,?,?,?)').run(vid, itemId, rid, w);
      tiers.set(rid, (tiers.get(rid) || 0) + w);
    }
    for (const [rid, w] of tiers) db.prepare('INSERT INTO case_tiers (version_id,rarity_id,weight) VALUES (?,?,?)').run(vid, rid, w);
    console.log(`[tanks-camo] Залито камуфляжей: ${seedCount}, кейс «Танковый кейс» (билет ${CAMO_CASE_TICKET_PRICE})`);
  });
}
