/**
 * Каталог «Танков»: машины, их характеристики, линии улучшений и баланс.
 * Чистый TypeScript без DOM и сервера — используется движком, гаражом и админкой.
 *
 * Принцип честности: у каждой машины один «бюджет силы» (индекс ≈ 55), но разные профили —
 * лёгкие быстрые и хрупкие, тяжёлые медленные и живучие. Улучшения дают максимум +20…25 %
 * к характеристике, поэтому опытный игрок сильнее, но не непобедим. Все цифры открыты
 * игроку в гараже.
 */

export type TankClass = 'light' | 'medium' | 'heavy' | 'td';

export interface TankStats {
  /** прочность */
  hp: number;
  /** скорость, единиц арены в секунду */
  speed: number;
  /** доля урона, которую снимает броня (0.3 = −30 % урона) */
  armor: number;
  /** урон снаряда до брони */
  damage: number;
  /** перезарядка, секунды */
  reload: number;
  /** скорость снаряда */
  shellSpeed: number;
  /** время жизни снаряда, секунды (дальность = shellSpeed × shellLife) */
  shellLife: number;
  /** разворот корпуса, рад/с */
  turnRate: number;
  /** разворот башни, рад/с */
  turretTurn: number;
  /** радиус машины (для столкновений и отрисовки) */
  radius: number;
}

export interface TankDef {
  id: string;
  name: string;
  class: TankClass;
  /** короткое описание роли для гаража */
  description: string;
  stats: TankStats;
  /** цена в жьгъе; 0 — выдаётся всем */
  price: number;
  /** порядок в гараже */
  order: number;
  /** отключён ведущим — нельзя купить и выбрать */
  disabled?: boolean;
  /** способность, отличная от классовой (у машин v5.1 своя) */
  ability?: AbilityKind;
}

export type UpgradeLine = 'engine' | 'armor' | 'gun' | 'reload';
export const UPGRADE_LINES: Array<{ id: UpgradeLine; name: string; stat: keyof TankStats; hint: string }> = [
  { id: 'engine', name: 'Двигатель', stat: 'speed', hint: '+4 % скорости за уровень' },
  { id: 'armor', name: 'Броня', stat: 'hp', hint: '+5 % прочности за уровень' },
  { id: 'gun', name: 'Орудие', stat: 'damage', hint: '+4 % урона за уровень' },
  { id: 'reload', name: 'Перезарядка', stat: 'reload', hint: '−3 % времени перезарядки за уровень' },
];
export const UPGRADE_MAX_LEVEL = 5;

/** Прирост за уровень (доля), применяется мультипликативно к базовой характеристике */
export const UPGRADE_PER_LEVEL: Record<UpgradeLine, number> = { engine: 0.04, armor: 0.05, gun: 0.04, reload: -0.03 };

