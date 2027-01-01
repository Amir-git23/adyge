/**
 * Движок «Танков» — авторитетная симуляция на сервере. Чистый TypeScript: ни DOM, ни времени
 * системы, ни случайности без seed. Один и тот же seed + последовательность входов даёт
 * один и тот же матч (проверяется тестом).
 *
 * Игрок шлёт только намерение (вектор движения, угол прицела, «стрелять», способность, мина,
 * дым, тип снаряда), а сервер сам считает позицию, поворот башни, перезарядку, рикошеты,
 * зоны попадания, урон, разрушение укрытий, захват турелей — подменить что-либо на телефоне нельзя.
 *
 * Механики (кратко):
 * - зоны поражения: лоб ×0,8 (при скользящем попадании — рикошет, ×0,25), борт ×1,15, корма ×1,4;
 * - рикошеты от стен: скользящий снаряд отскакивает (до MAX_RICOCHETS раз, урон ×0,65 за отскок);
 * - разрушаемые укрытия: кирпич, дерево, мешки — ломаются, сталь/скала/лёд — нет;
 * - бонусов семь: аптечка, ускорение, мины, дым, бронебойные, осколочно-фугасные, ярость;
 * - способность по классу: рывок / адреналин / щит / снайперский выстрел;
 * - турели: нейтральные пушки захватываются «постойте рядом 2,5 с» и стреляют по врагам;
 * - погода и зоны земли: дождь (скольжение), туман (короче дальность), ночь, снег, вода/грязь/лёд.
 */
import { effectiveStats, normalizeLoadout, tankById, TANK_CATALOG, type Loadout, type TankStats, type Upgrades, type TankDef, abilityOfClass, type AbilityKind, type TankClass } from './catalog.ts';

export const ARENA_W = 2000;
export const ARENA_H = 1125;
/** Шаг симуляции, с */
export const STEP = 1 / 20;
/** Максимальный вклад одного шага (после паузы/зависания матч не «телепортируется») */
export const MAX_DT = 0.25;
/** Радиус снаряда */
export const SHELL_RADIUS = 6;
/** Скорость подбора бонуса: радиус касания */
export const POWERUP_RADIUS = 22;
export const COUNTDOWN_S = 3;
export const RESPAWN_S = 3;
export const SPAWN_PROTECT_S = 2.5;
export const BOOST_S = 5;
export const BOOST_FACTOR = 1.45;
export const REPAIR_FRACTION = 0.35;
export const MAX_POWERUPS = 4;
export const POWERUP_INTERVAL_S = 10;
export const MAX_INPUT_RATE_HZ = 30;
/** Если игрок молчит дольше — его вход сбрасывается (телефон ушёл в сон) */
export const INPUT_STALE_S = 1;

// ─── Рикошеты и зоны поражения ──────────────────────────────────────────────────
export const MAX_RICOCHETS = 2;
export const RICOCHET_DAMAGE = 0.65;
export const ZONE_MULT: Record<HitZone, number> = { front: 0.8, side: 1.15, rear: 1.4 };
/** лоб — конус 100°…180° от направления движения снаряда относительно носа (cos 100°) */
export const ZONE_FRONT_COS = Math.cos((100 * Math.PI) / 180);
/** скользящее попадание в лоб: снаряд идёт меньше чем в 25° от плоскости лобовой плиты (cos 115°) — срывается */
export const GRAZE_COS = Math.cos((115 * Math.PI) / 180);
export const GRAZE_DAMAGE = 0.25;

// ─── Боеприпасы ─────────────────────────────────────────────────────────────────
export const AMMO_GIFT = 5;
export const AP_DAMAGE = 1.3;
export const AP_ARMOR_PIERCE = 0.5;
export const AP_OBSTACLE = 0.6;
export const HE_DAMAGE = 0.9;
export const HE_OBSTACLE = 2.2;
export const HE_SPLASH_R = 100;
export const HE_SPLASH_FRACTION = 0.5;
export const SNIPER_SPEED = 1.3;
export const SNIPER_RANGE_MULT = 1.15;
export const SNIPER_MIN = 1.2;
export const SNIPER_MAX = 2;
export const SNIPER_FULL_DISTANCE = 700;

// ─── Мины ───────────────────────────────────────────────────────────────────────
export const MINE_GIFT = 2;
export const MINE_MAX = 4;
export const MINE_DAMAGE = 45;
export const MINE_TRIGGER_R = 42;
export const MINE_BLAST_R = 95;
export const MINE_ARM_S = 1;
export const MINE_LIFE_S = 45;
export const MINE_OBSTACLE = 2;
export const DEPLOY_COOLDOWN_S = 0.8;

// ─── Дым ────────────────────────────────────────────────────────────────────────
export const SMOKE_GIFT = 2;
export const SMOKE_MAX = 4;
export const SMOKE_R = 120;
export const SMOKE_S = 6;

// ─── Ярость ─────────────────────────────────────────────────────────────────────
export const RAGE_S = 6;
export const RAGE_DAMAGE = 1.35;
export const RAGE_RELOAD = 0.7;

// ─── Способности (эффекты; названия и кулдаун — в catalog.ts) ───────────────────
export const ABILITY_PARAMS: Record<AbilityKind, { duration: number; value: number }> = {
  dash: { duration: 0.4, value: 3 },
  adrenaline: { duration: 4, value: 0.5 },
  guard: { duration: 3, value: 0.4 },
  sniper: { duration: 6, value: 1 },
};

// ─── Турели ─────────────────────────────────────────────────────────────────────
export const TURRET_HP = 220;
export const TURRET_ARMOR = 0.2;
export const TURRET_RANGE = 430;
export const TURRET_RELOAD = 1.5;
export const TURRET_DAMAGE = 16;
export const TURRET_SHELL_SPEED = 520;
export const TURRET_TURN = 4;
export const TURRET_CAPTURE_S = 2.5;
export const TURRET_CAPTURE_R = 95;
export const TURRET_RESPAWN_S = 18;
export const TURRET_RADIUS = 26;

// ─── Погода и зоны земли ────────────────────────────────────────────────────────
export type Weather = 'clear' | 'rain' | 'fog' | 'night' | 'snow';
export type WeatherSetting = 'auto' | Weather;
export interface WeatherFx { speed: number; grip: number; turn: number; range: number; smoke: number; turretRange: number; label: string }
export const WEATHER: Record<Weather, WeatherFx> = {
  clear: { speed: 1, grip: 0, turn: 1, range: 1, smoke: 1, turretRange: 1, label: 'Ясно' },
  rain: { speed: 1, grip: 0.28, turn: 0.85, range: 1, smoke: 1, turretRange: 1, label: 'Дождь' },
  fog: { speed: 1, grip: 0, turn: 1, range: 0.82, smoke: 1.5, turretRange: 0.8, label: 'Туман' },
  night: { speed: 1, grip: 0, turn: 1, range: 1, smoke: 1.5, turretRange: 0.85, label: 'Ночь' },
  snow: { speed: 0.9, grip: 0.12, turn: 0.9, range: 1, smoke: 1, turretRange: 1, label: 'Снег' },
};
export type ZoneKind = 'water' | 'mud' | 'ice';
export const ZONE_FX: Record<ZoneKind, { speed: number; turn: number; grip: number; label: string }> = {
  water: { speed: 0.55, turn: 0.8, grip: 0, label: 'Вода' },
  mud: { speed: 0.7, turn: 0.9, grip: 0, label: 'Грязь' },
  ice: { speed: 1, turn: 0.7, grip: 0.35, label: 'Лёд' },
};

export type Mode = 'ffa' | 'teams';
export type UpgradesMode = 'full' | 'cap2' | 'off';
export type Team = 'red' | 'blue';
export type PowerUpKind = 'repair' | 'boost' | 'mine' | 'smoke' | 'ap' | 'he' | 'rage';
export type GameStatus = 'countdown' | 'playing' | 'finished';
export type AmmoKind = 'std' | 'ap' | 'he';
export type ShellKind = AmmoKind | 'sniper' | 'turret';
export type HitZone = 'front' | 'side' | 'rear';

export const POWERUP_INFO: Record<PowerUpKind, { label: string; color: string; weight: number }> = {
  repair: { label: 'Аптечка +35 %', color: '#4ade80', weight: 0.26 },
  boost: { label: 'Ускорение ×1,45', color: '#facc15', weight: 0.18 },
  mine: { label: 'Мины ×2', color: '#fb7185', weight: 0.12 },
  smoke: { label: 'Дымовая завеса ×2', color: '#cbd5e1', weight: 0.12 },
  ap: { label: 'Бронебойные ×5', color: '#a5f3fc', weight: 0.11 },
  he: { label: 'Фугасные ×5', color: '#fb923c', weight: 0.11 },
  rage: { label: 'Ярость', color: '#ef4444', weight: 0.10 },
};

export interface TanksSettings {
  mode: Mode;
  durationS: number;
  /** учитывать улучшения гаража: полностью / до 2 уровня / только навык */
  upgrades: UpgradesMode;
  powerups: boolean;
  mapId: number;
  /** погода: 'auto' — как на карте, иначе принудительно */
  weather: WeatherSetting;
}

export const DEFAULT_SETTINGS: TanksSettings = { mode: 'ffa', durationS: 180, upgrades: 'full', powerups: true, mapId: 0, weather: 'auto' };

const clampNum = (v: unknown, fallback: number, min: number, max: number) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? parseFloat(v) : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

export function mergeSettings(input: unknown): TanksSettings {
  const s = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  return {
    mode: s.mode === 'teams' ? 'teams' : 'ffa',
    durationS: clampNum(s.durationS, DEFAULT_SETTINGS.durationS, 30, 900),
    upgrades: s.upgrades === 'cap2' || s.upgrades === 'off' ? s.upgrades : 'full',
    powerups: typeof s.powerups === 'boolean' ? s.powerups : DEFAULT_SETTINGS.powerups,
    mapId: Number.isInteger(s.mapId) ? ((s.mapId as number) % MAPS.length + MAPS.length) % MAPS.length : DEFAULT_SETTINGS.mapId,
    weather: isWeatherSetting(s.weather) ? s.weather : 'auto',
  };
}

