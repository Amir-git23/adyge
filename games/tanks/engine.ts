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
import { effectiveStats, normalizeLoadout, tankById, TANK_CATALOG, abilityOfTank, ABILITIES, type Loadout, type TankStats, type Upgrades, type TankDef, abilityOfClass, type AbilityKind, type AbilityDef, type TankClass, type CamoSpec } from './catalog.ts';
import { botThink, newMind, BOT_MAX, BOT_NAMES, type BotMind } from './bots.ts';
export { BOT_MAX, BOT_NAMES, BOT_THINK_S, type BotMind } from './bots.ts';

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
/** телефон шлёт намерение до 60 раз в секунду — движение и огонь отзываются сразу */
export const MAX_INPUT_RATE_HZ = 60;

// ─── Боты ───────────────────────────────────────────────────────────────────────
/** userId бота — отрицательное число: в таблице пользователей такого нет */
export const BOT_USER_ID_BASE = -100;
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

// ─── Помощь прицеливания (джойстик телефона) ────────────────────────────────────
/** если враг в конусе ±AIM_ASSIST_DEG от ствола и путь до него открыт — снаряд уходит в точку перехвата */
export const AIM_ASSIST_DEG = 5;
/** ...но не дальше этого угла от направления ствола (защита от «выстрела за спину») */
export const AIM_ASSIST_MAX_DEG = 30;

// ─── Миномётный обстрел ─────────────────────────────────────────────────────────
export type ArtillerySetting = 'off' | 'rare' | 'often';
/** сколько зон за раз и через сколько секунд следующая серия */
export const ARTILLERY: Record<Exclude<ArtillerySetting, 'off'>, { count: number; every: number }> = { rare: { count: 2, every: 32 }, often: { count: 4, every: 20 } };
export const ARTILLERY_R = 130;
/** сколько секунд длится предупреждение — время уйти из зоны */
export const ARTILLERY_WARN_S = 2.5;
export const ARTILLERY_DAMAGE = 38;
export const ARTILLERY_FIRST_S = 14;
export interface BarrageSpot { x: number; y: number; r: number; at: number }

// ─── Способности (эффекты; названия и кулдаун — в catalog.ts) ───────────────────
export const ABILITY_PARAMS: Record<AbilityKind, { duration: number; value: number }> = {
  dash: { duration: 0.4, value: 3 },
  adrenaline: { duration: 4, value: 0.5 },
  guard: { duration: 3, value: 0.4 },
  sniper: { duration: 6, value: 1 },
  // v5.1: ракета живёт duration с и поворачивает на value рад/с; залп — value снарядов через duration с;
  // ЭМИ — duration с действия на радиусе value; блиндаж — стена длиной value
  missile: { duration: 3.2, value: 3.2 },
  mortar: { duration: 1.1, value: 3 },
  jam: { duration: 2.2, value: 280 },
  fort: { duration: 0, value: 170 },
};

// ─── Самонаводящаяся ракета / миномётный залп / ЭМИ / блиндаж ──────────────────
export const MISSILE_SPEED = 400;
export const MISSILE_DAMAGE = 48;
export const MISSILE_SPLASH_R = 90;
/** сектор захвата цели при пуске (полуугол), рад */
export const MISSILE_LOCK_CONE = (70 * Math.PI) / 180;
export const MISSILE_LOCK_RANGE = 800;
/** цель в дыму теряется; если ракета ближе — может перезахватить ближайшего врага */
export const MISSILE_RETARGET_R = 320;
export const MISSILE_TURN = 3.2;
export const MORTAR_DISTANCE = 460;
export const MORTAR_SPREAD = 150;
export const MORTAR_DAMAGE = 36;
export const MORTAR_R = 80;
export const FORT_THICK = 36;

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
/**
 * Режим боя: перестрелка / контроль точки / последний герой / гонка вооружений / блиц / дуэль /
 * звенья 2×2–3×3 (командный счёт и общий запас возрождений) / царь горы (зона переезжает, очки до порога) /
 * захват флага (унести флаг противника на свою базу)
 */
export type GameMode = 'deathmatch' | 'control' | 'lastman' | 'armsrace' | 'duel' | 'blitz' | 'squads' | 'koth' | 'ctf';
export const GAME_MODES: Array<{ id: GameMode; name: string; hint: string; players?: string }> = [
  { id: 'deathmatch', name: 'Перестрелка', hint: 'Кто больше уничтожил — тот победил; финальная минута ×2, при равенстве — внезапная смерть' },
  { id: 'control', name: 'Контроль точки', hint: 'Держите точку в центре: 1 очко за секунду владения; убийства не считаются' },
  { id: 'lastman', name: 'Последний герой', hint: 'Без возрождения: побеждает выживший' },
  { id: 'armsrace', name: 'Гонка вооружений', hint: 'Каждое убийство пересаживает на следующую машину; победа — фраг на «Громе»' },
  { id: 'blitz', name: 'Блиц', hint: '60 секунд, бонусы каждые 6 секунд' },
  { id: 'duel', name: 'Дуэль 1×1', hint: 'Два игрока, без ничьих: при равенстве — внезапная смерть', players: '2' },
  { id: 'squads', name: 'Звенья 2×2 / 3×3', hint: 'Два звена по 2 или 3 машины: командный счёт и общий запас возрождений — когда он исчерпан, выбывшие больше не выходят; звено без машин и запаса проигрывает', players: '4 или 6' },
  { id: 'koth', name: 'Царь горы', hint: 'Зона каждые 30 секунд переезжает: удержите её одной стороной и копите очки (1 в секунду). 60 очков — победа, иначе решает время', },
  { id: 'ctf', name: 'Захват флага', hint: 'Только команды: унесите флаг противника на свою базу, пока ваш флаг стоит дома. 3 захвата — победа', players: 'чётное, от 4' },
];
/** режимы, где победителя определяют очки зоны (владение точкой или горой) */
export const POINTS_MODES: GameMode[] = ['control', 'koth'];
/** режимы, которые играются только командами */
export const TEAM_ONLY_MODES: GameMode[] = ['squads', 'ctf'];
export function isPointsMode(m: GameMode): boolean { return POINTS_MODES.includes(m); }
/** масса по классу — для тарана */
export const CLASS_MASS: Record<TankClass, number> = { light: 0.7, medium: 1, heavy: 1.6, td: 0.9 };
export const RAM_MIN_SPEED = 110;
export const RAM_BASE_SPEED = 80;
export const RAM_DAMAGE = 0.15;
export const RAM_COOLDOWN_S = 0.6;
export const FINAL_MINUTE_S = 60;
export const SUDDEN_DEATH_S = 30;
export const CONTROL_R = 110;
export const CONTROL_CAPTURE_S = 2.5;
export const ARMS_RACE = ['aslan', 'veter', 'shtorm', 'sokol', 'nart', 'grom'];
export type Team = 'red' | 'blue';

// ─── «Звенья 2×2 / 3×3»: общий запас возрождений ────────────────────────────────
/** возрождений на команду = по столько на каждую машину звена (2×2 → 8, 3×3 → 12) */
export const SQUAD_RESPAWNS_PER_PLAYER = 4;
export const SQUAD_SIZES = [2, 3];

// ─── «Царь горы»: зона переезжает, очки копятся до порога ──────────────────────
export const HILL_R = 130;
/** сколько зона стоит на одном месте, с */
export const HILL_ROTATE_S = 30;
export const HILL_CAPTURE_S = 2.5;
/** столько очков владения — победа до истечения времени */
export const HILL_TARGET = 60;
/** за столько секунд до переезда появляется метка следующей зоны */
export const HILL_ANNOUNCE_S = 5;
/** доля свободной площади круга, чтобы позиция подошла под зону */
const HILL_MIN_FREE = 0.55;
/** кандидаты под зону — в порядке предпочтения; в матч попадают симметричные наборы */
const HILL_CANDIDATES: Array<{ x: number; y: number }> = [
  { x: 1000, y: 200 }, { x: 1000, y: 925 },
  { x: 640, y: 220 }, { x: 1360, y: 220 }, { x: 640, y: 905 }, { x: 1360, y: 905 },
  { x: 300, y: 562 }, { x: 1700, y: 562 },
  { x: 350, y: 200 }, { x: 1650, y: 200 }, { x: 350, y: 925 }, { x: 1650, y: 925 },
  { x: 420, y: 420 }, { x: 1580, y: 420 }, { x: 420, y: 705 }, { x: 1580, y: 705 },
  { x: 500, y: 300 }, { x: 1500, y: 300 }, { x: 500, y: 825 }, { x: 1500, y: 825 },
  { x: 700, y: 562 }, { x: 1300, y: 562 }, { x: 1000, y: 380 }, { x: 1000, y: 745 },
  { x: 560, y: 562 }, { x: 1440, y: 562 }, { x: 1000, y: 562 },
];
/** сколько зон в ротации матча */
export const HILLS_PER_MATCH = 6;

// ─── «Захват флага» ─────────────────────────────────────────────────────────────
export const FLAG_R = 22;
/** унесённый с базы флаг сам возвращается домой через столько секунд */
export const FLAG_RETURN_S = 15;
/** носитель флага медленнее — за ним можно угнаться */
export const FLAG_CARRIER_SPEED = 0.85;
/** столько захватов — победа до истечения времени */
export const CTF_TARGET = 3;
/** базы команд: красные — слева, синие — справа, на уровне верхней пары точек возрождения (свободно на всех картах) */
export const FLAG_BASES: Record<Team, { x: number; y: number }> = { red: { x: 100, y: 330 }, blue: { x: 1900, y: 330 } };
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
  /** режим боя (по умолчанию — перестрелка) */
  gameMode: GameMode;
  /** сколько ботов добавить к игрокам (0…6): в командах добирают меньшую сторону поровну */
  bots: number;
  /** миномётный обстрел: выкл / редко / часто */
  artillery: ArtillerySetting;
}