export const TANK_CATALOG: TankDef[] = [
  {
    id: 'aslan', name: 'Аслан', class: 'medium', order: 1, price: 0,
    description: 'Универсальная машина: хватает скорости, брони и огня. Выдаётся всем.',
    stats: { hp: 100, speed: 170, armor: 0.15, damage: 26, reload: 1.1, shellSpeed: 560, shellLife: 1.3, turnRate: 4.5, turretTurn: 6, radius: 40 },
  },
  {
    id: 'veter', name: 'Ветер', class: 'light', order: 2, price: 350,
    description: 'Разведчик: очень быстрый, стреляет часто, но тонкая броня.',
    stats: { hp: 78, speed: 230, armor: 0.08, damage: 18, reload: 0.65, shellSpeed: 600, shellLife: 1.1, turnRate: 6, turretTurn: 8, radius: 34 },
  },
  {
    id: 'shtorm', name: 'Шторм', class: 'light', order: 3, price: 600,
    description: 'Быстрый рейдер: чуть прочнее и злее «Ветра», почти так же стремителен.',
    stats: { hp: 90, speed: 200, armor: 0.12, damage: 22, reload: 0.85, shellSpeed: 580, shellLife: 1.2, turnRate: 5.5, turretTurn: 7, radius: 38 },
  },
  {
    id: 'sokol', name: 'Сокол', class: 'td', order: 4, price: 900,
    description: 'Снайпер: дальний и мощный выстрел, медленная перезарядка и слабая броня.',
    stats: { hp: 80, speed: 150, armor: 0.1, damage: 50, reload: 2.3, shellSpeed: 820, shellLife: 1.9, turnRate: 3.5, turretTurn: 5, radius: 38 },
  },
  {
    id: 'nart', name: 'Нарт', class: 'heavy', order: 5, price: 1300,
    description: 'Тяжёлый таран: много брони и прочности, медленный ход и перезарядка.',
    stats: { hp: 150, speed: 120, armor: 0.3, damage: 27, reload: 1.5, shellSpeed: 520, shellLife: 1.2, turnRate: 3, turretTurn: 4.5, radius: 47 },
  },
  {
    id: 'grom', name: 'Гром', class: 'heavy', order: 6, price: 1800,
    description: 'Осадная машина: сокрушительный урон, самые медленные снаряд и перезарядка.',
    stats: { hp: 140, speed: 105, armor: 0.25, damage: 60, reload: 2.8, shellSpeed: 440, shellLife: 1.6, turnRate: 2.8, turretTurn: 4, radius: 48 },
  },
  {
    // v5.1: машины с собственными способностями
    id: 'kometa', name: 'Комета', class: 'td', order: 7, price: 1100, ability: 'missile',
    description: 'Ракетная машина: выпускает самонаводящуюся ракету — она догоняет цель, но её можно сбить дымом или перехитрить.',
    stats: { hp: 95, speed: 170, armor: 0.14, damage: 34, reload: 1.3, shellSpeed: 560, shellLife: 1.3, turnRate: 4, turretTurn: 6, radius: 38 },
  },
  {
    id: 'vulkan', name: 'Вулкан', class: 'heavy', order: 8, price: 1500, ability: 'mortar',
    description: 'Миномётная батарея: накрывает три точки за укрытиями — стены от залпа не спасают.',
    stats: { hp: 140, speed: 112, armor: 0.26, damage: 43, reload: 2.1, shellSpeed: 470, shellLife: 1.55, turnRate: 3, turretTurn: 4.2, radius: 47 },
  },
  {
    id: 'iskra', name: 'Искра', class: 'light', order: 9, price: 1000, ability: 'jam',
    description: 'Разведчик-связист: импульс ЭМИ отключает орудия всех врагов рядом на две секунды.',
    stats: { hp: 90, speed: 205, armor: 0.1, damage: 24, reload: 0.9, shellSpeed: 590, shellLife: 1.15, turnRate: 5.6, turretTurn: 7.5, radius: 37 },
  },
  {
    id: 'val', name: 'Вал', class: 'heavy', order: 10, price: 1400, ability: 'fort',
    description: 'Инженерная машина: мгновенно насыпает мешки с песком перед собой — укрытие там, где нужно.',
    stats: { hp: 150, speed: 118, armor: 0.28, damage: 30, reload: 1.55, shellSpeed: 510, shellLife: 1.2, turnRate: 3.2, turretTurn: 4.6, radius: 47 },
  },
];

export const CLASS_NAMES: Record<TankClass, string> = { light: 'Лёгкий', medium: 'Средний', heavy: 'Тяжёлый', td: 'Истребитель' };

// ─── Способности по классам ──────────────────────────────────────────────────────
// У каждого класса одна активная способность (кнопка на телефоне, перезарядка — в секундах).
// Числа эффекта — в engine.ts (ABILITY_PARAMS), здесь — название, описание и кулдаун.

export type AbilityKind = 'dash' | 'adrenaline' | 'guard' | 'sniper' | 'missile' | 'mortar' | 'jam' | 'fort';

export interface AbilityDef {
  kind: AbilityKind;
  name: string;
  /** для кнопки и чипов */
  short: string;
  description: string;
  /** перезарядка, с */
  cooldown: number;
  /** пиктограмма для интерфейсов */
  icon: string;
}

export const ABILITIES: Record<AbilityKind, AbilityDef> = {
  dash: { kind: 'dash', name: 'Рывок', short: 'рывок', icon: '»', description: '0,4 с скорость ×3 в направлении хода: уйти из-под огня или сократить дистанцию', cooldown: 9 },
  adrenaline: { kind: 'adrenaline', name: 'Адреналин', short: 'адреналин', icon: '⚡', description: '4 с перезарядка вдвое быстрее — выигрывает дуэль в упор', cooldown: 10 },
  guard: { kind: 'guard', name: 'Щит', short: 'щит', icon: '🛡', description: '3 с получает только 40 % урона: дожать под огнём или дойти до укрытия', cooldown: 12 },
  sniper: { kind: 'sniper', name: 'Снайперский выстрел', short: 'снайпер', icon: '◎', description: 'следующий выстрел быстрее, пробивает броню, урон растёт с дистанцией (×1,2 … ×2)', cooldown: 9 },
  // v5.1 — собственные способности новых машин
  missile: { kind: 'missile', name: 'Самонаводящаяся ракета', short: 'ракета', icon: '🚀', description: 'пускает ракету во врага по курсу ствола (в секторе 140°): она догоняет цель, теряет её в дыму и взрывается — 48 урона напрямую, половина рядом', cooldown: 9 },
  mortar: { kind: 'mortar', name: 'Миномётный залп', short: 'залп', icon: '💣', description: 'три снаряда падают на 460 ед. впереди по курсу ствола — через укрытия; отметки видны 1,1 с, успей уйти', cooldown: 12 },
  jam: { kind: 'jam', name: 'ЭМИ-импульс', short: 'ЭМИ', icon: '⛔', description: 'отключает орудия всех врагов в радиусе 280 ед. на 2,2 с — можно прорваться или уйти', cooldown: 11 },
  fort: { kind: 'fort', name: 'Блиндаж', short: 'блиндаж', icon: '🧱', description: 'мгновенно насыпает стену из мешков с песком перед машиной (170 ед.) — укрытие там, где нужно; ломается огнём', cooldown: 16 },
};