function isWeatherSetting(v: unknown): v is WeatherSetting {
  return v === 'auto' || (typeof v === 'string' && v in WEATHER);
}

/** Погода матча: настройка комнаты или погода карты */
export function resolveWeather(settings: TanksSettings, map: TankMap): Weather {
  return settings.weather === 'auto' ? map.weather : settings.weather;
}

// ─── Карты ───────────────────────────────────────────────────────────────────────

export type ObstacleKind = 'wall' | 'rock' | 'building' | 'stall' | 'house' | 'tower' | 'fence' | 'hay' | 'ice' | 'boulder' | 'crate' | 'sandbag' | 'steel';

/** Прочность и «рикошетность» материала: hp < 0 — неразрушимо; ricochet — максимальный скользящий угол (рад), 0 — снаряд гаснет */
export const OBSTACLE_MATERIAL: Record<ObstacleKind, { hp: number; ricochet: number; label: string }> = {
  wall: { hp: 70, ricochet: 0, label: 'кирпичная стена' },
  fence: { hp: 35, ricochet: 0, label: 'забор' },
  stall: { hp: 40, ricochet: 0, label: 'лавка' },
  hay: { hp: 25, ricochet: 0, label: 'стог сена' },
  crate: { hp: 45, ricochet: 0, label: 'ящики' },
  sandbag: { hp: 60, ricochet: 0, label: 'мешки с песком' },
  steel: { hp: -1, ricochet: (35 * Math.PI) / 180, label: 'сталь' },
  rock: { hp: -1, ricochet: (22 * Math.PI) / 180, label: 'скала' },
  boulder: { hp: -1, ricochet: (22 * Math.PI) / 180, label: 'глыба' },
  tower: { hp: -1, ricochet: (25 * Math.PI) / 180, label: 'башня' },
  building: { hp: -1, ricochet: (25 * Math.PI) / 180, label: 'здание' },
  house: { hp: -1, ricochet: (25 * Math.PI) / 180, label: 'дом' },
  ice: { hp: -1, ricochet: (45 * Math.PI) / 180, label: 'лёд' },
};

export interface ObstacleDef { x: number; y: number; w: number; h: number; kind: ObstacleKind }
/** Препятствие в матче: столкновения всегда по прямоугольнику x/y/w/h; hp −1 — неразрушимо */
export interface Obstacle extends ObstacleDef { hp: number; maxHp: number }

export interface Zone { x: number; y: number; w: number; h: number; kind: ZoneKind }

/** Оформление карты: пол, стены, освещение и «погода» — палитры в shared/src/tanks/mapArt.ts */
export type MapTheme = 'stone' | 'canyon' | 'plaza' | 'aul' | 'snow' | 'steel' | 'field' | 'marsh';

export interface TankMap {
  id: number;
  name: string;
  theme: MapTheme;
  /** короткая строка-настроение для лобби и экрана перед боем */
  tagline: string;
  /** погода по умолчанию (настройка комнаты может её переопределить) */
  weather: Weather;
  /** Симметричные препятствия (по горизонтали и вертикали) — никому не выгоднее */
  obstacles: ObstacleDef[];
  /** участки земли с особым сцеплением: вода, грязь, лёд */
  zones: Zone[];
  /** нейтральные турели: точки, где они стоят */
  turrets: Array<{ x: number; y: number }>;
}