export const DEFAULT_SETTINGS: TanksSettings = { mode: 'ffa', durationS: 180, upgrades: 'full', powerups: true, mapId: 0, weather: 'auto', gameMode: 'deathmatch', bots: 0, artillery: 'off' };
const GAME_MODE_IDS = GAME_MODES.map(g => g.id);

const clampNum = (v: unknown, fallback: number, min: number, max: number) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? parseFloat(v) : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

export function mergeSettings(input: unknown): TanksSettings {
  const s = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const gameMode = GAME_MODE_IDS.includes(s.gameMode as GameMode) ? (s.gameMode as GameMode) : 'deathmatch';
  // «Звенья» и «Захват флага» играются только командами — режим комнат принудительно командный
  const teamsOnly = TEAM_ONLY_MODES.includes(gameMode);
  return {
    mode: s.mode === 'teams' || teamsOnly ? 'teams' : 'ffa',
    durationS: clampNum(s.durationS, DEFAULT_SETTINGS.durationS, 30, 900),
    upgrades: s.upgrades === 'cap2' || s.upgrades === 'off' ? s.upgrades : 'full',
    powerups: typeof s.powerups === 'boolean' ? s.powerups : DEFAULT_SETTINGS.powerups,
    mapId: Number.isInteger(s.mapId) ? ((s.mapId as number) % MAPS.length + MAPS.length) % MAPS.length : DEFAULT_SETTINGS.mapId,
    weather: isWeatherSetting(s.weather) ? s.weather : 'auto',
    gameMode,
    bots: Math.floor(clampNum(s.bots, 0, 0, BOT_MAX)),
    artillery: s.artillery === 'rare' || s.artillery === 'often' ? s.artillery : 'off',
  };
}

/** сколько ботов просит комната */
export function botsCount(settingsRaw: unknown): number {
  return Math.floor(clampNum((settingsRaw as Record<string, unknown> | null | undefined)?.bots, 0, 0, BOT_MAX));
}

/** «игроки»-боты: отрицательные id и позывные */
export function botSeeds(n: number): TankPlayerSeed[] {
  return Array.from({ length: n }, (_, i) => ({ userId: BOT_USER_ID_BASE - i, nickname: BOT_NAMES[i % BOT_NAMES.length] }));
}

/** Все участники матча — игроки + боты. validateStart и createState обязаны видеть один и тот же список */
export function matchParticipants(players: TankPlayerSeed[], settingsRaw: unknown): TankPlayerSeed[] {
  const n = botsCount(settingsRaw);
  return n > 0 ? [...players, ...botSeeds(n)] : players;
}

/** Выбор команд в лобби (настройка комнаты `teams`): userId → сторона; мусор игнорируется */
export function parseTeamPrefs(raw: unknown): Record<number, Team> {
  const d = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const out: Record<number, Team> = {};
  for (const [k, v] of Object.entries(d)) {
    if (v !== 'red' && v !== 'blue') continue;
    const id = Number(k);
    if (Number.isInteger(id) && id > 0) out[id] = v;
  }
  return out;
}

/**
 * Команды матча: кто выбрал сторону в лобби — попадает туда; остальные по порядку входа
 * добираются в меньшую команду. Вне команд всем «красные».
 */
export function resolveTeams(players: Array<{ userId: number }>, mode: Mode, prefs: Record<number, Team> = {}): Team[] {
  if (mode !== 'teams') return players.map(() => 'red');
  const out: Array<Team | null> = players.map(p => prefs[p.userId] ?? null);
  const count = (t: Team) => out.filter(x => x === t).length;
  for (let i = 0; i < out.length; i++) if (out[i] == null) out[i] = count('red') <= count('blue') ? 'red' : 'blue';
  return out as Team[];
}

/** Команды равной численности */
export function teamsBalanced(teams: Team[]): boolean {
  return teams.filter(t => t === 'red').length * 2 === teams.length;
}

/**
 * Позиции зоны «Царя горы»: из кандидатов — симметричный набор из свободных мест карты
 * (не меньше HILL_MIN_FREE площади круга должна быть свободна для машин). Стартовая зона
 * зависит от seed — бои на одной карте не начинаются одинаково.
 */
export function pickHills(map: TankMap, seed = 1): Array<{ x: number; y: number }> {
  const free = (x: number, y: number) => Math.min(x, y, ARENA_W - x, ARENA_H - y) >= 50
    && !map.obstacles.some(o => distPointAabb(x, y, o) < 50)
    && !map.turrets.some(t => Math.hypot(t.x - x, t.y - y) < 50 + TURRET_RADIUS);
  const share = (c: { x: number; y: number }) => {
    let total = 0, ok = 0;
    for (let i = -6; i <= 6; i++) for (let j = -6; j <= 6; j++) {
      const dx = i * 20, dy = j * 20;
      if (Math.hypot(dx, dy) > HILL_R) continue;
      total++;
      if (free(c.x + dx, c.y + dy)) ok++;
    }
    return ok / total;
  };
  const mirrors = (c: { x: number; y: number }) => [
    { x: ARENA_W - c.x, y: c.y }, { x: c.x, y: ARENA_H - c.y }, { x: ARENA_W - c.x, y: ARENA_H - c.y },
  ];
  const eligible = new Map<string, { x: number; y: number }>();
  for (const c of HILL_CANDIDATES) if (share(c) >= HILL_MIN_FREE) eligible.set(`${c.x},${c.y}`, c);
  const chosen: Array<{ x: number; y: number }> = [];
  const taken = new Set<string>();
  // сначала полные группы по четыре, затем пары с осевой линии — так набор всегда симметричен
  // относительно центра и в сумме даёт HILLS_PER_MATCH позиций
  // зеркала, совпадающие с точкой с точностью до единицы (ось арены — 562,5), считаются той же позицией
  const groupOf = (c: { x: number; y: number }) => [c, ...mirrors(c)].filter((m, i, arr) => arr.findIndex(q => Math.abs(q.x - m.x) <= 1 && Math.abs(q.y - m.y) <= 1) === i);
  const ordered = HILL_CANDIDATES.map((c, i) => ({ c, i, size: groupOf(c).length })).sort((a, b) => b.size - a.size || a.i - b.i).map(g => g.c);
  for (const c of ordered) {
    const key = `${c.x},${c.y}`;
    if (taken.has(key) || !eligible.has(key) || chosen.length >= HILLS_PER_MATCH) continue;
    // группа «кандидат + его зеркала» добавляется целиком и только если для неё есть место —
    // иначе набор остался бы несимметричным (половина группы)
    const group = groupOf(c);
    // член группы ищется в eligible по координатам с той же терпимостью к единице
    const find = (m: { x: number; y: number }) => HILL_CANDIDATES.find(q => Math.abs(q.x - m.x) <= 1 && Math.abs(q.y - m.y) <= 1);
    const members = group.map(find);
    if (members.some((m, i) => !m || taken.has(`${m!.x},${m!.y}`) || !eligible.has(`${m!.x},${m!.y}`)) || chosen.length + members.length > HILLS_PER_MATCH) continue;
    for (const m of members) { taken.add(`${m!.x},${m!.y}`); chosen.push(eligible.get(`${m!.x},${m!.y}`)!); }
  }
  // карта плотнее, чем рассчитывали: берём любых пригодных кандидатов, в крайнем случае — центр
  for (const c of HILL_CANDIDATES) if (chosen.length < Math.min(4, HILLS_PER_MATCH) && eligible.has(`${c.x},${c.y}`) && !taken.has(`${c.x},${c.y}`)) { taken.add(`${c.x},${c.y}`); chosen.push(c); }
  if (!chosen.length) chosen.push({ x: ARENA_W / 2, y: ARENA_H / 2 });
  const start = seed % chosen.length;
  return [...chosen.slice(start), ...chosen.slice(0, start)];
}