/** классовые способности (у машин без своей) */
export const CLASS_ABILITY: Record<TankClass, AbilityDef> = {
  light: ABILITIES.dash, medium: ABILITIES.adrenaline, heavy: ABILITIES.guard, td: ABILITIES.sniper,
};

export function abilityOfClass(cls: TankClass | string | undefined): AbilityDef {
  return CLASS_ABILITY[(cls as TankClass)] || CLASS_ABILITY.medium;
}

/** способность конкретной машины: своя, если объявлена, иначе классовая */
export function abilityOfTank(def: { class: TankClass; ability?: AbilityKind } | string | undefined): AbilityDef {
  if (!def || typeof def === 'string') return abilityOfClass(def as string | undefined);
  return (def.ability && ABILITIES[def.ability]) || abilityOfClass(def.class);
}

export type Upgrades = Record<UpgradeLine, number>;
export const EMPTY_UPGRADES: Upgrades = { engine: 0, armor: 0, gun: 0, reload: 0 };

export interface Loadout {
  tankId: string;
  upgrades: Upgrades;
  /** камуфляж из инвентаря (косметика, на игру не влияет) */
  camo?: CamoSpec | null;
}

// ─── Камуфляжи (косметика) ──────────────────────────────────────────────────────
/** Рисунок и 2–4 цвета; приходит из preview_config предмета инвентаря (слот user_equipped 'tank_camouflage') */
export type CamoPattern = 'stripes' | 'spots' | 'winter' | 'desert' | 'forest' | 'digital' | 'tiger';
export interface CamoSpec { pattern: CamoPattern; colors: string[] }
export const CAMO_PATTERNS: CamoPattern[] = ['stripes', 'spots', 'winter', 'desert', 'forest', 'digital', 'tiger'];
const HEX = /^#[0-9a-f]{6}$/i;

/** Допустить только корректный камуфляж: известный рисунок и 2–4 цвета #rrggbb */
export function normalizeCamo(c: unknown): CamoSpec | null {
  const o = (c && typeof c === 'object' ? c : null) as { pattern?: unknown; colors?: unknown } | null;
  if (!o || typeof o.pattern !== 'string' || !(CAMO_PATTERNS as string[]).includes(o.pattern)) return null;
  const colors = Array.isArray(o.colors) ? o.colors.filter((x): x is string => typeof x === 'string' && HEX.test(x)) : [];
  if (colors.length < 2) return null;
  return { pattern: o.pattern as CamoPattern, colors: colors.slice(0, 4) };
}

export function tankById(id: unknown): TankDef | undefined {
  return TANK_CATALOG.find(t => t.id === id);
}

/** Существует ли машина и можно ли её использовать */
export function isTankUsable(id: unknown): boolean {
  const t = tankById(id);
  return !!t && !t.disabled;
}

/** Обрезает уровни улучшений до 0..5 и отбрасывает неизвестные линии */
export function normalizeUpgrades(u: unknown): Upgrades {
  const src = (u && typeof u === 'object' ? u : {}) as Record<string, unknown>;
  const out = { ...EMPTY_UPGRADES };
  for (const line of UPGRADE_LINES) {
    const n = Number(src[line.id]);
    out[line.id] = Number.isFinite(n) ? Math.min(UPGRADE_MAX_LEVEL, Math.max(0, Math.round(n))) : 0;
  }
  return out;
}