/** четыре зеркальные копии (по горизонтали и вертикали) — карта всегда симметрична; копии совпавшие с собой не дублируются */
function sym<T extends { x: number; y: number; w: number; h: number; kind: ObstacleKind | ZoneKind }>(o: T): T[] {
  const out: T[] = [];
  const seen = new Set<string>();
  for (const [fx, fy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    const c = { ...o, x: fx ? ARENA_W - o.x - o.w : o.x, y: fy ? ARENA_H - o.y - o.h : o.y };
    const k = `${c.x},${c.y},${c.w},${c.h}`;
    if (!seen.has(k)) { seen.add(k); out.push(c); }
  }
  return out;
}
const S = sym;

export const MAPS: TankMap[] = [
  {
    id: 0, name: 'Крепость', theme: 'stone', weather: 'clear', tagline: 'Старые стены помнят каждую осаду — но кирпич не вечен',
    // кирпичные стены по углам и вал посередине ломаются; башни — навсегда; турели фланкируют вал
    obstacles: [
      ...S({ x: 375, y: 290, w: 200, h: 125, kind: 'wall' }),
      ...S({ x: 900, y: 200, w: 200, h: 160, kind: 'tower' }),
      S({ x: 750, y: 515, w: 500, h: 95, kind: 'wall' })[0],
      ...S({ x: 560, y: 500, w: 80, h: 80, kind: 'crate' }),
    ],
    zones: [], turrets: [{ x: 690, y: 562 }, { x: 1310, y: 562 }],
  },
  {
    id: 1, name: 'Ущелье', theme: 'canyon', weather: 'clear', tagline: 'Скалы гудят от каждого выстрела — а от них ещё и рикошетит',
    // узкие коридоры: скалы не разрушить, зато снаряды отскакивают от них под скользящим углом; заборы перекрывают боковые проходы
    obstacles: [
      ...S({ x: 200, y: 230, w: 200, h: 230, kind: 'rock' }),
      ...S({ x: 600, y: 0, w: 120, h: 380, kind: 'rock' }),
      ...S({ x: 945, y: 512, w: 110, h: 101, kind: 'boulder' }),
      ...S({ x: 270, y: 540, w: 320, h: 45, kind: 'fence' }),
      ...S({ x: 760, y: 120, w: 70, h: 70, kind: 'crate' }),
    ],
    zones: [], turrets: [{ x: 830, y: 430 }, { x: 1170, y: 430 }, { x: 830, y: 695 }, { x: 1170, y: 695 }],
  },
  {
    id: 2, name: 'Площадь', theme: 'plaza', weather: 'rain', tagline: 'Крыши дрожат, торговцы спрятались, камень блестит от дождя',
    obstacles: [
      ...S({ x: 475, y: 400, w: 275, h: 325, kind: 'building' }),
      ...S({ x: 875, y: 180, w: 250, h: 55, kind: 'stall' }),
      ...S({ x: 880, y: 480, w: 60, h: 60, kind: 'crate' }),
      ...S({ x: 300, y: 250, w: 110, h: 60, kind: 'sandbag' }),
    ],
    zones: [], turrets: [{ x: 380, y: 562 }, { x: 1620, y: 562 }, { x: 1000, y: 330 }, { x: 1000, y: 795 }],
  },
  {
    // аул: дома по углам, глинобитная башня в центре, разрушаемые заборы и стога сена
    id: 3, name: 'Аул', theme: 'aul', weather: 'clear', tagline: 'Дым над крышами и сторожевая башня в центре',
    obstacles: [
      ...S({ x: 310, y: 175, w: 240, h: 175, kind: 'house' }),
      ...S({ x: 930, y: 492, w: 140, h: 141, kind: 'tower' }),
      ...S({ x: 775, y: 212, w: 450, h: 45, kind: 'fence' }),
      ...S({ x: 550, y: 520, w: 85, h: 85, kind: 'hay' }),
      ...S({ x: 650, y: 330, w: 85, h: 85, kind: 'hay' }),
      ...S({ x: 760, y: 120, w: 70, h: 70, kind: 'crate' }),
    ],
    zones: [], turrets: [{ x: 800, y: 562 }, { x: 1200, y: 562 }],
  },
  {
    // перевал: лёд гасит далеко не каждый снаряд — скользящие отскакивают; снег под гусеницами замедляет ход
    id: 4, name: 'Перевал', theme: 'snow', weather: 'snow', tagline: 'Метель стихает только перед выстрелом',
    obstacles: [
      ...S({ x: 410, y: 250, w: 175, h: 140, kind: 'ice' }),
      ...S({ x: 875, y: 413, w: 250, h: 299, kind: 'boulder' }),
      ...S({ x: 957, y: 200, w: 86, h: 100, kind: 'ice' }),
      ...S({ x: 410, y: 513, w: 137, h: 99, kind: 'ice' }),
      ...S({ x: 600, y: 800, w: 75, h: 75, kind: 'crate' }),
    ],
    zones: [], turrets: [{ x: 760, y: 300 }, { x: 1240, y: 300 }, { x: 760, y: 825 }, { x: 1240, y: 825 }],
  },
  {
    // завод: стальные цеха сузили коридоры до предела — тяжёлым машинам и турелям раздолье, ящики в проходах придётся ломать
    id: 5, name: 'Завод', theme: 'steel', weather: 'night', tagline: 'Ночь, горны светятся, и в каждом коридоре ждёт ствол',
    obstacles: [
      ...S({ x: 850, y: 482, w: 300, h: 161, kind: 'steel' }),
      ...S({ x: 500, y: 332, w: 220, h: 150, kind: 'steel' }),
      ...S({ x: 760, y: 0, w: 40, h: 220, kind: 'steel' }),
      ...S({ x: 755, y: 532, w: 60, h: 61, kind: 'crate' }),
      ...S({ x: 200, y: 540, w: 160, h: 45, kind: 'sandbag' }),
      ...S({ x: 300, y: 820, w: 70, h: 70, kind: 'crate' }),
    ],
    zones: [], turrets: [{ x: 420, y: 562 }, { x: 1580, y: 562 }, { x: 1000, y: 400 }, { x: 1000, y: 725 }],
  },
  {
    // степь: открытое поле, дальние дуэли; единственное укрытие — низкие стены и стоги, и их можно разнести
    id: 6, name: 'Степь', theme: 'field', weather: 'clear', tagline: 'Ветер гонит траву — спрятаться почти негде',
    obstacles: [
      ...S({ x: 600, y: 330, w: 110, h: 90, kind: 'hay' }),
      ...S({ x: 860, y: 420, w: 280, h: 50, kind: 'wall' }),
      ...S({ x: 430, y: 540, w: 180, h: 45, kind: 'wall' }),
      ...S({ x: 170, y: 500, w: 100, h: 125, kind: 'rock' }),
    ],
    zones: [], turrets: [{ x: 1000, y: 562 }, { x: 500, y: 230 }, { x: 1500, y: 230 }, { x: 500, y: 895 }, { x: 1500, y: 895 }],
  },
  {
    // затон: озеро посередине с каменной дамбой, грязь на подходах, туман; пушки на берегах простреливают переправу
    id: 7, name: 'Затон', theme: 'marsh', weather: 'fog', tagline: 'Туман над водой, и никто не знает, кто уже на дамбе',
    obstacles: [
      ...S({ x: 950, y: 420, w: 100, h: 70, kind: 'boulder' }),
      ...S({ x: 760, y: 200, w: 70, h: 70, kind: 'crate' }),
    ],
    zones: [
      { x: 600, y: 390, w: 800, h: 117, kind: 'water' },
      { x: 600, y: 618, w: 800, h: 117, kind: 'water' },
      ...S({ x: 300, y: 330, w: 260, h: 120, kind: 'mud' }),
      ...S({ x: 700, y: 120, w: 150, h: 90, kind: 'mud' }),
    ],
    turrets: [{ x: 600, y: 300 }, { x: 1400, y: 300 }, { x: 600, y: 825 }, { x: 1400, y: 825 }],
  },
];

export const MAP_COUNT = MAPS.length;

/** Точки возрождения: 8 по периметру (для «каждого за себя») */
export const SPAWN_POINTS: Array<{ x: number; y: number }> = [
  { x: 150, y: 150 }, { x: 1000, y: 100 }, { x: 1850, y: 150 }, { x: 1900, y: 562 },
  { x: 1850, y: 975 }, { x: 1000, y: 1025 }, { x: 150, y: 975 }, { x: 100, y: 562 },
];
/** Для команд: красные слева, синие справа */
export const TEAM_SPAWNS: Record<Team, Array<{ x: number; y: number }>> = {
  red: [{ x: 130, y: 200 }, { x: 130, y: 440 }, { x: 130, y: 685 }, { x: 130, y: 925 }],
  blue: [{ x: 1870, y: 200 }, { x: 1870, y: 440 }, { x: 1870, y: 685 }, { x: 1870, y: 925 }],
};

// ─── Состояние ───────────────────────────────────────────────────────────────────

export interface TankInput {
  move: { x: number; y: number };
  aim: number | null;
  fire: boolean;
  /** активная способность класса (срабатывает на нажатие) */
  ability?: boolean;
  /** поставить мину или бросить дым (срабатывает на нажатие) */
  drop?: 'mine' | 'smoke' | null;
  /** выбранный тип снаряда: обычный / бронебойный / фугасный */
  ammo?: AmmoKind;
}

export interface Tank {
  id: number;
  userId: number;
  nickname: string;
  team: Team;
  tankId: string;
  /** класс машины — от него зависит активная способность */
  cls: TankClass;
  stats: TankStats;
  x: number;
  y: number;
  /** угол корпуса, рад */
  angle: number;
  /** угол башни, рад */
  turret: number;
  /** скорость (для инерции на мокром полу и льду), ед/с */
  vx: number;
  vy: number;
  hp: number;
  alive: boolean;
  /** серверное время (с), когда можно возродиться */
  respawnAt: number;
  /** до этого времени — неуязвим (защита при возрождении); выстрел снимает защиту */
  shieldUntil: number;
  /** до этого времени — ускорение от бонуса */
  boostUntil: number;
  /** до этого времени — щит способности («Нарт», «Гром»): урон ×0,4 */
  guardUntil: number;
  /** до этого времени — «Ярость»: урон ×1,35, перезарядка ×0,7 */
  rageUntil: number;
  /** до этого времени — рывок (лёгкие): скорость ×3 по dashAngle */
  dashUntil: number;
  dashAngle: number;
  /** до этого времени — адреналин (средние): перезарядка ×0,5 */
  fastReloadUntil: number;
  /** до этого времени следующий выстрел — снайперский (истребители) */
  sniperUntil: number;
  /** когда способность снова готова, с */
  abilityReadyAt: number;
  /** когда снова можно поставить мину/дым, с */
  deployReadyAt: number;
  /** спецснаряды в запасе и выбранный тип */
  ammo: Record<'ap' | 'he', number>;
  ammoSel: AmmoKind;
  mines: number;
  smokes: number;
  /** осталось перезарядки, с */
  reloadLeft: number;
  input: TankInput;
  lastInputAt: number | null;
  /** предыдущее состояние кнопок — способность и мина/дым срабатывают один раз на нажатие */
  edge: { ability: boolean; drop: string | null };
  score: { kills: number; deaths: number; damage: number; shots: number; hits: number; captures: number; turrets: number };
  /** мигание при попадании (с), только для отрисовки */
  flash: number;
}

export interface Shell {
  id: number;
  /** id танка-владельца (для турели — захвативший её танк) */
  ownerId: number;
  team: Team;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  damage: number;
  kind: ShellKind;
  /** сколько раз отскочил */
  bounces: number;
  /** пройдено, ед — для снайперского урона по дистанции */
  traveled: number;
  /** турель выпустила (для отрисовки) */
  turretId: number | null;
}

export interface PowerUp { id: number; kind: PowerUpKind; x: number; y: number; bornAt: number }

export interface Mine { id: number; ownerId: number; team: Team; x: number; y: number; placedAt: number }

export interface Smoke { id: number; ownerId: number; x: number; y: number; r: number; bornAt: number; until: number }

export interface Turret {
  id: number;
  x: number;
  y: number;
  hp: number;
  alive: boolean;
  /** серверное время возрождения, с */
  respawnAt: number;
  /** кто владеет: id танка (в командах — любой танк команды), null — нейтральная */
  ownerId: number | null;
  team: Team | null;
  /** угол ствола, рад */
  angle: number;
  reloadLeft: number;
  /** ключ захватывающей стороны ('team:red' | 'p:3') и прогресс 0..TURRET_CAPTURE_S */
  capturer: string | null;
  capture: number;
}

export interface KillFeedEntry { id: number; killerId: number; killerName: string; victimId: number; victimName: string; at: number }

export interface TankPlayerSeed {
  userId: number;
  nickname: string;
  loadout?: Loadout | null;
}

export interface TanksState {
  game: 'tanks';
  status: GameStatus;
  settings: TanksSettings;
  arena: { w: number; h: number };
  map: { id: number; name: string; theme: MapTheme; tagline: string };
  obstacles: Obstacle[];
  /** растёт при каждом разрушенном укрытии — клиенты перерисовывают статичный слой карты */
  obstaclesVersion: number;
  zones: Zone[];
  players: Tank[];
  shells: Shell[];
  powerups: PowerUp[];
  mines: Mine[];
  smokes: Smoke[];
  turrets: Turret[];
  weather: Weather;
  killFeed: KillFeedEntry[];
  /** сыграно секунд с начала боя (без обратного отсчёта) */
  elapsed: number;
  /** осталось секунд */
  timeLeft: number;
  /** серверное время последнего шага, мс */
  lastTickAt: number | null;
  countdownLeft: number;
  nextPowerupAt: number;
  nextShellId: number;
  nextPowerupId: number;
  nextMineId: number;
  nextSmokeId: number;
  nextFeedId: number;
  seed: number;
  rngState: number;
  result: null | { kind: 'ffa' | 'teams'; winnerTeam: Team | null; reason: 'time' };
}

export type TanksEvent =
  | { type: 'countdown'; n: number }
  | { type: 'start' }
  | { type: 'fire'; ownerId: number; x: number; y: number; angle: number; tankId: string; kind: ShellKind }
  | { type: 'hit'; ownerId: number; targetId: number; x: number; y: number; damage: number; zone: HitZone; ricochet: boolean; kind: ShellKind; splash?: boolean }
  | { type: 'kill'; killerId: number; killerName: string; victimId: number; victimName: string; x: number; y: number; victimTankId: string; byTurret?: boolean }
  | { type: 'shellLost'; x: number; y: number; kind: ShellKind }
  | { type: 'ricochet'; x: number; y: number; ownerId: number }
  | { type: 'obstacle:hit'; x: number; y: number; kind: ObstacleKind; damage: number }
  | { type: 'obstacle:destroy'; x: number; y: number; w: number; h: number; kind: ObstacleKind }
  | { type: 'respawn'; userId: number; x: number; y: number }
  | { type: 'powerup:spawn'; id: number; kind: PowerUpKind; x: number; y: number }
  | { type: 'powerup:pick'; userId: number; kind: PowerUpKind; x: number; y: number }
  | { type: 'ability'; userId: number; kind: AbilityKind; x: number; y: number }
  | { type: 'mine:place'; id: number; x: number; y: number; ownerId: number }
  | { type: 'mine:explode'; x: number; y: number; ownerId: number }
  | { type: 'smoke'; id: number; x: number; y: number; r: number; ownerId: number; until: number }
  | { type: 'turret:hit'; turretId: number; x: number; y: number; ownerId: number; damage: number }
  | { type: 'turret:destroy'; turretId: number; x: number; y: number; ownerId: number; team: Team | null }
  | { type: 'turret:respawn'; turretId: number; x: number; y: number }
  | { type: 'turret:capture'; turretId: number; x: number; y: number; ownerId: number; team: Team | null }
  | { type: 'turret:fire'; turretId: number; x: number; y: number; angle: number }
  | { type: 'finish' };

// ─── Случайность с seed (mulberry32) ─────────────────────────────────────────────

function rngNext(s: number): number {
  let t = (s + 0x6D2B79F5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// ─── Вход ────────────────────────────────────────────────────────────────────────

const AMMO_KINDS: AmmoKind[] = ['std', 'ap', 'he'];

/**
 * Очистка входа от телефона: вектор движения обрезается до единичной окружности
 * (нельзя двигаться быстрее), угол прицела — конечное число, «стрелять» — булево.
 * Мусор → нулевой вход.
 */
export function sanitizeInput(raw: unknown): TankInput {
  const d = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const mx = typeof d.move === 'object' && d.move ? +((d.move as any).x) : NaN;
  const my = typeof d.move === 'object' && d.move ? +((d.move as any).y) : NaN;
  let x = Number.isFinite(mx) ? mx : 0;
  let y = Number.isFinite(my) ? my : 0;
  const len = Math.hypot(x, y);
  if (len > 1) { x /= len; y /= len; }
  const aim = typeof d.aim === 'number' && Number.isFinite(d.aim) ? d.aim : null;
  const drop = d.drop === 'mine' || d.drop === 'smoke' ? d.drop : null;
  const ammo = (AMMO_KINDS as unknown[]).includes(d.ammo) ? (d.ammo as AmmoKind) : 'std';
  return { move: { x, y }, aim, fire: d.fire === true, ability: d.ability === true, drop, ammo };
}

export function setInput(state: TanksState, userId: number, raw: unknown, at: number): boolean {
  const p = state.players.find(t => t.userId === userId);
  if (!p) return false;
  p.input = sanitizeInput(raw);
  p.lastInputAt = at;
  return true;
}

// ─── Создание матча ──────────────────────────────────────────────────────────────

/** Улучшения с учётом режима комнаты */
export function applyUpgradesMode(u: Upgrades, mode: UpgradesMode): Upgrades {
  if (mode === 'off') return { engine: 0, armor: 0, gun: 0, reload: 0 };
  if (mode === 'cap2') return { engine: Math.min(2, u.engine), armor: Math.min(2, u.armor), gun: Math.min(2, u.gun), reload: Math.min(2, u.reload) };
  return u;
}

export function assignTeams(count: number, mode: Mode): Team[] {
  if (mode !== 'teams') return Array.from({ length: count }, () => 'red');
  const out: Team[] = [];
  for (let i = 0; i < count; i++) out.push(i % 2 === 0 ? 'red' : 'blue');
  return out;
}

export function createTanksState(players: TankPlayerSeed[], settingsRaw: unknown, seed = 1, loadouts?: Record<number, Loadout | null>, catalog?: TankDef[]): TanksState {
  const settings = mergeSettings(settingsRaw);
  const map = MAPS[settings.mapId];
  const teams = assignTeams(players.length, settings.mode);
  const state: TanksState = {
    game: 'tanks', status: 'countdown', settings, arena: { w: ARENA_W, h: ARENA_H }, map: { id: map.id, name: map.name, theme: map.theme, tagline: map.tagline },
    obstacles: map.obstacles.map(o => { const hp = OBSTACLE_MATERIAL[o.kind].hp; return { ...o, hp, maxHp: hp }; }),
    obstaclesVersion: 0, zones: map.zones.map(z => ({ ...z })), players: [], shells: [], powerups: [], mines: [], smokes: [],
    turrets: map.turrets.map((p, i) => ({ id: i, x: p.x, y: p.y, hp: TURRET_HP, alive: true, respawnAt: 0, ownerId: null, team: null, angle: i * 1.3, reloadLeft: 0, capturer: null, capture: 0 })),
    weather: resolveWeather(settings, map), killFeed: [],
    elapsed: 0, timeLeft: settings.durationS, lastTickAt: null, countdownLeft: COUNTDOWN_S,
    nextPowerupAt: POWERUP_INTERVAL_S, nextShellId: 1, nextPowerupId: 1, nextMineId: 1, nextSmokeId: 1, nextFeedId: 1,
    seed, rngState: seed >>> 0, result: null,
  };
  players.forEach((p, i) => {
    const lo = normalizeLoadout(loadouts?.[p.userId] ?? p.loadout, catalog);
    const def = (catalog || TANK_CATALOG).find(t => t.id === lo.tankId) || tankById('aslan')!;
    const stats = effectiveStats(def, applyUpgradesMode(lo.upgrades, settings.upgrades));
    const team = teams[i];
    const pt = pickSpawn(state, team, i);
    state.players.push({
      id: i, userId: p.userId, nickname: p.nickname, team, tankId: def.id, cls: def.class, stats,
      x: pt.x, y: pt.y, angle: team === 'blue' ? Math.PI : 0, turret: team === 'blue' ? Math.PI : 0, vx: 0, vy: 0,
      hp: stats.hp, alive: true, respawnAt: 0, shieldUntil: SPAWN_PROTECT_S, boostUntil: 0, guardUntil: 0, rageUntil: 0,
      dashUntil: 0, dashAngle: 0, fastReloadUntil: 0, sniperUntil: 0, abilityReadyAt: 0, deployReadyAt: 0,
      ammo: { ap: 0, he: 0 }, ammoSel: 'std', mines: 0, smokes: 0, reloadLeft: 0,
      input: { move: { x: 0, y: 0 }, aim: null, fire: false, ability: false, drop: null, ammo: 'std' }, lastInputAt: null, edge: { ability: false, drop: null },
      score: { kills: 0, deaths: 0, damage: 0, shots: 0, hits: 0, captures: 0, turrets: 0 }, flash: 0,
    });
  });
  return state;
}

/** Точка возрождения: в командах — своя сторона, в «каждом за себя» — самая дальняя от живых врагов */
function pickSpawn(state: TanksState, team: Team, slot: number): { x: number; y: number } {
  if (state.settings.mode === 'teams') {
    const pts = TEAM_SPAWNS[team];
    return pts[slot % pts.length];
  }
  let best = SPAWN_POINTS[0], bestD = -1;
  for (const s of SPAWN_POINTS) {
    let minD = Infinity;
    for (const p of state.players) {
      if (!p.alive) continue;
      minD = Math.min(minD, Math.hypot(p.x - s.x, p.y - s.y));
    }
    if (!Number.isFinite(minD)) minD = 1e9;
    // при равенстве предпочитаем точку по номеру слота — стартовые позиции разные
    const jitter = Math.hypot(s.x - SPAWN_POINTS[slot % SPAWN_POINTS.length].x, s.y - SPAWN_POINTS[slot % SPAWN_POINTS.length].y) * 1e-6;
    if (minD - jitter > bestD) { bestD = minD - jitter; best = s; }
  }
  return best;
}

// ─── Геометрия ───────────────────────────────────────────────────────────────────

function distPointAabb(px: number, py: number, o: { x: number; y: number; w: number; h: number }): number {
  const cx = Math.max(o.x, Math.min(px, o.x + o.w));
  const cy = Math.max(o.y, Math.min(py, o.y + o.h));
  return Math.hypot(px - cx, py - cy);
}

function pointInAabb(px: number, py: number, o: { x: number; y: number; w: number; h: number }, pad = 0): boolean {
  return px >= o.x - pad && px <= o.x + o.w + pad && py >= o.y - pad && py <= o.y + o.h + pad;
}

/** Отрезок пересекает прямоугольник, расширенный на r (slab-тест) */
export function segmentHitsAabb(x1: number, y1: number, x2: number, y2: number, o: { x: number; y: number; w: number; h: number }, r = 0): boolean {
  const dx = x2 - x1, dy = y2 - y1;
  let t0 = 0, t1 = 1;
  const slab = (p: number, d: number, lo: number, hi: number): boolean => {
    if (Math.abs(d) < 1e-9) return p >= lo && p <= hi;
    let a = (lo - p) / d, b = (hi - p) / d;
    if (a > b) { const t = a; a = b; b = t; }
    t0 = Math.max(t0, a); t1 = Math.min(t1, b);
    return t0 <= t1;
  };
  return slab(x1, dx, o.x - r, o.x + o.w + r) && slab(y1, dy, o.y - r, o.y + o.h + r);
}

/** Первое пересечение отрезка с окружностью: параметр 0..1 или -1 */
function segCircle(px: number, py: number, x: number, y: number, cx: number, cy: number, r: number): number {
  const dx = x - px, dy = y - py;
  const fx = px - cx, fy = py - cy;
  const a = dx * dx + dy * dy;
  if (a < 1e-12) return Math.hypot(fx, fy) <= r ? 0 : -1;
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - r * r;
  if (c <= 0) return 0;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return -1;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  return t >= 0 && t <= 1 ? t : -1;
}

/** Вытолкнуть круг из прямоугольника (и из стен арены) */
function resolveCollisions(state: TanksState, t: Tank): void {
  const r = t.stats.radius;
  t.x = Math.min(ARENA_W - r, Math.max(r, t.x));
  t.y = Math.min(ARENA_H - r, Math.max(r, t.y));
  for (const o of state.obstacles) {
    const cx = Math.max(o.x, Math.min(t.x, o.x + o.w));
    const cy = Math.max(o.y, Math.min(t.y, o.y + o.h));
    const dx = t.x - cx, dy = t.y - cy;
    const d = Math.hypot(dx, dy);
    if (d >= r) continue;
    if (d > 1e-6) { const push = (r - d) / d; t.x += dx * push; t.y += dy * push; }
    else {
      // центр внутри прямоугольника: выталкиваем к ближайшей стороне
      const l = t.x - o.x, rr = o.x + o.w - t.x, tp = t.y - o.y, bt = o.y + o.h - t.y;
      const m = Math.min(l, rr, tp, bt);
      if (m === l) t.x = o.x - r; else if (m === rr) t.x = o.x + o.w + r; else if (m === tp) t.y = o.y - r; else t.y = o.y + o.h + r;
    }
  }
  // живые турели — как круглые тумбы
  for (const tr of state.turrets) {
    if (!tr.alive) continue;
    const dx = t.x - tr.x, dy = t.y - tr.y, d = Math.hypot(dx, dy), min = r + TURRET_RADIUS;
    if (d < min && d > 1e-6) { t.x += (dx / d) * (min - d); t.y += (dy / d) * (min - d); }
  }
  t.x = Math.min(ARENA_W - r, Math.max(r, t.x));
  t.y = Math.min(ARENA_H - r, Math.max(r, t.y));
}

/** Круг внутри препятствия? (для спавна бонусов) */
function insideObstacle(state: TanksState, x: number, y: number, r: number): boolean {
  return state.obstacles.some(o => distPointAabb(x, y, o) < r);
}

/** Зона земли под танком (первая подошедшая) или null */
export function zoneAt(state: TanksState, x: number, y: number): Zone | null {
  for (const z of state.zones) if (pointInAabb(x, y, z)) return z;
  return null;
}

function turnToward(current: number, target: number, maxStep: number): number {
  let d = target - current;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  if (Math.abs(d) <= maxStep) return target;
  return current + Math.sign(d) * maxStep;
}

function wrapAngle(a: number): number {
  let d = a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
}

/** Сторона танка для «своих/чужих»: в командах — команда, в «каждом за себя» — сам танк */
function sideKey(state: TanksState, p: Tank): string {
  return state.settings.mode === 'teams' ? `team:${p.team}` : `p:${p.id}`;
}
function sameSide(state: TanksState, a: { team: Team; id: number }, b: { team: Team; id: number }): boolean {
  return state.settings.mode === 'teams' ? a.team === b.team : a.id === b.id;
}
export function inSmoke(state: TanksState, x: number, y: number): boolean {
  const t = state.elapsed;
  return state.smokes.some(s => s.until > t && Math.hypot(s.x - x, s.y - y) < s.r);
}

// ─── Шаг симуляции ───────────────────────────────────────────────────────────────

/**
 * Продвинуть матч на dt секунд. Внутри — фиксированные шаги по STEP (детерминизм):
 * при 20 Гц от сервера это ровно один шаг; после задержки — до MAX_DT.
 */
export function advance(state: TanksState, dt: number, now: number): TanksEvent[] {
  const events: TanksEvent[] = [];
  let remaining = Math.min(MAX_DT, Math.max(0, dt));
  state.lastTickAt = now;
  while (remaining > 1e-9) {
    const h = Math.min(STEP, remaining);
    step(state, h, events);
    remaining -= h;
    if (state.status === 'finished') break;
  }
  return events;
}

function step(state: TanksState, h: number, events: TanksEvent[]): void {
  if (state.status === 'countdown') {
    const before = Math.ceil(state.countdownLeft);
    state.countdownLeft = Math.max(0, state.countdownLeft - h);
    const after = Math.ceil(state.countdownLeft);
    if (after !== before && after > 0) events.push({ type: 'countdown', n: after });
    if (state.countdownLeft <= 0) { state.status = 'playing'; events.push({ type: 'start' }); }
    return;
  }
  if (state.status !== 'playing') return;
  const t = state.elapsed;
  state.elapsed += h;
  state.timeLeft = Math.max(0, state.settings.durationS - state.elapsed);

  // ── Танки: движение, поворот, способности, мины/дым, стрельба, возрождение
  for (const p of state.players) {
    p.flash = Math.max(0, p.flash - h);
    p.reloadLeft = Math.max(0, p.reloadLeft - h);
    if (!p.alive) {
      if (t >= p.respawnAt) respawn(state, p, events);
      continue;
    }
    // потерянная связь с телефоном: вход гаснет, танк останавливается
    if (p.lastInputAt != null && t - p.lastInputAt > INPUT_STALE_S && (p.input.move.x || p.input.move.y || p.input.fire)) {
      p.input = sanitizeInput(null);
    }
    // выбранный тип снаряда хранится, пока есть запас
    if (p.input.ammo && p.input.ammo !== p.ammoSel) p.ammoSel = p.input.ammo;
    useAbility(state, p, t, events);
    deploy(state, p, t, events);

    const wx = WEATHER[state.weather];
    const zone = zoneAt(state, p.x, p.y);
    const zf = zone ? ZONE_FX[zone.kind] : null;
    const boost = p.boostUntil > t ? BOOST_FACTOR : 1;
    const speed = p.stats.speed * boost * wx.speed * (zf ? zf.speed : 1);
    const turn = p.stats.turnRate * wx.turn * (zf ? zf.turn : 1);
    const grip = Math.max(wx.grip, zf ? zf.grip : 0);

    let tvx = 0, tvy = 0;
    const dashing = p.dashUntil > t;
    if (dashing) {
      tvx = Math.cos(p.dashAngle) * speed * ABILITY_PARAMS.dash.value;
      tvy = Math.sin(p.dashAngle) * speed * ABILITY_PARAMS.dash.value;
      p.angle = p.dashAngle;
    } else {
      const { x: mx, y: my } = p.input.move;
      const mag = Math.min(1, Math.hypot(mx, my));
      if (mag > 0.01) {
        tvx = (mx / (mag || 1)) * mag * speed;
        tvy = (my / (mag || 1)) * mag * speed;
        p.angle = turnToward(p.angle, Math.atan2(my, mx), turn * h);
      }
    }
    if (grip > 0) {
      // инерция: скорость догоняет цель не мгновенно (мокрый камень, лёд, снег)
      const k = 1 - Math.exp(-h / grip);
      p.vx += (tvx - p.vx) * k; p.vy += (tvy - p.vy) * k;
      if (Math.hypot(p.vx, p.vy) < 0.5 && Math.abs(tvx) + Math.abs(tvy) < 0.5) { p.vx = 0; p.vy = 0; }
    } else { p.vx = tvx; p.vy = tvy; }
    const px = p.x, py = p.y;
    p.x += p.vx * h; p.y += p.vy * h;
    resolveCollisions(state, p);
    if (Math.abs(p.x - px - p.vx * h) > 1e-6 || Math.abs(p.y - py - p.vy * h) > 1e-6) { p.vx = 0; p.vy = 0; }
    if (p.input.aim != null) p.turret = turnToward(p.turret, p.input.aim, p.stats.turretTurn * h);
    if (p.input.fire && p.reloadLeft <= 0) fire(state, p, events);
  }
  // Танк об танк: расталкивание
  for (let i = 0; i < state.players.length; i++) {
    const a = state.players[i]; if (!a.alive) continue;
    for (let j = i + 1; j < state.players.length; j++) {
      const b = state.players[j]; if (!b.alive) continue;
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), min = a.stats.radius + b.stats.radius;
      if (d < min && d > 1e-6) { const push = (min - d) / 2; a.x -= dx / d * push; a.y -= dy / d * push; b.x += dx / d * push; b.y += dy / d * push; }
    }
  }

  stepTurrets(state, h, events);
  stepShells(state, h, events);
  stepMines(state, h, events);

  // ── Дым: рассеивается
  for (let i = state.smokes.length - 1; i >= 0; i--) if (state.smokes[i].until <= state.elapsed) state.smokes.splice(i, 1);

  // ── Бонусы
  if (state.settings.powerups) {
    if (t >= state.nextPowerupAt && state.powerups.length < MAX_POWERUPS) spawnPowerup(state, events);
    for (let i = state.powerups.length - 1; i >= 0; i--) {
      const pu = state.powerups[i];
      for (const p of state.players) {
        if (!p.alive) continue;
        if (Math.hypot(p.x - pu.x, p.y - pu.y) > p.stats.radius + POWERUP_RADIUS) continue;
        applyPowerup(state, p, pu.kind);
        events.push({ type: 'powerup:pick', userId: p.userId, kind: pu.kind, x: pu.x, y: pu.y });
        state.powerups.splice(i, 1);
        break;
      }
    }
  }

  // ── Конец боя
  if (state.timeLeft <= 0) {
    state.status = 'finished';
    const red = teamKills(state, 'red'), blue = teamKills(state, 'blue');
    state.result = { kind: state.settings.mode, winnerTeam: state.settings.mode === 'teams' ? (red === blue ? null : red > blue ? 'red' : 'blue') : null, reason: 'time' };
    events.push({ type: 'finish' });
  }
}

function teamKills(state: TanksState, team: Team): number {
  return state.players.filter(p => p.team === team).reduce((s, p) => s + p.score.kills, 0);
}

// ─── Способности, мины, дым ──────────────────────────────────────────────────────

function useAbility(state: TanksState, p: Tank, t: number, events: TanksEvent[]): void {
  const pressed = p.input.ability === true;
  const edge = pressed && !p.edge.ability;
  p.edge.ability = pressed;
  if (!edge || t < p.abilityReadyAt) return;
  const ab = abilityOfClass(p.cls);
  const prm = ABILITY_PARAMS[ab.kind];
  p.abilityReadyAt = t + ab.cooldown;
  switch (ab.kind) {
    case 'dash':
      p.dashUntil = t + prm.duration;
      p.dashAngle = Math.hypot(p.input.move.x, p.input.move.y) > 0.1 ? Math.atan2(p.input.move.y, p.input.move.x) : p.angle;
      p.shieldUntil = Math.min(p.shieldUntil, 0);
      break;
    case 'adrenaline':
      p.fastReloadUntil = t + prm.duration;
      p.reloadLeft *= prm.value;
      break;
    case 'guard': p.guardUntil = t + prm.duration; break;
    case 'sniper': p.sniperUntil = t + prm.duration; break;
  }
  events.push({ type: 'ability', userId: p.userId, kind: ab.kind, x: p.x, y: p.y });
}

function deploy(state: TanksState, p: Tank, t: number, events: TanksEvent[]): void {
  const want = p.input.drop || null;
  const edge = want && want !== p.edge.drop;
  p.edge.drop = want;
  if (!edge || t < p.deployReadyAt) return;
  if (want === 'mine') {
    if (p.mines <= 0) return;
    const mineCount = state.mines.filter(m => m.ownerId === p.id).length;
    if (mineCount >= MINE_MAX) return;
    // мина ложится за кормой; если там стена — под корпусом
    let x = p.x - Math.cos(p.angle) * p.stats.radius * 1.15, y = p.y - Math.sin(p.angle) * p.stats.radius * 1.15;
    if (insideObstacle(state, x, y, 10) || x < 10 || y < 10 || x > ARENA_W - 10 || y > ARENA_H - 10) { x = p.x; y = p.y; }
    const mine: Mine = { id: state.nextMineId++, ownerId: p.id, team: p.team, x, y, placedAt: t };
    state.mines.push(mine);
    p.mines--;
    p.deployReadyAt = t + DEPLOY_COOLDOWN_S;
    events.push({ type: 'mine:place', id: mine.id, x, y, ownerId: p.userId });
  } else if (want === 'smoke') {
    if (p.smokes <= 0) return;
    const until = t + SMOKE_S * WEATHER[state.weather].smoke;
    const sm: Smoke = { id: state.nextSmokeId++, ownerId: p.id, x: p.x, y: p.y, r: SMOKE_R, bornAt: t, until };
    state.smokes.push(sm);
    p.smokes--;
    p.deployReadyAt = t + DEPLOY_COOLDOWN_S;
    events.push({ type: 'smoke', id: sm.id, x: sm.x, y: sm.y, r: sm.r, ownerId: p.userId, until });
  }
}

export function applyPowerup(state: TanksState, p: Tank, kind: PowerUpKind): void {
  const t = state.elapsed;
  switch (kind) {
    case 'repair': p.hp = Math.min(p.stats.hp, p.hp + p.stats.hp * REPAIR_FRACTION); break;
    case 'boost': p.boostUntil = t + BOOST_S; break;
    case 'mine': p.mines = Math.min(MINE_MAX + 2, p.mines + MINE_GIFT); break;
    case 'smoke': p.smokes = Math.min(SMOKE_MAX + 2, p.smokes + SMOKE_GIFT); break;
    case 'ap': p.ammo.ap += AMMO_GIFT; if (p.ammoSel === 'std') p.ammoSel = 'ap'; break;
    case 'he': p.ammo.he += AMMO_GIFT; if (p.ammoSel === 'std') p.ammoSel = 'he'; break;
    case 'rage': p.rageUntil = t + RAGE_S; break;
  }
}

// ─── Стрельба и снаряды ──────────────────────────────────────────────────────────

function fire(state: TanksState, p: Tank, events: TanksEvent[]): void {
  const t = state.elapsed;
  let kind: ShellKind = 'std';
  if (p.ammoSel === 'ap' && p.ammo.ap > 0) { kind = 'ap'; p.ammo.ap--; }
  else if (p.ammoSel === 'he' && p.ammo.he > 0) { kind = 'he'; p.ammo.he--; }
  if (p.ammoSel !== 'std' && p.ammo[p.ammoSel] <= 0) p.ammoSel = 'std';
  if (kind === 'std' && p.sniperUntil > t) { kind = 'sniper'; p.sniperUntil = 0; }
  const rage = p.rageUntil > t, fast = p.fastReloadUntil > t;
  const tip = p.stats.radius + 14;
  const x = p.x + Math.cos(p.turret) * tip, y = p.y + Math.sin(p.turret) * tip;
  const speed = p.stats.shellSpeed * (kind === 'sniper' ? SNIPER_SPEED : 1);
  const life = p.stats.shellLife * WEATHER[state.weather].range * (kind === 'sniper' ? SNIPER_RANGE_MULT : 1);
  state.shells.push({
    id: state.nextShellId++, ownerId: p.id, team: p.team, x, y, vx: Math.cos(p.turret) * speed, vy: Math.sin(p.turret) * speed, life,
    damage: p.stats.damage * (rage ? RAGE_DAMAGE : 1), kind, bounces: 0, traveled: 0, turretId: null,
  });
  p.reloadLeft = p.stats.reload * (rage ? RAGE_RELOAD : 1) * (fast ? ABILITY_PARAMS.adrenaline.value : 1);
  p.score.shots++;
  // выстрел снимает защиту возрождения — нельзя стрелять из-под щита
  if (p.shieldUntil > t) p.shieldUntil = 0;
  events.push({ type: 'fire', ownerId: p.userId, x, y, angle: p.turret, tankId: p.tankId, kind });
}

/** урон снаряда по укрытиям */
function obstacleDamage(s: Shell): number {
  return s.damage * (s.kind === 'ap' ? AP_OBSTACLE : s.kind === 'he' ? HE_OBSTACLE : s.kind === 'turret' ? 0.5 : 1);
}

function damageObstacle(state: TanksState, o: Obstacle, dmg: number, events: TanksEvent[]): void {
  if (o.hp < 0) return;
  const nd = Math.max(0, o.hp - dmg);
  const dealt = o.hp - nd;
  o.hp = nd;
  events.push({ type: 'obstacle:hit', x: o.x + o.w / 2, y: o.y + o.h / 2, kind: o.kind, damage: Math.round(dealt * 10) / 10 });
  if (nd <= 0) {
    const i = state.obstacles.indexOf(o);
    if (i >= 0) state.obstacles.splice(i, 1);
    state.obstaclesVersion++;
    events.push({ type: 'obstacle:destroy', x: o.x, y: o.y, w: o.w, h: o.h, kind: o.kind });
  }
}

/** Осколочно-фугасный: взрыв в точке — половина урона всем врагам рядом, двойной — укрытиям */
function splash(state: TanksState, s: Shell, x: number, y: number, direct: Tank | null, events: TanksEvent[]): void {
  const attacker = state.players.find(a => a.id === s.ownerId) || null;
  for (const p of state.players) {
    if (!p.alive || p === direct || p.id === s.ownerId) continue;
    if (state.settings.mode === 'teams' && p.team === s.team) continue;
    const d = Math.hypot(p.x - x, p.y - y);
    if (d > p.stats.radius + HE_SPLASH_R) continue;
    const dmg = s.damage * HE_DAMAGE * HE_SPLASH_FRACTION * (1 - p.stats.armor);
    applyDamage(state, p, dmg, attacker, events, { x, y, zone: 'side', ricochet: false, kind: 'he', splash: true });
  }
  for (const o of [...state.obstacles]) {
    if (o.hp < 0) continue;
    if (distPointAabb(x, y, o) > HE_SPLASH_R) continue;
    damageObstacle(state, o, s.damage * HE_OBSTACLE * 0.5, events);
  }
}

function stepShells(state: TanksState, h: number, events: TanksEvent[]): void {
  const borderRicochet = (30 * Math.PI) / 180;
  for (let i = state.shells.length - 1; i >= 0; i--) {
    const s = state.shells[i];
    const px = s.x, py = s.y;
    s.x += s.vx * h; s.y += s.vy * h; s.life -= h;
    s.traveled += Math.hypot(s.x - px, s.y - py);
    let lost = s.life <= 0;
    const v = Math.hypot(s.vx, s.vy) || 1;
    const graze = (vn: number, maxAngle: number) => Math.abs(vn) / v < Math.sin(maxAngle);
    const canBounce = s.kind !== 'turret';
    // ── стены арены: скользящий снаряд отскакивает, прямой — гаснет
    if (!lost) {
      if (s.x < SHELL_RADIUS) { if (canBounce && s.bounces < MAX_RICOCHETS && graze(s.vx, borderRicochet)) bounce(s, 'x', SHELL_RADIUS, state, events); else lost = true; }
      else if (s.x > ARENA_W - SHELL_RADIUS) { if (canBounce && s.bounces < MAX_RICOCHETS && graze(s.vx, borderRicochet)) bounce(s, 'x', ARENA_W - SHELL_RADIUS, state, events); else lost = true; }
      else if (s.y < SHELL_RADIUS) { if (canBounce && s.bounces < MAX_RICOCHETS && graze(s.vy, borderRicochet)) bounce(s, 'y', SHELL_RADIUS, state, events); else lost = true; }
      else if (s.y > ARENA_H - SHELL_RADIUS) { if (canBounce && s.bounces < MAX_RICOCHETS && graze(s.vy, borderRicochet)) bounce(s, 'y', ARENA_H - SHELL_RADIUS, state, events); else lost = true; }
    }
    // ── Всё на пути за шаг (отрезок, а не точка — быстрые снаряды не проскакивают тонкие стены):
    //    ближайшее из препятствий, мин, турелей и танков
    if (!lost) {
      let bestT = 2;
      let bestObstacle: Obstacle | null = null, bestMine = -1, bestTurret: Turret | null = null, bestTank: Tank | null = null;
      for (const o of state.obstacles) {
        if (!segmentHitsAabb(px, py, s.x, s.y, o, SHELL_RADIUS)) continue;
        let lo = 0, hi = 1;
        for (let k = 0; k < 10; k++) {
          const mid = (lo + hi) / 2;
          if (pointInAabb(px + (s.x - px) * mid, py + (s.y - py) * mid, o, SHELL_RADIUS)) hi = mid; else lo = mid;
        }
        if (hi < bestT) { bestT = hi; bestObstacle = o; }
      }
      for (let j = 0; j < state.mines.length; j++) {
        const m = state.mines[j];
        const tt = segCircle(px, py, s.x, s.y, m.x, m.y, 12 + SHELL_RADIUS);
        if (tt >= 0 && tt < bestT) { bestT = tt; bestObstacle = null; bestMine = j; }
      }
      if (s.kind !== 'turret') {
        for (const tr of state.turrets) {
          if (!tr.alive) continue;
          const owner = tr.ownerId != null ? state.players.find(q => q.id === tr.ownerId) : null;
          const shooter = state.players.find(q => q.id === s.ownerId);
          if (owner && shooter && sameSide(state, owner, shooter)) continue; // свою турель не задеваем
          const tt = segCircle(px, py, s.x, s.y, tr.x, tr.y, TURRET_RADIUS + SHELL_RADIUS);
          if (tt >= 0 && tt < bestT) { bestT = tt; bestObstacle = null; bestMine = -1; bestTurret = tr; }
        }
      }
      for (const p of state.players) {
        if (!p.alive || p.id === s.ownerId) continue;
        if (state.settings.mode === 'teams' && p.team === s.team) continue;
        const tt = segCircle(px, py, s.x, s.y, p.x, p.y, p.stats.radius + SHELL_RADIUS);
        if (tt >= 0 && tt < bestT) { bestT = tt; bestObstacle = null; bestMine = -1; bestTurret = null; bestTank = p; }
      }
      if (bestT <= 1) {
        const ex = px + (s.x - px) * bestT, ey = py + (s.y - py) * bestT;
        s.x = ex; s.y = ey;
        if (bestObstacle) {
          const o = bestObstacle, mat = OBSTACLE_MATERIAL[o.kind];
          if (o.hp >= 0) {
            // разрушаемое: снаряд разбивается и снимает прочность
            damageObstacle(state, o, obstacleDamage(s), events);
            if (s.kind === 'he') splash(state, s, ex, ey, null, events);
            lost = true;
          } else if (canBounce && mat.ricochet > 0 && s.bounces < MAX_RICOCHETS) {
            // ось входа — та, где внедрение меньше
            const penX = Math.min(ex - (o.x - SHELL_RADIUS), o.x + o.w + SHELL_RADIUS - ex);
            const penY = Math.min(ey - (o.y - SHELL_RADIUS), o.y + o.h + SHELL_RADIUS - ey);
            const axis: 'x' | 'y' = penX < penY ? 'x' : 'y';
            const normalSpeed = axis === 'x' ? Math.abs(s.vx) : Math.abs(s.vy);
            if (normalSpeed / v < Math.sin(mat.ricochet)) {
              const at = axis === 'x' ? (s.vx > 0 ? o.x - SHELL_RADIUS : o.x + o.w + SHELL_RADIUS) : (s.vy > 0 ? o.y - SHELL_RADIUS : o.y + o.h + SHELL_RADIUS);
              bounce(s, axis, at, state, events);
            } else lost = true;
          } else lost = true;
        } else if (bestMine >= 0) {
          explodeMine(state, bestMine, events);
          lost = true;
        } else if (bestTurret) {
          hitTurret(state, s, bestTurret, events);
          lost = true;
        } else if (bestTank) {
          hitTank(state, s, bestTank, events);
          if (s.kind === 'he') splash(state, s, ex, ey, bestTank, events);
          lost = true;
        }
      }
    }
    if (lost) { events.push({ type: 'shellLost', x: s.x, y: s.y, kind: s.kind }); state.shells.splice(i, 1); }
  }
}

/** Отскок: скорость по нормали меняет знак, урон падает */
function bounce(s: Shell, axis: 'x' | 'y', at: number, state: TanksState, events: TanksEvent[]): void {
  if (axis === 'x') { s.vx = -s.vx; s.x = at + (s.vx > 0 ? 0.5 : -0.5); } else { s.vy = -s.vy; s.y = at + (s.vy > 0 ? 0.5 : -0.5); }
  s.bounces++;
  s.damage *= RICOCHET_DAMAGE;
  const owner = state.players.find(q => q.id === s.ownerId);
  events.push({ type: 'ricochet', x: s.x, y: s.y, ownerId: owner?.userId ?? -1 });
}

/**
 * Зона попадания: куда пришёл снаряд относительно корпуса. θ — угол между направлением
 * движения снаряда и носом корпуса: 180° — в лоб в упор, 0° — в корму.
 */
export function hitZoneOf(shellAngle: number, hullAngle: number): HitZone {
  const c = Math.cos(wrapAngle(shellAngle - hullAngle));
  return c < ZONE_FRONT_COS ? 'front' : c > 0.5 ? 'rear' : 'side';
}
/** скользящий удар по лобовой плите (менее 25° от её плоскости) */
export function isGraze(shellAngle: number, hullAngle: number): boolean {
  const c = Math.cos(wrapAngle(shellAngle - hullAngle));
  return c < ZONE_FRONT_COS && c > GRAZE_COS;
}

function hitTank(state: TanksState, s: Shell, p: Tank, events: TanksEvent[]): void {
  const t = state.elapsed;
  if (p.shieldUntil > t) { p.flash = 0.1; return; }
  const d = Math.atan2(s.vy, s.vx);
  const zone = hitZoneOf(d, p.angle);
  let mult = ZONE_MULT[zone];
  let ricochet = false;
  if (zone === 'front' && isGraze(d, p.angle)) { mult *= GRAZE_DAMAGE; ricochet = true; }
  const pierce = s.kind === 'ap' || s.kind === 'sniper' ? AP_ARMOR_PIERCE : 1;
  let dmg = s.damage * (s.kind === 'ap' ? AP_DAMAGE : s.kind === 'he' ? HE_DAMAGE : 1) * mult * (1 - p.stats.armor * pierce);
  if (s.kind === 'sniper') dmg *= SNIPER_MIN + (SNIPER_MAX - SNIPER_MIN) * Math.min(1, s.traveled / SNIPER_FULL_DISTANCE);
  if (p.guardUntil > t) dmg *= ABILITY_PARAMS.guard.value;
  const attacker = state.players.find(a => a.id === s.ownerId) || null;
  applyDamage(state, p, dmg, attacker, events, { x: s.x, y: s.y, zone, ricochet, kind: s.kind });
}

function hitTurret(state: TanksState, s: Shell, tr: Turret, events: TanksEvent[]): void {
  const dmg = s.damage * (s.kind === 'ap' ? AP_DAMAGE : s.kind === 'he' ? HE_DAMAGE : 1) * (1 - TURRET_ARMOR);
  const attacker = state.players.find(q => q.id === s.ownerId) || null;
  if (attacker) attacker.score.damage += Math.min(dmg, Math.max(0, tr.hp));
  events.push({ type: 'turret:hit', turretId: tr.id, x: s.x, y: s.y, ownerId: attacker?.userId ?? -1, damage: Math.round(dmg * 10) / 10 });
  tr.hp -= dmg;
  if (s.kind === 'he') splash(state, s, s.x, s.y, null, events);
  if (tr.hp <= 0) {
    tr.hp = 0; tr.alive = false; tr.respawnAt = state.elapsed + TURRET_RESPAWN_S;
    tr.ownerId = null; tr.team = null; tr.capture = 0; tr.capturer = null;
    if (attacker) attacker.score.turrets++;
    events.push({ type: 'turret:destroy', turretId: tr.id, x: tr.x, y: tr.y, ownerId: attacker?.userId ?? -1, team: tr.team });
  }
}

interface HitInfo { x: number; y: number; zone: HitZone; ricochet: boolean; kind: ShellKind; splash?: boolean }

function applyDamage(state: TanksState, p: Tank, dmg: number, attacker: Tank | null, events: TanksEvent[], info: HitInfo): void {
  const t = state.elapsed;
  if (!p.alive || dmg <= 0) return;
  p.hp -= dmg;
  p.flash = 0.18;
  if (attacker) { attacker.score.damage += Math.min(dmg, Math.max(0, p.hp + dmg)); attacker.score.hits++; }
  events.push({ type: 'hit', ownerId: attacker?.userId ?? -1, targetId: p.userId, x: info.x, y: info.y, damage: Math.round(dmg * 10) / 10, zone: info.zone, ricochet: info.ricochet, kind: info.kind, splash: info.splash });
  if (p.hp <= 0) {
    const byTurret = info.kind === 'turret';
    p.hp = 0; p.alive = false; p.respawnAt = t + RESPAWN_S; p.score.deaths++;
    p.vx = 0; p.vy = 0; p.input = sanitizeInput(null); p.edge = { ability: false, drop: null };
    p.boostUntil = 0; p.guardUntil = 0; p.rageUntil = 0; p.dashUntil = 0; p.fastReloadUntil = 0; p.sniperUntil = 0;
    if (attacker && attacker !== p) attacker.score.kills++;
    const real = attacker && attacker !== p ? attacker : null;
    const killerName = real ? (byTurret ? `${real.nickname} · турель` : real.nickname) : '';
    const killerId = real ? real.userId : p.userId;
    state.killFeed.unshift({ id: state.nextFeedId++, killerId, killerName, victimId: p.userId, victimName: p.nickname, at: t });
    if (state.killFeed.length > 6) state.killFeed.pop();
    events.push({ type: 'kill', killerId, killerName, victimId: p.userId, victimName: p.nickname, x: p.x, y: p.y, victimTankId: p.tankId, byTurret });
  }
}

// ─── Мины ───────────────────────────────────────────────────────────────────────

function stepMines(state: TanksState, _h: number, events: TanksEvent[]): void {
  const t = state.elapsed;
  // копия списка: взрыв одной мины цепляет соседние и меняет список
  for (const m of [...state.mines]) {
    const i = state.mines.indexOf(m);
    if (i < 0) continue;
    if (t - m.placedAt > MINE_LIFE_S) { state.mines.splice(i, 1); continue; }
    if (t - m.placedAt < MINE_ARM_S) continue;
    const owner = state.players.find(q => q.id === m.ownerId) || null;
    let tripped = false;
    for (const p of state.players) {
      if (!p.alive || p.shieldUntil > t) continue;
      if (owner && sameSide(state, owner, p)) continue;
      if (Math.hypot(p.x - m.x, p.y - m.y) < p.stats.radius + MINE_TRIGGER_R) { tripped = true; break; }
    }
    if (tripped) explodeMine(state, i, events);
  }
}

function explodeMine(state: TanksState, index: number, events: TanksEvent[]): void {
  const m = state.mines[index];
  if (!m) return;
  state.mines.splice(index, 1);
  const owner = state.players.find(q => q.id === m.ownerId) || null;
  events.push({ type: 'mine:explode', x: m.x, y: m.y, ownerId: owner?.userId ?? -1 });
  blast(state, m.x, m.y, MINE_BLAST_R, MINE_DAMAGE, owner, events);
  // цепная реакция
  for (let j = state.mines.length - 1; j >= 0; j--) {
    const o = state.mines[j];
    if (Math.hypot(o.x - m.x, o.y - m.y) < MINE_BLAST_R) explodeMine(state, j, events);
  }
}

/** Взрыв: урон врагам владельца по расстоянию, двойной урон — разрушаемым укрытиям */
function blast(state: TanksState, x: number, y: number, r: number, base: number, owner: Tank | null, events: TanksEvent[]): void {
  const t = state.elapsed;
  for (const p of [...state.players]) {
    if (!p.alive || p.shieldUntil > t) continue;
    if (owner && sameSide(state, owner, p)) continue;
    const d = Math.hypot(p.x - x, p.y - y);
    if (d > p.stats.radius + r) continue;
    const dmg = base * (1 - 0.5 * Math.min(1, d / r)) * (1 - p.stats.armor) * (p.guardUntil > t ? ABILITY_PARAMS.guard.value : 1);
    applyDamage(state, p, dmg, owner, events, { x, y, zone: 'side', ricochet: false, kind: 'he', splash: true });
  }
  for (const o of [...state.obstacles]) {
    if (o.hp < 0) continue;
    const d = distPointAabb(x, y, o);
    if (d > r) continue;
    damageObstacle(state, o, base * MINE_OBSTACLE * (1 - 0.5 * Math.min(1, d / r)), events);
  }
}

// ─── Турели ─────────────────────────────────────────────────────────────────────

function stepTurrets(state: TanksState, h: number, events: TanksEvent[]): void {
  const t = state.elapsed;
  for (const tr of state.turrets) {
    if (!tr.alive) {
      if (t >= tr.respawnAt) {
        tr.alive = true; tr.hp = TURRET_HP; tr.ownerId = null; tr.team = null; tr.reloadLeft = 0; tr.capture = 0; tr.capturer = null;
        events.push({ type: 'turret:respawn', turretId: tr.id, x: tr.x, y: tr.y });
      }
      continue;
    }
    // ── Захват: одна сторона в радиусе — прогресс копится (2,5 с); владелец или спор — прогресс тает
    const present: Tank[] = [];
    for (const p of state.players) if (p.alive && Math.hypot(p.x - tr.x, p.y - tr.y) <= TURRET_CAPTURE_R) present.push(p);
    const sides = new Set(present.map(p => sideKey(state, p)));
    const owner = tr.ownerId != null ? state.players.find(q => q.id === tr.ownerId) || null : null;
    const ownerSide = owner ? sideKey(state, owner) : null;
    const decay = () => { tr.capture = Math.max(0, tr.capture - h * 2); if (tr.capture === 0) tr.capturer = null; };
    if (sides.size === 1 && present.length) {
      const side = [...sides][0];
      if (side === ownerSide) decay();
      else {
        if (tr.capturer !== side) { tr.capturer = side; tr.capture = 0; }
        tr.capture += h;
        if (tr.capture >= TURRET_CAPTURE_S) {
          const captor = present[0];
          tr.ownerId = captor.id; tr.team = captor.team; tr.capture = 0; tr.capturer = null; tr.reloadLeft = 0.6;
          captor.score.captures++;
          events.push({ type: 'turret:capture', turretId: tr.id, x: tr.x, y: tr.y, ownerId: captor.userId, team: captor.team });
        }
      }
    } else decay();
    // ── Стрельба: владелец жив, цель — ближайший враг в радиусе, без укрытия между, не в дыму
    if (!owner || !owner.alive) { tr.angle += 0.3 * h; continue; }
    tr.reloadLeft = Math.max(0, tr.reloadLeft - h);
    const range = TURRET_RANGE * WEATHER[state.weather].turretRange;
    let target: Tank | null = null, bestD = Infinity;
    for (const p of state.players) {
      if (!p.alive || sameSide(state, owner, p) || p.shieldUntil > t) continue;
      if (inSmoke(state, p.x, p.y)) continue;
      const d = Math.hypot(p.x - tr.x, p.y - tr.y);
      if (d > range || d >= bestD) continue;
      if (state.obstacles.some(o => segmentHitsAabb(tr.x, tr.y, p.x, p.y, o, SHELL_RADIUS))) continue;
      target = p; bestD = d;
    }
    if (!target) { tr.angle += 0.3 * h; continue; }
    const want = Math.atan2(target.y - tr.y, target.x - tr.x);
    tr.angle = turnToward(tr.angle, want, TURRET_TURN * h);
    if (tr.reloadLeft <= 0 && Math.abs(wrapAngle(want - tr.angle)) < 0.15) {
      const tip = TURRET_RADIUS + 12;
      const x = tr.x + Math.cos(tr.angle) * tip, y = tr.y + Math.sin(tr.angle) * tip;
      state.shells.push({ id: state.nextShellId++, ownerId: owner.id, team: owner.team, x, y, vx: Math.cos(tr.angle) * TURRET_SHELL_SPEED, vy: Math.sin(tr.angle) * TURRET_SHELL_SPEED, life: range / TURRET_SHELL_SPEED, damage: TURRET_DAMAGE, kind: 'turret', bounces: 0, traveled: 0, turretId: tr.id });
      tr.reloadLeft = TURRET_RELOAD;
      events.push({ type: 'turret:fire', turretId: tr.id, x, y, angle: tr.angle });
    }
  }
}

// ─── Возрождение и бонусы ───────────────────────────────────────────────────────

function respawn(state: TanksState, p: Tank, events: TanksEvent[]): void {
  const pt = pickSpawn(state, p.team, p.id);
  p.x = pt.x; p.y = pt.y; p.vx = 0; p.vy = 0;
  p.angle = p.team === 'blue' ? Math.PI : 0;
  p.turret = p.angle;
  p.hp = p.stats.hp; p.alive = true; p.reloadLeft = 0; p.boostUntil = 0; p.guardUntil = 0; p.rageUntil = 0; p.dashUntil = 0; p.fastReloadUntil = 0; p.sniperUntil = 0;
  p.shieldUntil = state.elapsed + SPAWN_PROTECT_S;
  events.push({ type: 'respawn', userId: p.userId, x: p.x, y: p.y });
}

function spawnPowerup(state: TanksState, events: TanksEvent[]): void {
  state.rngState = (state.rngState + 0x9E3779B9) >>> 0;
  const r = rngNext(state.rngState);
  state.rngState = (state.rngState + 0x9E3779B9) >>> 0;
  const r2 = rngNext(state.rngState);
  let kind: PowerUpKind = 'rage', acc = 0;
  for (const k of Object.keys(POWERUP_INFO) as PowerUpKind[]) { acc += POWERUP_INFO[k].weight; if (r2 < acc) { kind = k; break; } }
  void r;
  for (let attempt = 0; attempt < 24; attempt++) {
    state.rngState = (state.rngState + 0x9E3779B9) >>> 0;
    const x = 120 + rngNext(state.rngState) * (ARENA_W - 240);
    state.rngState = (state.rngState + 0x9E3779B9) >>> 0;
    const y = 100 + rngNext(state.rngState) * (ARENA_H - 200);
    if (insideObstacle(state, x, y, POWERUP_RADIUS + 30)) continue;
    if (state.turrets.some(tr => Math.hypot(tr.x - x, tr.y - y) < 70)) continue;
    if (state.players.some(p => p.alive && Math.hypot(p.x - x, p.y - y) < 120)) continue;
    const pu: PowerUp = { id: state.nextPowerupId++, kind, x, y, bornAt: state.elapsed };
    state.powerups.push(pu);
    state.nextPowerupAt = state.elapsed + POWERUP_INTERVAL_S;
    events.push({ type: 'powerup:spawn', id: pu.id, kind, x, y });
    return;
  }
  state.nextPowerupAt = state.elapsed + 2;
}

// ─── Итоги ───────────────────────────────────────────────────────────────────────

export interface TankStanding { userId: number; place: number; draw: boolean; score: number; kills: number; deaths: number; damage: number; accuracy: number; captures: number; turrets: number }

/**
 * Места. «Каждый за себя»: по убийствам, затем урон, затем меньше смерней. Команды:
 * победившая команда — 1-е место, проигравшая — 2-е; равенство — ничья.
 */
export function standings(state: TanksState): TankStanding[] {
  const acc = (p: Tank) => (p.score.shots ? p.score.hits / p.score.shots : 0);
  const rows = state.players.map(p => ({ p, kills: p.score.kills, deaths: p.score.deaths, damage: Math.round(p.score.damage), accuracy: acc(p), captures: p.score.captures, turrets: p.score.turrets }));
  if (state.settings.mode === 'teams') {
    const red = teamKills(state, 'red'), blue = teamKills(state, 'blue');
    const redDmg = rows.filter(r => r.p.team === 'red').reduce((s, r) => s + r.damage, 0);
    const blueDmg = rows.filter(r => r.p.team === 'blue').reduce((s, r) => s + r.damage, 0);
    const tie = red === blue && redDmg === blueDmg;
    const winner: Team | null = tie ? null : red !== blue ? (red > blue ? 'red' : 'blue') : (redDmg > blueDmg ? 'red' : 'blue');
    return rows.map(r => ({
      userId: r.p.userId, place: tie ? 1 : r.p.team === winner ? 1 : 2, draw: tie,
      score: r.p.team === 'red' ? red : blue, kills: r.kills, deaths: r.deaths, damage: r.damage, accuracy: r.accuracy, captures: r.captures, turrets: r.turrets,
    }));
  }
  const sorted = [...rows].sort((a, b) => b.kills - a.kills || b.damage - a.damage || a.deaths - b.deaths || a.p.id - b.p.id);
  const out: TankStanding[] = [];
  sorted.forEach((r, i) => {
    const prev = sorted[i - 1];
    const tied = !!prev && prev.kills === r.kills && prev.damage === r.damage && prev.deaths === r.deaths;
    out.push({ userId: r.p.userId, place: tied ? out[i - 1].place : i + 1, draw: false, score: r.kills, kills: r.kills, deaths: r.deaths, damage: r.damage, accuracy: r.accuracy, captures: r.captures, turrets: r.turrets });
  });
  // несколько лидеров с равными показателями — ничья между ними
  if (out.filter(o => o.place === 1).length > 1) for (const o of out) if (o.place === 1) o.draw = true;
  return out;
}

export function isFinished(state: TanksState): boolean { return state.status === 'finished'; }