/** Длительность с учётом режима: блиц — ровно минута */
export function effectiveDuration(settings: TanksSettings): number {
  return settings.gameMode === 'blitz' ? 60 : settings.durationS;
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
  {
    // порт: контейнерная площадка под дождём, вода у причалов и грязь на подходах
    id: 8, name: 'Порт', theme: 'steel', weather: 'rain', tagline: 'Дождь, контейнеры и скользкие пирсы — держись укрытий',
    obstacles: [
      ...S({ x: 560, y: 300, w: 130, h: 56, kind: 'crate' }),
      ...S({ x: 840, y: 250, w: 120, h: 50, kind: 'steel' }),
      ...S({ x: 700, y: 520, w: 90, h: 90, kind: 'crate' }),
      ...S({ x: 420, y: 760, w: 140, h: 54, kind: 'crate' }),
      ...S({ x: 980, y: 700, w: 110, h: 50, kind: 'steel' }),
    ],
    zones: [
      { x: 0, y: 0, w: ARENA_W, h: 70, kind: 'water' },
      { x: 0, y: ARENA_H - 70, w: ARENA_W, h: 70, kind: 'water' },
      ...S({ x: 250, y: 540, w: 160, h: 110, kind: 'mud' }),
    ],
    turrets: [{ x: 1000, y: 465 }, { x: 1000, y: 660 }, { x: 640, y: 562 }, { x: 1360, y: 562 }],
  },
  {
    // ледник: замёрзшее озеро в центре — машину несёт; глыбы и ящики на берегах
    id: 9, name: 'Ледник', theme: 'snow', weather: 'snow', tagline: 'Лёд под гусеницами: машину несёт, снаряд летит прямо',
    obstacles: [
      ...S({ x: 920, y: 532.5, w: 160, h: 60, kind: 'boulder' }),
      ...S({ x: 560, y: 150, w: 80, h: 80, kind: 'boulder' }),
      ...S({ x: 440, y: 600, w: 120, h: 50, kind: 'crate' }),
      ...S({ x: 760, y: 900, w: 100, h: 46, kind: 'sandbag' }),
    ],
    zones: [
      { x: 700, y: 362, w: 600, h: 401, kind: 'ice' },
      ...S({ x: 300, y: 200, w: 220, h: 150, kind: 'ice' }),
    ],
    turrets: [{ x: 1000, y: 330 }, { x: 1000, y: 795 }, { x: 400, y: 562 }, { x: 1600, y: 562 }],
  },
  {
    // аэродром: ночная полоса — ангары, вышка в центре, далеко видно и негде спрятаться
    id: 10, name: 'Аэродром', theme: 'plaza', weather: 'night', tagline: 'Ночная полоса: далеко видно, негде спрятаться',
    obstacles: [
      ...S({ x: 640, y: 300, w: 200, h: 90, kind: 'building' }),
      ...S({ x: 1000 - 45, y: 562 - 45, w: 90, h: 90, kind: 'tower' }),
      ...S({ x: 440, y: 520, w: 60, h: 150, kind: 'fence' }),
      ...S({ x: 820, y: 820, w: 90, h: 50, kind: 'hay' }),
    ],
    zones: [],
    turrets: [{ x: 760, y: 562 }, { x: 1240, y: 562 }, { x: 1000, y: 230 }, { x: 1000, y: 895 }],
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
  /** класс машины — от него зависит активная способность, если у машины нет своей */
  cls: TankClass;
  /** способность этой машины */
  abilityKind: AbilityKind;
  /** до этого времени орудие отключено ЭМИ-импульсом врага */
  jamUntil: number;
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
  /** серверный игрок-бот (без телефона); у людей — null */
  bot: BotMind | null;
  /** предыдущее состояние кнопок — способность и мина/дым срабатывают один раз на нажатие */
  edge: { ability: boolean; drop: string | null };
  /** кто уничтожил в прошлый раз — для «мести» */
  lastKillerId: number | null;
  /** ступень в «Гонке вооружений» (индекс в ARMS_RACE) */
  armsLevel: number;
  /** камуфляж (косметика) */
  camo: CamoSpec | null;
  score: {
    kills: number; deaths: number; damage: number; shots: number; hits: number; captures: number; turrets: number;
    /** серия убийств без смерти и её рекорд за матч */
    streak: number; bestStreak: number;
    /** разовые и редкие события: первая кровь, убийство лидера, месть */
    firstBlood: number; leaderKills: number; revenges: number;
    /** чем убито: отскочивший снаряд, мина, таран, турель */
    ricochetKills: number; mineKills: number; ramKills: number; turretKills: number;
    /** очки «Контроля точки» и «Царя горы» (дробные, копятся по секундам владения) */
    points: number;
    /** «Захват флага»: флагов унесено на базу и возвращено домой */
    flagCaptures: number; flagReturns: number;
    /** уничтожено ботов и урон по ним — в наградах не оплачивается */
    botKills: number; botDamage: number;
  };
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

export interface Missile {
  id: number;
  /** id танка-владельца */
  ownerId: number;
  userId: number;
  team: Team;
  x: number;
  y: number;
  angle: number;
  /** id танка-цели или null — летит прямо */
  targetId: number | null;
  life: number;
}

export interface MortarShell { id: number; ownerId: number; userId: number; team: Team; x: number; y: number; at: number }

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

/** Точка «Контроля»: держит одна сторона (в командах — команда, иначе — игрок) */
export interface ControlPoint { x: number; y: number; r: number; holder: string | null; capturer: string | null; progress: number }

/** Зона «Царя горы»: держит одна сторону; каждые HILL_ROTATE_S секунд переезжает на другую позицию */
export interface HillState {
  x: number; y: number; r: number;
  holder: string | null; capturer: string | null; progress: number;
  /** какая по счёту позиция из ротации */
  index: number;
  /** серверное время (с) переезда на следующую позицию */
  nextAt: number;
  /** следующая позиция — появляется в публичной вьюхе заранее, чтобы ТВ показал метку */
  next: { x: number; y: number } | null;
}

/** Флаг «Захвата флага»: стоит на базе, пока враг не унесёт; потерявший носителя лежит на поле до возврата */
export interface FlagState {
  team: Team;
  x: number; y: number;
  /** id танка-носителя или null */
  carrierId: number | null;
  /** стоит на своей базе */
  home: boolean;
  /** до этого времени (с) лежит на поле, потом сам возвращается домой */
  returnAt: number;
}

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
  gameMode: GameMode;
  /** режим «Контроль точки» */
  control: ControlPoint | null;
  /** режим «Царь горы»: активная зона и ротация позиций */
  hill: HillState | null;
  hillSpots: Array<{ x: number; y: number }>;
  /** режим «Захват флага»: по флагу на команду */
  flags: FlagState[];
  /** отмеченные зоны миномётного обстрела: в момент `at` по ним бьёт */
  barrage: BarrageSpot[];
  nextBarrageAt: number;
  /** летящие самонаводящиеся ракеты */
  missiles: Missile[];
  nextMissileId: number;
  nextMortarId: number;
  /** снаряды миномётного залпа «Вулкана»: падают в момент at */
  mortars: MortarShell[];
  /** режим «Звенья»: общий запас возрождений на команду */
  teamRespawns: Record<Team, number> | null;
  /** победившая сторона вне времени: 'team:red' / 'p:3' (царь горы, захват флага, выбивание звена) */
  winnerSide: string | null;
  /** чем решён бой вне времени: порог очков/захватов или выбивание звена */
  winReason: 'target' | 'eliminated' | null;
  /** финальная минута: убийства ×2 */
  finalMinute: boolean;
  /** внезапная смерть: первое убийство завершает бой */
  suddenDeath: boolean;
  /** перезарядка тарана между парами танков (ключ «id-id») */
  ramCd: Record<string, number>;
  /** интервал появления бонусов, с (в блице короче) */
  powerupInterval: number;
  /** победа вне времени («Гонка вооружений», «Последний герой», внезапная смерть) */
  winnerUserId: number | null;
  /** когда внезапная смерть кончится ничьёй, с */
  suddenDeathEndsAt: number;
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
  result: null | { kind: 'ffa' | 'teams'; winnerTeam: Team | null; reason: 'time' | 'sudden_death' | 'armsrace' | 'lastman' | 'target' | 'eliminated'; winnerUserId: number | null };
}

export type TanksEvent =
  | { type: 'countdown'; n: number }
  | { type: 'start' }
  | { type: 'fire'; ownerId: number; x: number; y: number; angle: number; tankId: string; kind: ShellKind }
  | { type: 'hit'; ownerId: number; targetId: number; x: number; y: number; damage: number; zone: HitZone; ricochet: boolean; kind: ShellKind | 'mine' | 'ram' | 'barrage'; splash?: boolean }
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
  | { type: 'barrage:warn'; spots: Array<{ x: number; y: number; r: number; in: number }> }
  | { type: 'barrage:boom'; x: number; y: number; r: number }
  | { type: 'missile:launch'; ownerId: number; x: number; y: number; angle: number; targetId: number | null }
  | { type: 'missile:hit'; ownerId: number; x: number; y: number }
  | { type: 'mortar:fire'; ownerId: number; x: number; y: number; angle: number }
  | { type: 'mortar:boom'; ownerId: number; x: number; y: number }
  | { type: 'jam'; userId: number; x: number; y: number; r: number }
  | { type: 'fort'; userId: number; x: number; y: number; w: number; h: number }
  | { type: 'smoke'; id: number; x: number; y: number; r: number; ownerId: number; until: number }
  | { type: 'turret:hit'; turretId: number; x: number; y: number; ownerId: number; damage: number }
  | { type: 'turret:destroy'; turretId: number; x: number; y: number; ownerId: number; team: Team | null }
  | { type: 'turret:respawn'; turretId: number; x: number; y: number }
  | { type: 'turret:capture'; turretId: number; x: number; y: number; ownerId: number; team: Team | null }
  | { type: 'turret:fire'; turretId: number; x: number; y: number; angle: number }
  | { type: 'streak'; userId: number; n: number; nickname: string; x: number; y: number }
  | { type: 'firstBlood'; userId: number; nickname: string; x: number; y: number }
  | { type: 'leaderKill'; userId: number; nickname: string; victimName: string; x: number; y: number }
  | { type: 'revenge'; userId: number; nickname: string; victimName: string; x: number; y: number }
  | { type: 'ram'; ownerId: number; targetId: number; x: number; y: number; damage: number }
  | { type: 'finalMinute' }
  | { type: 'suddenDeath' }
  | { type: 'control:capture'; holder: string; x: number; y: number }
  | { type: 'rankUp'; userId: number; tankId: string; level: number }
  | { type: 'modeWin'; userId: number | null; reason: 'armsrace' | 'lastman' | 'sudden_death' | 'target' | 'eliminated'; nickname: string }
  | { type: 'hill:move'; x: number; y: number; index: number; nextAt: number }
  | { type: 'hill:capture'; holder: string; x: number; y: number }
  | { type: 'flag:take'; team: Team; userId: number; nickname: string; x: number; y: number }
  | { type: 'flag:drop'; team: Team; x: number; y: number }
  | { type: 'flag:return'; team: Team; byUserId: number | null }
  | { type: 'flag:capture'; team: Team; userId: number; nickname: string; capturedTeam: Team }
  | { type: 'finish' };

// ─── Случайность с seed (mulberry32) ─────────────────────────────────────────────

/** следующее случайное число 0…1 генератора матча (для ботов и обстрела) */
export function nextRandom(state: TanksState): number {
  state.rngState = (state.rngState + 0x9E3779B9) >>> 0;
  return rngNext(state.rngState);
}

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

export function createTanksState(humans: TankPlayerSeed[], settingsRaw: unknown, seed = 1, loadouts?: Record<number, Loadout | null>, catalog?: TankDef[]): TanksState {
  // игроки + боты комнаты: боты встают в конец списка и добирают меньшую команду
  const players = matchParticipants(humans, settingsRaw);
  const botDefs = (catalog || TANK_CATALOG).filter(d => !d.disabled);
  const settings = mergeSettings(settingsRaw);
  if (settings.gameMode === 'blitz') settings.durationS = 60;
  const map = MAPS[settings.mapId];
  // стороны: выбор из лобби (settings.teams) + добор остальных в меньшую команду
  const prefs = parseTeamPrefs((settingsRaw as Record<string, unknown> | null)?.teams);
  const teams = resolveTeams(players, settings.mode, prefs);
  const hillSpots = settings.gameMode === 'koth' ? pickHills(map, seed) : [];
  const perTeam = players.filter((_p, i) => teams[i] === 'red').length;
  const state: TanksState = {
    game: 'tanks', status: 'countdown', settings, arena: { w: ARENA_W, h: ARENA_H }, map: { id: map.id, name: map.name, theme: map.theme, tagline: map.tagline },
    obstacles: map.obstacles.map(o => { const hp = OBSTACLE_MATERIAL[o.kind].hp; return { ...o, hp, maxHp: hp }; }),
    obstaclesVersion: 0, zones: map.zones.map(z => ({ ...z })), players: [], shells: [], powerups: [], mines: [], smokes: [],
    turrets: map.turrets.map((p, i) => ({ id: i, x: p.x, y: p.y, hp: TURRET_HP, alive: true, respawnAt: 0, ownerId: null, team: null, angle: i * 1.3, reloadLeft: 0, capturer: null, capture: 0 })),
    weather: resolveWeather(settings, map), gameMode: settings.gameMode,
    control: settings.gameMode === 'control' ? { x: ARENA_W / 2, y: ARENA_H / 2, r: CONTROL_R, holder: null, capturer: null, progress: 0 } : null,
    hill: hillSpots.length ? { x: hillSpots[0].x, y: hillSpots[0].y, r: HILL_R, holder: null, capturer: null, progress: 0, index: 0, nextAt: HILL_ROTATE_S, next: null } : null,
    hillSpots,
    flags: settings.gameMode === 'ctf' ? (['red', 'blue'] as Team[]).map(team => ({ team, x: FLAG_BASES[team].x, y: FLAG_BASES[team].y, carrierId: null, home: true, returnAt: 0 })) : [],
    teamRespawns: settings.gameMode === 'squads' ? { red: perTeam * SQUAD_RESPAWNS_PER_PLAYER, blue: perTeam * SQUAD_RESPAWNS_PER_PLAYER } : null,
    barrage: [], nextBarrageAt: ARTILLERY_FIRST_S, missiles: [], mortars: [], nextMissileId: 1, nextMortarId: 1,
    winnerSide: null, winReason: null,
    finalMinute: false, suddenDeath: false, ramCd: {}, powerupInterval: settings.gameMode === 'blitz' ? 6 : POWERUP_INTERVAL_S, winnerUserId: null, suddenDeathEndsAt: 0,
    killFeed: [],
    elapsed: 0, timeLeft: settings.durationS, lastTickAt: null, countdownLeft: COUNTDOWN_S,
    nextPowerupAt: settings.gameMode === 'blitz' ? 4 : POWERUP_INTERVAL_S, nextShellId: 1, nextPowerupId: 1, nextMineId: 1, nextSmokeId: 1, nextFeedId: 1,
    seed, rngState: seed >>> 0, result: null,
  };
  players.forEach((p, i) => {
    const isBot = p.userId <= BOT_USER_ID_BASE;
    const lo = normalizeLoadout(isBot ? { tankId: botDefs[(i * 2 + 1) % botDefs.length].id, upgrades: {} } : loadouts?.[p.userId] ?? p.loadout, catalog);
    const def = (catalog || TANK_CATALOG).find(t => t.id === lo.tankId) || tankById('aslan')!;
    const stats = effectiveStats(def, applyUpgradesMode(lo.upgrades, settings.upgrades));
    const team = teams[i];
    const pt = pickSpawn(state, team, i);
    state.players.push({
      id: i, userId: p.userId, nickname: p.nickname, team, tankId: def.id, cls: def.class, abilityKind: abilityOfTank(def).kind, jamUntil: 0, stats,
      x: pt.x, y: pt.y, angle: team === 'blue' ? Math.PI : 0, turret: team === 'blue' ? Math.PI : 0, vx: 0, vy: 0,
      hp: stats.hp, alive: true, respawnAt: 0, shieldUntil: SPAWN_PROTECT_S, boostUntil: 0, guardUntil: 0, rageUntil: 0,
      dashUntil: 0, dashAngle: 0, fastReloadUntil: 0, sniperUntil: 0, abilityReadyAt: 0, deployReadyAt: 0,
      ammo: { ap: 0, he: 0 }, ammoSel: 'std', mines: 0, smokes: 0, reloadLeft: 0,
      input: { move: { x: 0, y: 0 }, aim: null, fire: false, ability: false, drop: null, ammo: 'std' }, lastInputAt: null, edge: { ability: false, drop: null },
      lastKillerId: null, armsLevel: 0, camo: lo.camo || null, bot: isBot ? newMind(state, i, 0) : null,
      score: { kills: 0, deaths: 0, damage: 0, shots: 0, hits: 0, captures: 0, turrets: 0, streak: 0, bestStreak: 0, firstBlood: 0, leaderKills: 0, revenges: 0, ricochetKills: 0, mineKills: 0, ramKills: 0, turretKills: 0, points: 0, flagCaptures: 0, flagReturns: 0, botKills: 0, botDamage: 0 }, flash: 0,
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
 * при 50 Гц от сервера — подшаг 20 мс на тик (управление применяется в ближайшем тике); после задержки — до MAX_DT.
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
  state.timeLeft = state.suddenDeath ? Math.max(0, state.suddenDeathEndsAt - state.elapsed) : Math.max(0, state.settings.durationS - state.elapsed);

  // ── Танки: движение, поворот, способности, мины/дым, стрельба, возрождение
  for (const p of state.players) {
    p.flash = Math.max(0, p.flash - h);
    p.reloadLeft = Math.max(0, p.reloadLeft - h);
    if (!p.alive) {
      // «Звенья»: возрождение тратит общий запас команды; исчерпан — машина больше не выходит
      if (state.gameMode !== 'lastman' && t >= p.respawnAt && canRespawn(state, p)) respawn(state, p, events);
      continue;
    }
    // бот решает 10 раз в секунду: тот же вход, что прислал бы телефон
    if (p.bot && t >= p.bot.thinkAt) botThink(state, p, t);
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
    // носитель флага медленнее — за ним можно угнаться
    const speed = p.stats.speed * boost * wx.speed * (zf ? zf.speed : 1) * (carryingFlag(state, p) ? FLAG_CARRIER_SPEED : 1);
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
  stepBarrage(state, t, events);
  stepMissiles(state, h, t, events);
  stepMortars(state, t, events);
  // Танк об танк: расталкивание и таран — тяжёлая машина на скорости бьёт лёгкую
  for (let i = 0; i < state.players.length; i++) {
    const a = state.players[i]; if (!a.alive) continue;
    for (let j = i + 1; j < state.players.length; j++) {
      const b = state.players[j]; if (!b.alive) continue;
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), min = a.stats.radius + b.stats.radius;
      if (d < min && d > 1e-6) {
        const push = (min - d) / 2; a.x -= dx / d * push; a.y -= dy / d * push; b.x += dx / d * push; b.y += dy / d * push;
        ram(state, a, b, dx / d, dy / d, events);
      }
    }
  }

  stepTurrets(state, h, events);
  stepShells(state, h, events);
  stepMines(state, h, events);
  if (state.control) stepControl(state, h, events);
  if (state.hill) stepHill(state, h, events);
  if (state.flags.length) stepFlags(state, h, events);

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

  // ── Финальная минута: убийства ×2
  if (!state.finalMinute && !state.suddenDeath && state.timeLeft <= FINAL_MINUTE_S && state.settings.durationS > FINAL_MINUTE_S + 10) {
    state.finalMinute = true;
    events.push({ type: 'finalMinute' });
  }
  // ── «Звенья»: звено без машин и без запаса возрождений выбито — бой окончен (оба — ничья)
  if (state.gameMode === 'squads' && state.teamRespawns && state.winReason == null) {
    const out = (team: Team) => state.teamRespawns![team] <= 0 && !state.players.some(q => q.team === team && q.alive);
    const redOut = out('red'), blueOut = out('blue');
    if (redOut || blueOut) {
      state.winReason = 'eliminated';
      state.winnerSide = redOut && blueOut ? null : redOut ? 'team:blue' : 'team:red';
      events.push({ type: 'modeWin', userId: null, reason: 'eliminated', nickname: redOut && blueOut ? '' : redOut ? 'Синие' : 'Красные' });
      finish(state, events);
      return;
    }
  }
  // ── Бой решён вне времени: внезапная смерть (первый фраг / очко / захват), гонка вооружений,
  //    порог очков «Царя горы» или захватов флага
  if (state.winReason != null || ((state.winnerSide != null || state.winnerUserId != null) && (state.suddenDeath || state.gameMode === 'armsrace'))) {
    finish(state, events);
    return;
  }
  // ── «Последний герой»: остался один — или никого
  if (state.gameMode === 'lastman') {
    const alive = state.players.filter(p => p.alive);
    if (alive.length <= 1) {
      state.winnerUserId = alive[0]?.userId ?? null;
      if (alive[0]) events.push({ type: 'modeWin', userId: alive[0].userId, reason: 'lastman', nickname: alive[0].nickname });
      finish(state, events);
      return;
    }
  }
  // ── Конец по времени
  if (state.timeLeft <= 0) {
    if (!state.suddenDeath && needSuddenDeath(state)) {
      state.suddenDeath = true;
      state.timeLeft = SUDDEN_DEATH_S;
      state.suddenDeathEndsAt = state.elapsed + SUDDEN_DEATH_S;
      events.push({ type: 'suddenDeath' });
    } else {
      finish(state, events);
    }
  }
}

/** Итог боя (кроме «внезапной смерти» — она заканчивается первым решающим действием) */
function finish(state: TanksState, events: TanksEvent[]): void {
  state.status = 'finished';
  state.timeLeft = 0;
  const st = standings(state);
  const top = st[0];
  const tie = st.length > 1 && st[1].place === top.place;
  let winnerTeam: Team | null = null;
  if (state.settings.mode === 'teams') {
    if (state.winnerSide?.startsWith('team:')) winnerTeam = state.winnerSide === 'team:red' ? 'red' : 'blue';
    else if (state.winReason !== 'eliminated') {
      const red = teamScore(state, 'red'), blue = teamScore(state, 'blue');
      winnerTeam = red === blue ? null : red > blue ? 'red' : 'blue';
    }
  }
  state.result = {
    kind: state.settings.mode,
    winnerTeam,
    reason: state.suddenDeath ? 'sudden_death' : state.gameMode === 'armsrace' && state.winnerUserId != null ? 'armsrace' : state.gameMode === 'lastman' ? 'lastman' : state.winReason ?? 'time',
    winnerUserId: state.winnerUserId,
  };
  // сторона-победитель — игрок («Царь горы» в «каждом за себя», внезапная смерть)
  if (state.winnerUserId == null && state.winnerSide?.startsWith('p:')) {
    state.winnerUserId = state.players.find(q => q.id === Number(state.winnerSide!.slice(2)))?.userId ?? null;
  }
  if (state.winnerUserId == null && !tie && top) state.winnerUserId = top.userId;
  if (state.result.winnerUserId == null) state.result.winnerUserId = state.winnerUserId;
  events.push({ type: 'finish' });
}

function teamPoints(state: TanksState, team: Team): number {
  return state.players.filter(p => p.team === team).reduce((sum, p) => sum + p.score.points, 0);
}

function teamFlagCaptures(state: TanksState, team: Team): number {
  return state.players.filter(p => p.team === team).reduce((sum, p) => sum + p.score.flagCaptures, 0);
}

/** Командный счёт по режиму: очки зоны (×10 — одна десятая), флаги или уничтожения */
export function teamScore(state: TanksState, team: Team): number {
  if (isPointsMode(state.gameMode)) return Math.floor(teamPoints(state, team) * 10);
  if (state.gameMode === 'ctf') return teamFlagCaptures(state, team);
  return teamKills(state, team);
}

/** Уничтожение решает исход внезапной смерти (в «Царе горы» и «Захвате флага» решают очки и захваты) */
function killDecides(state: TanksState): boolean {
  return !isPointsMode(state.gameMode) && state.gameMode !== 'ctf';
}

/** Ничья по основному показателю — бой уходит в внезапную смерть (только там, где победитель один) */
function needSuddenDeath(state: TanksState): boolean {
  const gm = state.gameMode;
  if (gm === 'control' || gm === 'lastman' || gm === 'armsrace') return false;
  if (gm === 'koth') {
    if (state.settings.mode === 'teams') return Math.floor(teamPoints(state, 'red') * 10) === Math.floor(teamPoints(state, 'blue') * 10);
    const sorted = [...state.players].sort((a, b) => b.score.points - a.score.points || a.id - b.id);
    return sorted.length > 1 && Math.floor(sorted[0].score.points * 10) === Math.floor(sorted[1].score.points * 10);
  }
  if (gm === 'ctf') return teamFlagCaptures(state, 'red') === teamFlagCaptures(state, 'blue');
  if (state.settings.mode === 'teams') return teamKills(state, 'red') === teamKills(state, 'blue');
  const sorted = [...state.players].sort((a, b) => b.score.kills - a.score.kills || b.score.damage - a.score.damage);
  return sorted.length > 1 && sorted[0].score.kills === sorted[1].score.kills && sorted[0].score.damage === sorted[1].score.damage;
}

/** userId стороны-игрока ('p:3') или null для команды */
function sideUserId(state: TanksState, side: string): number | null {
  if (!side.startsWith('p:')) return null;
  return state.players.find(q => q.id === Number(side.slice(2)))?.userId ?? null;
}

/**
 * «Царь горы»: зона держится одной стороной (захват 2,5 с, как точка), владелец получает очко в секунду,
 * каждые HILL_ROTATE_S секунд зона переезжает. HILL_TARGET очков — победа до конца времени.
 */
function stepHill(state: TanksState, h: number, events: TanksEvent[]): void {
  const hill = state.hill!;
  const t = state.elapsed;
  if (t >= hill.nextAt) {
    hill.index = (hill.index + 1) % state.hillSpots.length;
    const spot = state.hillSpots[hill.index];
    hill.x = spot.x; hill.y = spot.y; hill.holder = null; hill.capturer = null; hill.progress = 0;
    hill.nextAt += HILL_ROTATE_S;
    events.push({ type: 'hill:move', x: hill.x, y: hill.y, index: hill.index, nextAt: hill.nextAt });
  }
  // следующая позиция объявляется заранее — ТВ рисует метку, телефоны подсказывают
  hill.next = hill.nextAt - t <= HILL_ANNOUNCE_S ? state.hillSpots[(hill.index + 1) % state.hillSpots.length] : null;

  const present = state.players.filter(p => p.alive && Math.hypot(p.x - hill.x, p.y - hill.y) <= hill.r);
  const sides = new Set(present.map(p => sideKey(state, p)));
  if (sides.size === 1 && present.length) {
    const side = [...sides][0];
    const members = present.filter(q => sideKey(state, q) === side);
    if (side === hill.holder) {
      hill.capturer = null; hill.progress = 0;
      // очко в секунду на сторону — делится между стоящими в зоне
      for (const q of members) q.score.points += h / members.length;
      // внезапная смерть: первое очко решает
      if (state.suddenDeath && state.winnerSide == null) {
        state.winnerSide = side;
        const u = sideUserId(state, side);
        events.push({ type: 'modeWin', userId: u, reason: 'sudden_death', nickname: u != null ? state.players.find(q => q.userId === u)?.nickname || '' : side === 'team:red' ? 'Красные' : 'Синие' });
      }
    } else {
      if (hill.capturer !== side) { hill.capturer = side; hill.progress = 0; }
      hill.progress += h;
      if (hill.progress >= HILL_CAPTURE_S) {
        hill.holder = side; hill.progress = 0; hill.capturer = null;
        // захват зоны считается захватом (награда «Захватчик» и оплата tanks_capture)
        for (const q of members) q.score.captures++;
        events.push({ type: 'hill:capture', holder: side, x: hill.x, y: hill.y });
      }
    }
  } else { hill.progress = Math.max(0, hill.progress - h * 2); if (hill.progress === 0) hill.capturer = null; }

  // порог очков: сторона набрала HILL_TARGET — победа
  if (state.winReason == null && !state.suddenDeath) {
    for (const side of new Set(state.players.map(q => sideKey(state, q)))) {
      const pts = state.players.filter(q => sideKey(state, q) === side).reduce((s, q) => s + q.score.points, 0);
      if (pts < HILL_TARGET) continue;
      state.winReason = 'target'; state.winnerSide = side;
      const u = sideUserId(state, side);
      events.push({ type: 'modeWin', userId: u, reason: 'target', nickname: u != null ? state.players.find(q => q.userId === u)?.nickname || '' : side === 'team:red' ? 'Красные' : 'Синие' });
      break;
    }
  }
}

// ─── Захват флага ───────────────────────────────────────────────────────────────

function carryingFlag(state: TanksState, p: Tank): boolean {
  return state.flags.some(f => f.carrierId === p.id);
}

function takeFlag(state: TanksState, f: FlagState, p: Tank, events: TanksEvent[]): void {
  f.carrierId = p.id; f.home = false;
  events.push({ type: 'flag:take', team: f.team, userId: p.userId, nickname: p.nickname, x: f.x, y: f.y });
}

/** Носитель уничтожен: флаг падает там, где он погиб, и сам возвращается домой через FLAG_RETURN_S */
function dropFlag(state: TanksState, f: FlagState, x: number, y: number, events: TanksEvent[]): void {
  f.carrierId = null; f.x = x; f.y = y; f.home = false; f.returnAt = state.elapsed + FLAG_RETURN_S;
  events.push({ type: 'flag:drop', team: f.team, x, y });
}

function returnFlag(state: TanksState, f: FlagState, by: Tank | null, events: TanksEvent[]): void {
  f.carrierId = null; f.x = FLAG_BASES[f.team].x; f.y = FLAG_BASES[f.team].y; f.home = true;
  if (by) by.score.flagReturns++;
  events.push({ type: 'flag:return', team: f.team, byUserId: by ? by.userId : null });
}

/** Флаг унесён на свою базу, пока свой флаг дома: зачёт захвата (награда «Захватчик», оплата tanks_capture) */
function captureFlag(state: TanksState, f: FlagState, p: Tank, events: TanksEvent[]): void {
  returnFlag(state, f, null, events);
  p.score.flagCaptures++; p.score.captures++;
  events.push({ type: 'flag:capture', team: p.team, userId: p.userId, nickname: p.nickname, capturedTeam: f.team });
  const team: Team = p.team;
  if (teamFlagCaptures(state, team) >= CTF_TARGET && state.winReason == null) {
    state.winReason = 'target'; state.winnerSide = `team:${team}`;
    events.push({ type: 'modeWin', userId: p.userId, reason: 'target', nickname: p.nickname });
  } else if (state.suddenDeath && state.winnerSide == null) {
    state.winnerSide = `team:${team}`;
    events.push({ type: 'modeWin', userId: p.userId, reason: 'sudden_death', nickname: p.nickname });
  }
}

/**
 * «Захват флага»: враг, коснувшисься флага, уносит его (медленнее); уничтоженный носитель роняет флаг;
 * лежащий флаг возвращается домой от прикосновения своего или по таймеру. Захват — донести флаг
 * противника до своей базы, пока свой флаг стоит дома.
 */
function stepFlags(state: TanksState, _h: number, events: TanksEvent[]): void {
  const t = state.elapsed;
  for (const f of state.flags) {
    const carrier = f.carrierId != null ? state.players.find(q => q.id === f.carrierId) || null : null;
    if (carrier) {
      if (!carrier.alive) { dropFlag(state, f, carrier.x, carrier.y, events); continue; }
      f.x = carrier.x; f.y = carrier.y;
      // захват: носитель на своей базе, пока свой флаг стоит дома
      const own = state.flags.find(o => o.team === carrier.team);
      const home = FLAG_BASES[carrier.team];
      const atBase = Math.hypot(carrier.x - home.x, carrier.y - home.y) <= carrier.stats.radius + FLAG_R + 8;
      if (own && own.carrierId == null && own.home && atBase) captureFlag(state, f, carrier, events);
      continue;
    }
    if (!f.home) {
      const mate = state.players.find(q => q.alive && q.team === f.team && Math.hypot(q.x - f.x, q.y - f.y) <= q.stats.radius + FLAG_R);
      if (mate) { returnFlag(state, f, mate, events); continue; }
      if (t >= f.returnAt) { returnFlag(state, f, null, events); continue; }
    }
    // под защитой возрождения флаг не берут — иначе носителя не сбить
    const foe = state.players.find(q => q.alive && q.team !== f.team && q.shieldUntil <= t && Math.hypot(q.x - f.x, q.y - f.y) <= q.stats.radius + FLAG_R);
    if (foe) takeFlag(state, f, foe, events);
  }
}

/** Контроль точки: одна сторона в круге 2,5 с захватывает; владелец получает очко за секунду */
function stepControl(state: TanksState, h: number, events: TanksEvent[]): void {
  const c = state.control!;
  const present = state.players.filter(p => p.alive && Math.hypot(p.x - c.x, p.y - c.y) <= c.r);
  const sides = new Set(present.map(p => sideKey(state, p)));
  if (sides.size === 1 && present.length) {
    const side = [...sides][0];
    if (side === c.holder) {
      c.capturer = null; c.progress = 0;
      for (const p of present) if (sideKey(state, p) === side) p.score.points += h / present.filter(q => sideKey(state, q) === side).length;
    } else {
      if (c.capturer !== side) { c.capturer = side; c.progress = 0; }
      c.progress += h;
      if (c.progress >= CONTROL_CAPTURE_S) {
        c.holder = side; c.progress = 0; c.capturer = null;
        // захват точки считается захватом (награда «Захватчик» и оплата tanks_capture)
        for (const p of present) if (sideKey(state, p) === side) p.score.captures++;
        events.push({ type: 'control:capture', holder: side, x: c.x, y: c.y });
      }
    }
  } else { c.progress = Math.max(0, c.progress - h * 2); if (c.progress === 0) c.capturer = null; }
}

/** Таран: скорость сближения выше порога — лёгкая машина получает урон от тяжёлой */
function ram(state: TanksState, a: Tank, b: Tank, nx: number, ny: number, events: TanksEvent[]): void {
  const key = a.id < b.id ? `${a.id}-${b.id}` : `${b.id}-${a.id}`;
  if ((state.ramCd[key] ?? 0) > state.elapsed) return;
  if (state.settings.mode === 'teams' && a.team === b.team) return;
  // скорость сближения вдоль нормали (a → b)
  const closing = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
  if (closing < RAM_MIN_SPEED) return;
  const ma = CLASS_MASS[a.cls], mb = CLASS_MASS[b.cls];
  const ratio = ma >= mb ? ma / mb : mb / ma;
  const heavy = ma >= mb ? a : b, light = ma >= mb ? b : a;
  const base = (closing - RAM_BASE_SPEED) * RAM_DAMAGE * Math.min(2.5, ratio);
  state.ramCd[key] = state.elapsed + RAM_COOLDOWN_S;
  // отскок: скорости навстречу гасятся
  const k = 0.5;
  a.vx -= nx * closing * k; a.vy -= ny * closing * k; b.vx += nx * closing * k; b.vy += ny * closing * k;
  const attacker = state.players.find(q => q.id === heavy.id) || null;
  applyDamage(state, light, base, attacker, events, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, zone: 'side', ricochet: false, kind: 'ram' });
  // таранный тоже получает часть, если массы близки
  if (ratio < 1.35) applyDamage(state, heavy, base * 0.4, state.players.find(q => q.id === light.id) || null, events, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, zone: 'side', ricochet: false, kind: 'ram' });
  events.push({ type: 'ram', ownerId: heavy.userId, targetId: light.userId, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, damage: Math.round(base * 10) / 10 });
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
  const ab = ABILITIES[p.abilityKind];
  const prm = ABILITY_PARAMS[ab.kind];
  const aim = p.input.aim ?? p.turret;
  switch (ab.kind) {
    case 'fort': {
      // стена перед машиной; если места нет — способность не тратится
      const wall = fortPlacement(state, p);
      if (!wall) return;
      state.obstacles.push({ ...wall, kind: 'sandbag', hp: OBSTACLE_MATERIAL.sandbag.hp, maxHp: OBSTACLE_MATERIAL.sandbag.hp });
      state.obstaclesVersion++;
      events.push({ type: 'fort', userId: p.userId, x: wall.x, y: wall.y, w: wall.w, h: wall.h });
      break;
    }
    case 'missile': {
      // цель — враг в секторе ствола с прямой дорогой; нет — ракета летит прямо
      let target: Tank | null = null, bestOff = MISSILE_LOCK_CONE;
      for (const e of state.players) {
        if (e === p || !e.alive || e.shieldUntil > t || isOut(state, e) || (state.settings.mode === 'teams' && e.team === p.team)) continue;
        const d = Math.hypot(e.x - p.x, e.y - p.y);
        if (d > MISSILE_LOCK_RANGE || inSmoke(state, e.x, e.y)) continue;
        let off = Math.atan2(e.y - p.y, e.x - p.x) - aim;
        while (off > Math.PI) off -= 2 * Math.PI;
        while (off < -Math.PI) off += 2 * Math.PI;
        if (Math.abs(off) >= bestOff) continue;
        if (state.obstacles.some(o => segmentHitsAabb(p.x, p.y, e.x, e.y, o, SHELL_RADIUS))) continue;
        bestOff = Math.abs(off); target = e;
      }
      state.missiles.push({ id: state.nextMissileId++, ownerId: p.id, userId: p.userId, team: p.team, x: p.x + Math.cos(aim) * (p.stats.radius + 16), y: p.y + Math.sin(aim) * (p.stats.radius + 16), angle: aim, targetId: target ? target.id : null, life: prm.duration });
      events.push({ type: 'missile:launch', ownerId: p.userId, x: p.x, y: p.y, angle: aim, targetId: target ? target.id : null });
      break;
    }
    case 'mortar': {
      // три точки на дистанции MORTAR_DISTANCE: по курсу и по бокам от неё
      const fx = Math.cos(aim), fy = Math.sin(aim);
      for (let i = 0; i < prm.value; i++) {
        const side = i - (prm.value - 1) / 2;
        const cx = clamp(p.x + fx * MORTAR_DISTANCE - fy * side * MORTAR_SPREAD, 40, ARENA_W - 40);
        const cy = clamp(p.y + fy * MORTAR_DISTANCE + fx * side * MORTAR_SPREAD, 40, ARENA_H - 40);
        state.mortars.push({ id: state.nextMortarId++, ownerId: p.id, userId: p.userId, team: p.team, x: cx, y: cy, at: t + prm.duration + Math.abs(side) * 0.15 });
      }
      events.push({ type: 'mortar:fire', ownerId: p.userId, x: p.x, y: p.y, angle: aim });
      break;
    }
    case 'jam': {
      for (const e of state.players) {
        if (e === p || !e.alive || (state.settings.mode === 'teams' && e.team === p.team)) continue;
        if (Math.hypot(e.x - p.x, e.y - p.y) > prm.value + e.stats.radius) continue;
        e.jamUntil = Math.max(e.jamUntil, t + prm.duration);
      }
      events.push({ type: 'jam', userId: p.userId, x: p.x, y: p.y, r: prm.value });
      break;
    }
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
  p.abilityReadyAt = t + ab.cooldown;
  events.push({ type: 'ability', userId: p.userId, kind: ab.kind, x: p.x, y: p.y });
}

/** число в отрезке [lo, hi] */
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** куда встанет блиндаж: перед машиной по ближайшей из четырёх сторон; null — место занято */
function fortPlacement(state: TanksState, p: Tank): { x: number; y: number; w: number; h: number } | null {
  const len = ABILITY_PARAMS.fort.value;
  const dir = Math.round(p.angle / (Math.PI / 2)) * (Math.PI / 2);
  const fx = Math.round(Math.cos(dir)), fy = Math.round(Math.sin(dir));
  const cx = p.x + fx * (p.stats.radius + 30), cy = p.y + fy * (p.stats.radius + 30);
  const w = fx ? FORT_THICK : len, h = fx ? len : FORT_THICK;
  const wall = { x: cx - w / 2, y: cy - h / 2, w, h };
  if (wall.x < 8 || wall.y < 8 || wall.x + wall.w > ARENA_W - 8 || wall.y + wall.h > ARENA_H - 8) return null;
  const hits = (o: { x: number; y: number; w: number; h: number }, pad: number) => wall.x < o.x + o.w + pad && wall.x + wall.w + pad > o.x && wall.y < o.y + o.h + pad && wall.y + wall.h + pad > o.y;
  if (state.obstacles.some(o => hits(o, 4))) return null;
  // под стеной не должен оказаться никто, кроме строителя
  if (state.players.some(q => q.alive && q !== p && hits({ x: q.x - q.stats.radius, y: q.y - q.stats.radius, w: q.stats.radius * 2, h: q.stats.radius * 2 }, 0))) return null;
  return wall;
}

/** Самонаводящиеся ракеты: ведут цель, теряют её в дыму, взрываются от препятствия, машины или края арены */
function stepMissiles(state: TanksState, h: number, t: number, events: TanksEvent[]): void {
  for (let i = state.missiles.length - 1; i >= 0; i--) {
    const m = state.missiles[i];
    const owner = state.players.find(q => q.id === m.ownerId) || null;
    let target = m.targetId != null ? state.players.find(q => q.id === m.targetId) || null : null;
    if (target && (!target.alive || isOut(state, target) || inSmoke(state, target.x, target.y))) target = null;
    if (!target) {
      // перезахват: ближайший враг рядом с курсом
      let best = MISSILE_RETARGET_R;
      for (const q of state.players) {
        if (!q.alive || q.id === m.ownerId || isOut(state, q) || (state.settings.mode === 'teams' && q.team === m.team) || inSmoke(state, q.x, q.y)) continue;
        const d = Math.hypot(q.x - m.x, q.y - m.y);
        if (d < best) { best = d; target = q; }
      }
      m.targetId = target ? target.id : null;
    }
    if (target) m.angle = turnToward(m.angle, Math.atan2(target.y - m.y, target.x - m.x), MISSILE_TURN * h);
    const px = m.x, py = m.y;
    m.x += Math.cos(m.angle) * MISSILE_SPEED * h; m.y += Math.sin(m.angle) * MISSILE_SPEED * h;
    m.life -= h;
    let boom: Tank | null | 'wall' = null;
    if (target && Math.hypot(target.x - m.x, target.y - m.y) <= target.stats.radius + 10) boom = target;
    if (!boom) for (const q of state.players) { if (q.alive && q.id !== m.ownerId && !(state.settings.mode === 'teams' && q.team === m.team) && Math.hypot(q.x - m.x, q.y - m.y) <= q.stats.radius + 10) { boom = q; break; } }
    if (!boom && (m.x < 0 || m.y < 0 || m.x > ARENA_W || m.y > ARENA_H)) boom = 'wall';
    if (!boom && state.obstacles.some(o => segmentHitsAabb(px, py, m.x, m.y, o, SHELL_RADIUS))) boom = 'wall';
    if (boom || m.life <= 0) {
      state.missiles.splice(i, 1);
      if (boom) {
        events.push({ type: 'missile:hit', ownerId: m.userId, x: m.x, y: m.y });
        for (const q of state.players) {
          if (!q.alive || (state.settings.mode === 'teams' && q.team === m.team) || q.id === m.ownerId) continue;
          const d = Math.hypot(q.x - m.x, q.y - m.y);
          const direct = q === boom;
          if (!direct && d > q.stats.radius + MISSILE_SPLASH_R) continue;
          const dmg = MISSILE_DAMAGE * (direct ? 1 : 0.5) * (1 - q.stats.armor);
          applyDamage(state, q, dmg, owner, events, { x: m.x, y: m.y, zone: 'side', ricochet: false, kind: 'std', splash: !direct });
        }
        for (const o of [...state.obstacles]) if (o.hp >= 0 && distPointAabb(m.x, m.y, o) < MISSILE_SPLASH_R) damageObstacle(state, o, 60, events);
      }
    }
  }
}

/** Снаряды залпа «Вулкана»: падают в назначенное время, бьют по площади и ломают укрытия */
function stepMortars(state: TanksState, t: number, events: TanksEvent[]): void {
  for (let i = state.mortars.length - 1; i >= 0; i--) {
    const m = state.mortars[i];
    if (t < m.at) continue;
    state.mortars.splice(i, 1);
    const owner = state.players.find(q => q.id === m.ownerId) || null;
    events.push({ type: 'mortar:boom', ownerId: m.userId, x: m.x, y: m.y });
    for (const q of [...state.players]) {
      if (!q.alive || (state.settings.mode === 'teams' && q.team === m.team) || q.id === m.ownerId) continue;
      if (Math.hypot(q.x - m.x, q.y - m.y) > q.stats.radius + MORTAR_R) continue;
      applyDamage(state, q, MORTAR_DAMAGE * (1 - q.stats.armor), owner, events, { x: m.x, y: m.y, zone: 'side', ricochet: false, kind: 'he', splash: true });
    }
    for (const o of [...state.obstacles]) if (o.hp >= 0 && distPointAabb(m.x, m.y, o) < MORTAR_R) damageObstacle(state, o, 70, events);
  }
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
  // ЭМИ врага: орудие молчит, перезарядка идёт
  if (p.jamUntil > t) return;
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
  // помощь прицеливания: ствол «доворачивается» на точку перехвата врага, если тот почти на линии огня
  const shot = assistedAngle(state, p, speed);
  state.shells.push({
    id: state.nextShellId++, ownerId: p.id, team: p.team, x, y, vx: Math.cos(shot) * speed, vy: Math.sin(shot) * speed, life,
    damage: p.stats.damage * (rage ? RAGE_DAMAGE : 1), kind, bounces: 0, traveled: 0, turretId: null,
  });
  p.reloadLeft = p.stats.reload * (rage ? RAGE_RELOAD : 1) * (fast ? ABILITY_PARAMS.adrenaline.value : 1);
  p.score.shots++;
  // выстрел снимает защиту возрождения — нельзя стрелять из-под щита
  if (p.shieldUntil > t) p.shieldUntil = 0;
  events.push({ type: 'fire', ownerId: p.userId, x, y, angle: shot, tankId: p.tankId, kind });
}

/**
 * Помощь прицеливания для джойстика: если враг в конусе ±AIM_ASSIST_DEG от ствола и путь до него
 * не закрыт укрытием, снаряд летит не строго по стволу, а в точку перехвата (с упреждением по
 * скорости цели), но не дальше AIM_ASSIST_MAX_DEG от направления ствола. Возвращает угол выстрела.
 */
function assistedAngle(state: TanksState, p: Tank, speed: number): number {
  const t = state.elapsed;
  const range = speed * p.stats.shellLife * WEATHER[state.weather].range;
  let best: Tank | null = null, bestOff = Infinity;
  for (const e of state.players) {
    if (e === p || !e.alive || e.shieldUntil > t || isOut(state, e)) continue;
    if (state.settings.mode === 'teams' && e.team === p.team) continue;
    const d = Math.hypot(e.x - p.x, e.y - p.y);
    if (d < 1 || d > range) continue;
    let off = Math.atan2(e.y - p.y, e.x - p.x) - p.turret;
    while (off > Math.PI) off -= 2 * Math.PI;
    while (off < -Math.PI) off += 2 * Math.PI;
    if (Math.abs(off) > AIM_ASSIST_DEG * Math.PI / 180 || Math.abs(off) >= bestOff) continue;
    if (state.obstacles.some(o => segmentHitsAabb(p.x, p.y, e.x, e.y, o, SHELL_RADIUS))) continue;
    best = e; bestOff = Math.abs(off);
  }
  if (!best) return p.turret;
  // точка перехвата: две итерации уточнения времени полёта
  let tt = Math.hypot(best.x - p.x, best.y - p.y) / speed;
  for (let i = 0; i < 2; i++) tt = Math.hypot(best.x + best.vx * tt - p.x, best.y + best.vy * tt - p.y) / speed;
  let want = Math.atan2(best.y + best.vy * tt - p.y, best.x + best.vx * tt - p.x) - p.turret;
  while (want > Math.PI) want -= 2 * Math.PI;
  while (want < -Math.PI) want += 2 * Math.PI;
  const cap = AIM_ASSIST_MAX_DEG * Math.PI / 180;
  return p.turret + Math.max(-cap, Math.min(cap, want));
}

/**
 * Миномётный обстрел: серия из N зон отмечается предупреждением, через ARTILLERY_WARN_S по каждой
 * бьёт — урон машинам без хозяина (никому не в зачёт) и ломким укрытиям. Зоны ставятся рядом с
 * машинами, чтобы заставлять двигаться; первая серия — через ARTILLERY_FIRST_S после старта.
 */
function stepBarrage(state: TanksState, t: number, events: TanksEvent[]): void {
  if (state.settings.artillery === 'off') return;
  for (let i = state.barrage.length - 1; i >= 0; i--) {
    const b = state.barrage[i];
    if (t < b.at) continue;
    state.barrage.splice(i, 1);
    events.push({ type: 'barrage:boom', x: b.x, y: b.y, r: b.r });
    for (const p of [...state.players]) {
      if (!p.alive || Math.hypot(p.x - b.x, p.y - b.y) > b.r) continue;
      applyDamage(state, p, ARTILLERY_DAMAGE * (1 - p.stats.armor), null, events, { x: p.x, y: p.y, zone: 'side', ricochet: false, kind: 'barrage' });
    }
    for (const o of [...state.obstacles]) {
      if (o.hp < 0 || distPointAabb(b.x, b.y, o) > b.r) continue;
      damageObstacle(state, o, 90, events);
    }
  }
  if (state.barrage.length || t < state.nextBarrageAt) return;
  const rate = ARTILLERY[state.settings.artillery];
  const alive = state.players.filter(p => p.alive && p.shieldUntil < t);
  const spots: BarrageSpot[] = [];
  for (let i = 0; i < rate.count; i++) {
    // первые попытки — рядом с машинами (чтобы заставлять двигаться), затем — любая свободная точка
    for (let tries = 0; tries < 12; tries++) {
      const a = alive.length ? alive[(i * 3 + tries) % alive.length] : null;
      const near = !!a && tries < 6;
      const x = near && a ? a.x + (nextRandom(state) - 0.5) * 320 : 180 + nextRandom(state) * (ARENA_W - 360);
      const y = near && a ? a.y + (nextRandom(state) - 0.5) * 260 : 150 + nextRandom(state) * (ARENA_H - 300);
      if (x < ARTILLERY_R || y < ARTILLERY_R || x > ARENA_W - ARTILLERY_R || y > ARENA_H - ARTILLERY_R) continue;
      if (spots.some(sp => Math.hypot(sp.x - x, sp.y - y) < ARTILLERY_R * 1.6)) continue;
      spots.push({ x, y, r: ARTILLERY_R, at: t + ARTILLERY_WARN_S + i * 0.25 });
      break;
    }
  }
  state.barrage = spots;
  state.nextBarrageAt = t + rate.every * (0.8 + 0.4 * nextRandom(state));
  if (spots.length) events.push({ type: 'barrage:warn', spots: spots.map(s => ({ x: s.x, y: s.y, r: s.r, in: Math.round(Math.max(0, s.at - t) * 10) / 10 })) });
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
  applyDamage(state, p, dmg, attacker, events, { x: s.x, y: s.y, zone, ricochet, kind: s.kind, bounces: s.bounces });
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

interface HitInfo { x: number; y: number; zone: HitZone; ricochet: boolean; kind: ShellKind | 'mine' | 'ram' | 'barrage'; splash?: boolean; bounces?: number }

function applyDamage(state: TanksState, p: Tank, dmg: number, attacker: Tank | null, events: TanksEvent[], info: HitInfo): void {
  const t = state.elapsed;
  if (!p.alive || dmg <= 0) return;
  p.hp -= dmg;
  p.flash = 0.18;
  if (attacker) {
    const dealt = Math.min(dmg, Math.max(0, p.hp + dmg));
    attacker.score.damage += dealt;
    if (p.bot) attacker.score.botDamage += dealt;
    if (info.kind !== 'ram' && info.kind !== 'mine' && info.kind !== 'barrage') attacker.score.hits++;
  }
  events.push({ type: 'hit', ownerId: attacker?.userId ?? -1, targetId: p.userId, x: info.x, y: info.y, damage: Math.round(dmg * 10) / 10, zone: info.zone, ricochet: info.ricochet, kind: info.kind, splash: info.splash });
  if (p.hp <= 0) {
    const byTurret = info.kind === 'turret';
    const real0 = attacker && attacker !== p ? attacker : null;
    // финальная минута и внезапная смерть: убийства считаются вдвое
    const killWeight = state.finalMinute || state.suddenDeath ? 2 : 1;
    p.hp = 0; p.alive = false; p.respawnAt = t + RESPAWN_S; p.score.deaths++;
    p.score.streak = 0;
    p.lastKillerId = real0 ? real0.id : null;
    p.vx = 0; p.vy = 0; p.input = sanitizeInput(null); p.edge = { ability: false, drop: null };
    p.boostUntil = 0; p.guardUntil = 0; p.rageUntil = 0; p.dashUntil = 0; p.fastReloadUntil = 0; p.sniperUntil = 0;
    // «Захват флага»: носитель уничтожен — флаг падает здесь
    for (const f of state.flags) if (f.carrierId === p.id) dropFlag(state, f, p.x, p.y, events);
    const real = real0;
    if (real) {
      real.score.kills += killWeight;
      if (p.bot) real.score.botKills += killWeight;
      real.score.streak++;
      real.score.bestStreak = Math.max(real.score.bestStreak, real.score.streak);
      if (info.kind === 'turret') real.score.turretKills++;
      if (info.kind === 'mine') real.score.mineKills++;
      if (info.kind === 'ram') real.score.ramKills++;
      if ((info.bounces ?? 0) > 0) real.score.ricochetKills++;
      // первая кровь матча
      if (!state.players.some(q => q.score.firstBlood)) { real.score.firstBlood = 1; events.push({ type: 'firstBlood', userId: real.userId, nickname: real.nickname, x: p.x, y: p.y }); }
      // баунти: жертва была лидером по убийствам
      const leader = state.players.filter(q => q !== real).sort((u, v) => v.score.kills - u.score.kills)[0];
      if (leader && leader === p && leader.score.kills > 0) { real.score.leaderKills++; events.push({ type: 'leaderKill', userId: real.userId, nickname: real.nickname, victimName: p.nickname, x: p.x, y: p.y }); }
      // месть: уничтожил своего обидчика
      if (real.lastKillerId === p.id) { real.score.revenges++; events.push({ type: 'revenge', userId: real.userId, nickname: real.nickname, victimName: p.nickname, x: p.x, y: p.y }); }
      // серии
      if (real.score.streak >= 3) events.push({ type: 'streak', userId: real.userId, n: real.score.streak, nickname: real.nickname, x: real.x, y: real.y });
      // внезапная смерть решена (в режимах, где исход решает уничтожение)
      if (state.suddenDeath && state.winnerUserId == null && state.winnerSide == null && killDecides(state)) { state.winnerUserId = real.userId; events.push({ type: 'modeWin', userId: real.userId, reason: 'sudden_death', nickname: real.nickname }); }
      // гонка вооружений: фраг пересаживает на следующую машину
      if (state.gameMode === 'armsrace') {
        if (real.armsLevel >= ARMS_RACE.length - 1) { state.winnerUserId = real.userId; events.push({ type: 'modeWin', userId: real.userId, reason: 'armsrace', nickname: real.nickname }); }
        else rankUp(state, real, events);
      }
    }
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
    applyDamage(state, p, dmg, owner, events, { x, y, zone: 'side', ricochet: false, kind: 'mine', splash: true });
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

/** «Гонка вооружений»: пересадка на следующую машину с сохранением доли прочности */
function rankUp(state: TanksState, p: Tank, events: TanksEvent[]): void {
  const def = tankById(ARMS_RACE[p.armsLevel + 1]);
  if (!def) return;
  const frac = Math.max(0.25, p.hp / p.stats.hp);
  p.armsLevel++;
  p.tankId = def.id; p.cls = def.class;
  // улучшения гаража не действуют: все на одинаковых машинах
  p.stats = { ...def.stats };
  p.hp = p.stats.hp * frac;
  p.reloadLeft = 0;
  events.push({ type: 'rankUp', userId: p.userId, tankId: def.id, level: p.armsLevel });
}

// ─── Возрождение и бонусы ───────────────────────────────────────────────────────

/** «Звенья»: возрождение возможно, пока у команды есть общий запас */
function canRespawn(state: TanksState, p: Tank): boolean {
  if (state.gameMode !== 'squads' || !state.teamRespawns) return true;
  return state.teamRespawns[p.team] > 0;
}

/** выбыл окончательно («Звенья»: машина уничтожена, а запас возрождений команды исчерпан) */
export function isOut(state: TanksState, p: Tank): boolean {
  return !p.alive && state.gameMode === 'squads' && !!state.teamRespawns && state.teamRespawns[p.team] <= 0;
}

function respawn(state: TanksState, p: Tank, events: TanksEvent[]): void {
  const pt = pickSpawn(state, p.team, p.id);
  if (state.gameMode === 'squads' && state.teamRespawns) state.teamRespawns[p.team] = Math.max(0, state.teamRespawns[p.team] - 1);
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
    state.nextPowerupAt = state.elapsed + state.powerupInterval;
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
  // «Контроль точки»: места по очкам владения; «Гонка вооружений»: по ступени машины; «Последний герой»: выжившие выше
  if (isPointsMode(state.gameMode) || state.gameMode === 'armsrace' || state.gameMode === 'lastman') {
    const key = (r: typeof rows[number]) => isPointsMode(state.gameMode) ? Math.floor(r.p.score.points * 10) : state.gameMode === 'armsrace' ? r.p.armsLevel * 1000 + r.kills * 10 + (r.p.alive ? 5 : 0) : (r.p.alive ? 1e6 : 0) + r.kills * 1000 + r.damage;
    const sorted = [...rows].sort((a, b) => key(b) - key(a) || a.p.id - b.p.id);
    if (state.settings.mode === 'teams' && isPointsMode(state.gameMode)) {
      const pts = (team: Team) => rows.filter(r => r.p.team === team).reduce((sum, r) => sum + Math.floor(r.p.score.points * 10), 0);
      const red = pts('red'), blue = pts('blue'), tie = red === blue;
      return rows.map(r => ({ userId: r.p.userId, place: tie ? 1 : (r.p.team === 'red' ? red : blue) === Math.max(red, blue) ? 1 : 2, draw: tie, score: Math.floor((r.p.team === 'red' ? red : blue) / 10), kills: r.kills, deaths: r.deaths, damage: r.damage, accuracy: r.accuracy, captures: r.captures, turrets: r.turrets }));
    }
    const out: TankStanding[] = [];
    sorted.forEach((r, i) => {
      const prev = sorted[i - 1];
      const tied = !!prev && key(prev) === key(r);
      out.push({ userId: r.p.userId, place: tied ? out[i - 1].place : i + 1, draw: false, score: isPointsMode(state.gameMode) ? Math.floor(r.p.score.points) : state.gameMode === 'armsrace' ? r.p.armsLevel : r.kills, kills: r.kills, deaths: r.deaths, damage: r.damage, accuracy: r.accuracy, captures: r.captures, turrets: r.turrets });
    });
    if (out.filter(o => o.place === 1).length > 1) for (const o of out) if (o.place === 1) o.draw = true;
    return out;
  }
  if (state.settings.mode === 'teams') {
    // «Захват флага»: счёт по флагам, равенство — ничья; иначе — уничтожения, при равенстве — урон
    const ctf = state.gameMode === 'ctf';
    const red = teamScore(state, 'red'), blue = teamScore(state, 'blue');
    const redDmg = rows.filter(r => r.p.team === 'red').reduce((s, r) => s + r.damage, 0);
    const blueDmg = rows.filter(r => r.p.team === 'blue').reduce((s, r) => s + r.damage, 0);
    const tie = red === blue && (ctf || redDmg === blueDmg);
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