/** Толерантный разбор загрузки (гаража) игрока; неизвестная машина → «Аслан» */
export function normalizeLoadout(l: unknown, catalog: TankDef[] = TANK_CATALOG): Loadout {
  const src = (l && typeof l === 'object' ? l : {}) as Record<string, unknown>;
  const usable = (id: unknown) => { const t = catalog.find(x => x.id === id); return !!t && !t.disabled; };
  const tankId = typeof src.tankId === 'string' && usable(src.tankId) ? src.tankId : 'aslan';
  const camo = normalizeCamo(src.camo);
  return camo ? { tankId, upgrades: normalizeUpgrades(src.upgrades), camo } : { tankId, upgrades: normalizeUpgrades(src.upgrades) };
}

/** Характеристики машины с учётом улучшений */
export function effectiveStats(def: TankDef, upgrades: Upgrades): TankStats {
  const s = def.stats;
  const lv = (line: UpgradeLine) => Math.min(UPGRADE_MAX_LEVEL, Math.max(0, upgrades[line] || 0));
  return {
    ...s,
    speed: s.speed * Math.pow(1 + UPGRADE_PER_LEVEL.engine, lv('engine')),
    hp: Math.round(s.hp * Math.pow(1 + UPGRADE_PER_LEVEL.armor, lv('armor'))),
    damage: s.damage * Math.pow(1 + UPGRADE_PER_LEVEL.gun, lv('gun')),
    reload: s.reload * Math.pow(1 + UPGRADE_PER_LEVEL.reload, lv('reload')),
  };
}

/** Стоимость следующего уровня (level = уже купленные уровни, 0..4). 5-й уровень — потолок. */
export function upgradeCost(tankPrice: number, level: number): number {
  if (level >= UPGRADE_MAX_LEVEL) return 0;
  const base = 30 + Math.max(0, tankPrice) * 0.08;
  return Math.round(base * Math.pow(1.5, level));
}

/** Сумма всех уровней линии */
export function upgradeLineCost(tankPrice: number): number {
  let sum = 0;
  for (let l = 0; l < UPGRADE_MAX_LEVEL; l++) sum += upgradeCost(tankPrice, l);
  return sum;
}

/** Урон в секунду с учётом перезарядки */
export function dps(st: TankStats): number { return st.damage / st.reload; }
/** «Эффективная прочность»: сколько урона нужно нанести до уничтожения */
export function ehp(st: TankStats): number { return st.hp / (1 - Math.min(0.8, st.armor)); }
/** Дальность выстрела */
export function range(st: TankStats): number { return st.shellSpeed * st.shellLife; }

/**
 * Индекс силы — единый бюджет машины: √(DPS × EHP) × мобильность × дальность.
 * У всех машин ≈ 55: больше одного — меньше другого. Показывается в админке и гараже,
 * чтобы баланс был прозрачным.
 */
export function powerIndex(st: TankStats): number {
  const mobility = 0.6 + st.speed / 500;
  const reach = 0.85 + range(st) / 3000;
  return Math.round(Math.sqrt(dps(st) * ehp(st)) * mobility * reach * 10) / 10;
}

/** Индекс машины с улучшениями и без — для сравнения в гараже */
export function tankPower(def: TankDef, upgrades: Upgrades = EMPTY_UPGRADES): { base: number; withUpgrades: number } {
  return { base: powerIndex(def.stats), withUpgrades: powerIndex(effectiveStats(def, upgrades)) };
}

/** Сводка по каталогу для админки: индекс силы каждой машины (баланс) */
export function catalogBalance(): Array<{ id: string; name: string; base: number; maxed: number }> {
  const maxed: Upgrades = { engine: UPGRADE_MAX_LEVEL, armor: UPGRADE_MAX_LEVEL, gun: UPGRADE_MAX_LEVEL, reload: UPGRADE_MAX_LEVEL };
  return TANK_CATALOG.map(t => ({ id: t.id, name: t.name, base: powerIndex(t.stats), maxed: powerIndex(effectiveStats(t, maxed)) }));
}

/** Шкалы для гаража (0..1) — чтобы рисовать полоски характеристик */
export const STAT_SCALE: Record<keyof TankStats, { max: number; label: string }> = {
  hp: { max: 200, label: 'Прочность' },
  speed: { max: 260, label: 'Скорость' },
  armor: { max: 0.4, label: 'Броня' },
  damage: { max: 70, label: 'Урон' },
  reload: { max: 3, label: 'Перезарядка' },
  shellSpeed: { max: 900, label: 'Скорость снаряда' },
  shellLife: { max: 2, label: 'Дальность' },
  turnRate: { max: 7, label: 'Разворот' },
  turretTurn: { max: 9, label: 'Башня' },
  radius: { max: 30, label: 'Размер' },
};
