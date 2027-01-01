/**
 * Движок «Танков» — авторитетная симуляция на сервере. Чистый TypeScript: ни DOM, ни времени
 * системы, ни случайности без seed. Один и тот же seed + последовательность входов даёт
 * один и тот же матч (проверяется тестом).
 *
 * Игрок шлёт только намерение (вектор движения, угол прицела, «стрелять»), а сервер сам
 * считает позицию, поворот башни, перезарядку, попадания и урон — подменить скорость или
 * урон на телефоне нельзя.
 */
import { effectiveStats, normalizeLoadout, tankById, TANK_CATALOG, type Loadout, type TankStats, type Upgrades, type TankDef } from './catalog.ts';

export const ARENA_W = 1600;
export const ARENA_H = 900;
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
export const MAX_POWERUPS = 3;
export const POWERUP_INTERVAL_S = 12;
export const MAX_INPUT_RATE_HZ = 30;
/** Если игрок молчит дольше — его вход сбрасывается (телефон ушёл в сон) */
export const INPUT_STALE_S = 1;

export type Mode = 'ffa' | 'teams';
export type UpgradesMode = 'full' | 'cap2' | 'off';
export type Team = 'red' | 'blue';
export type PowerUpKind = 'repair' | 'boost';
export type GameStatus = 'countdown' | 'playing' | 'finished';

export interface TanksSettings {
  mode: Mode;
  durationS: number;
  /** учитывать улучшения гаража: полностью / до 2 уровня / только навык */
  upgrades: UpgradesMode;
  powerups: boolean;
  mapId: number;
}

export const DEFAULT_SETTINGS: TanksSettings = { mode: 'ffa', durationS: 180, upgrades: 'full', powerups: true, mapId: 0 };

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
  };
}

// ─── Карты ───────────────────────────────────────────────────────────────────────

export interface Obstacle { x: number; y: number; w: number; h: number }

/** Вид препятствия — только для отрисовки; столкновения всегда по прямоугольнику x/y/w/h */
export type ObstacleKind = 'wall' | 'rock' | 'building' | 'stall' | 'house' | 'tower' | 'fence' | 'hay' | 'ice' | 'boulder';
export interface Obstacle { x: number; y: number; w: number; h: number; kind: ObstacleKind }

/** Оформление карты: пол, стены, освещение и «погода» — палитры в shared/src/tanks/mapArt.ts */
export type MapTheme = 'stone' | 'canyon' | 'plaza' | 'aul' | 'snow';

export interface TankMap {
  id: number;
  name: string;
  theme: MapTheme;
  /** короткая строка-настроение для лобби и экрана перед боем */
  tagline: string;
  /** Симметричные препятствия (по горизонтали и вертикали) — никому не выгоднее */
  obstacles: Obstacle[];
}

const H = (o: Obstacle[]): Obstacle[] => o; // помощник типизации

export const MAPS: TankMap[] = [
  {
    id: 0, name: 'Крепость', theme: 'stone', tagline: 'Старые стены помнят каждую осаду',
    obstacles: H([
      { x: 300, y: 230, w: 160, h: 100, kind: 'wall' }, { x: 1140, y: 230, w: 160, h: 100, kind: 'wall' }, { x: 300, y: 570, w: 160, h: 100, kind: 'wall' }, { x: 1140, y: 570, w: 160, h: 100, kind: 'wall' },
      { x: 720, y: 160, w: 160, h: 130, kind: 'tower' }, { x: 720, y: 610, w: 160, h: 130, kind: 'tower' },
      { x: 600, y: 410, w: 400, h: 80, kind: 'wall' },
    ]),
  },
  {
    id: 1, name: 'Ущелье', theme: 'canyon', tagline: 'Скалы гудят от каждого выстрела',
    obstacles: H([
      { x: 510, y: 0, w: 90, h: 260, kind: 'rock' }, { x: 1000, y: 0, w: 90, h: 260, kind: 'rock' }, { x: 510, y: 640, w: 90, h: 260, kind: 'rock' }, { x: 1000, y: 640, w: 90, h: 260, kind: 'rock' },
      { x: 750, y: 370, w: 100, h: 160, kind: 'boulder' },
    ]),
  },
  {
    id: 2, name: 'Площадь', theme: 'plaza', tagline: 'Крыши дрожат, торговцы спрятались',
    obstacles: H([
      { x: 380, y: 320, w: 220, h: 260, kind: 'building' }, { x: 1000, y: 320, w: 220, h: 260, kind: 'building' },
      { x: 700, y: 145, w: 200, h: 45, kind: 'stall' }, { x: 700, y: 710, w: 200, h: 45, kind: 'stall' },
    ]),
  },
  {
    // аул: дома по углам, глинобитная башня в центре, заборы и стога сена
    id: 3, name: 'Аул', theme: 'aul', tagline: 'Дым над крышами и сторожевая башня в центре',
    obstacles: H([
      { x: 250, y: 140, w: 190, h: 140, kind: 'house' }, { x: 1160, y: 140, w: 190, h: 140, kind: 'house' }, { x: 250, y: 620, w: 190, h: 140, kind: 'house' }, { x: 1160, y: 620, w: 190, h: 140, kind: 'house' },
      { x: 745, y: 395, w: 110, h: 110, kind: 'tower' },
      { x: 620, y: 170, w: 360, h: 36, kind: 'fence' }, { x: 620, y: 694, w: 360, h: 36, kind: 'fence' },
      { x: 440, y: 415, w: 70, h: 70, kind: 'hay' }, { x: 1090, y: 415, w: 70, h: 70, kind: 'hay' },
    ]),
  },
  {
    // перевал: ледяные глыбы по углам и скала в центре — четыре обходных пути
    id: 4, name: 'Перевал', theme: 'snow', tagline: 'Метель стихает только перед выстрелом',
    obstacles: H([
      { x: 330, y: 200, w: 140, h: 110, kind: 'ice' }, { x: 1130, y: 200, w: 140, h: 110, kind: 'ice' }, { x: 330, y: 590, w: 140, h: 110, kind: 'ice' }, { x: 1130, y: 590, w: 140, h: 110, kind: 'ice' },
      { x: 700, y: 330, w: 200, h: 240, kind: 'boulder' },
      { x: 765, y: 160, w: 70, h: 80, kind: 'ice' }, { x: 765, y: 660, w: 70, h: 80, kind: 'ice' },
      { x: 330, y: 410, w: 110, h: 80, kind: 'ice' }, { x: 1160, y: 410, w: 110, h: 80, kind: 'ice' },
    ]),
  },
];

export const MAP_COUNT = MAPS.length;

/** Точки возрождения: 8 по периметру (для «каждого за себя») */
export const SPAWN_POINTS: Array<{ x: number; y: number }> = [
  { x: 120, y: 120 }, { x: 800, y: 80 }, { x: 1480, y: 120 }, { x: 1510, y: 450 },
  { x: 1480, y: 780 }, { x: 800, y: 820 }, { x: 120, y: 780 }, { x: 90, y: 450 },
];
/** Для команд: красные слева, синие справа */
export const TEAM_SPAWNS: Record<Team, Array<{ x: number; y: number }>> = {
  red: [{ x: 110, y: 160 }, { x: 110, y: 380 }, { x: 110, y: 600 }, { x: 110, y: 760 }],
  blue: [{ x: 1490, y: 160 }, { x: 1490, y: 380 }, { x: 1490, y: 600 }, { x: 1490, y: 760 }],
};

// ─── Состояние ───────────────────────────────────────────────────────────────────

export interface TankInput { move: { x: number; y: number }; aim: number | null; fire: boolean }

export interface Tank {
  id: number;
  userId: number;
  nickname: string;
  team: Team;
  tankId: string;
  stats: TankStats;
  x: number;
  y: number;
  /** угол корпуса, рад */
  angle: number;
  /** угол башни, рад */
  turret: number;
  hp: number;
  alive: boolean;
  /** серверное время (с), когда можно возродиться */
  respawnAt: number;
  /** до этого времени — неуязвим (защита при возрождении); выстрел снимает защиту */
  shieldUntil: number;
  /** до этого времени — ускорение от бонуса */
  boostUntil: number;
  /** осталось перезарядки, с */
  reloadLeft: number;
  input: TankInput;
  lastInputAt: number | null;
  score: { kills: number; deaths: number; damage: number; shots: number; hits: number };
  /** мигание при попадании (с), только для отрисовки */
  flash: number;
}

export interface Shell {
  id: number;
  ownerId: number;
  team: Team;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  damage: number;
}

export interface PowerUp { id: number; kind: PowerUpKind; x: number; y: number; bornAt: number }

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
  players: Tank[];
  shells: Shell[];
  powerups: PowerUp[];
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
  nextFeedId: number;
  seed: number;
  rngState: number;
  result: null | { kind: 'ffa' | 'teams'; winnerTeam: Team | null; reason: 'time' };
}

export type TanksEvent =
  | { type: 'countdown'; n: number }
  | { type: 'start' }
  | { type: 'fire'; ownerId: number; x: number; y: number; angle: number; tankId: string }
  | { type: 'hit'; ownerId: number; targetId: number; x: number; y: number; damage: number }
  | { type: 'kill'; killerId: number; killerName: string; victimId: number; victimName: string; x: number; y: number; victimTankId: string }
  | { type: 'shellLost'; x: number; y: number }
  | { type: 'respawn'; userId: number; x: number; y: number }
  | { type: 'powerup:spawn'; id: number; kind: PowerUpKind; x: number; y: number }
  | { type: 'powerup:pick'; userId: number; kind: PowerUpKind; x: number; y: number }
  | { type: 'finish' };

// ─── Случайность с seed (mulberry32) ─────────────────────────────────────────────

function rngNext(s: number): number {
  let t = (s + 0x6D2B79F5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// ─── Вход ────────────────────────────────────────────────────────────────────────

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
  return { move: { x, y }, aim, fire: d.fire === true };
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
    obstacles: map.obstacles.map(o => ({ ...o })), players: [], shells: [], powerups: [], killFeed: [],
    elapsed: 0, timeLeft: settings.durationS, lastTickAt: null, countdownLeft: COUNTDOWN_S,
    nextPowerupAt: POWERUP_INTERVAL_S, nextShellId: 1, nextPowerupId: 1, nextFeedId: 1,
    seed, rngState: seed >>> 0, result: null,
  };
  players.forEach((p, i) => {
    const lo = normalizeLoadout(loadouts?.[p.userId] ?? p.loadout, catalog);
    const def = (catalog || TANK_CATALOG).find(t => t.id === lo.tankId) || tankById('aslan')!;
    const stats = effectiveStats(def, applyUpgradesMode(lo.upgrades, settings.upgrades));
    const team = teams[i];
    const pt = pickSpawn(state, team, i);
    state.players.push({
      id: i, userId: p.userId, nickname: p.nickname, team, tankId: def.id, stats,
      x: pt.x, y: pt.y, angle: team === 'blue' ? Math.PI : 0, turret: team === 'blue' ? Math.PI : 0,
      hp: stats.hp, alive: true, respawnAt: 0, shieldUntil: SPAWN_PROTECT_S, boostUntil: 0, reloadLeft: 0,
      input: { move: { x: 0, y: 0 }, aim: null, fire: false }, lastInputAt: null,
      score: { kills: 0, deaths: 0, damage: 0, shots: 0, hits: 0 }, flash: 0,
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

function distPointAabb(px: number, py: number, o: Obstacle): number {
  const cx = Math.max(o.x, Math.min(px, o.x + o.w));
  const cy = Math.max(o.y, Math.min(py, o.y + o.h));
  return Math.hypot(px - cx, py - cy);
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
  t.x = Math.min(ARENA_W - r, Math.max(r, t.x));
  t.y = Math.min(ARENA_H - r, Math.max(r, t.y));
}

/** Круг внутри препятствия? (для спавна бонусов) */
function insideObstacle(state: TanksState, x: number, y: number, r: number): boolean {
  return state.obstacles.some(o => distPointAabb(x, y, o) < r);
}

function pointInArena(x: number, y: number): boolean { return x >= 0 && y >= 0 && x <= ARENA_W && y <= ARENA_H; }

function turnToward(current: number, target: number, maxStep: number): number {
  let d = target - current;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  if (Math.abs(d) <= maxStep) return target;
  return current + Math.sign(d) * maxStep;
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

  // ── Танки: движение, поворот, стрельба, возрождение
  for (const p of state.players) {
    p.flash = Math.max(0, p.flash - h);
    p.reloadLeft = Math.max(0, p.reloadLeft - h);
    if (!p.alive) {
      if (t >= p.respawnAt) respawn(state, p, events);
      continue;
    }
    // потерянная связь с телефоном: вход гаснет, танк останавливается
    if (p.lastInputAt != null && t - p.lastInputAt > INPUT_STALE_S && (p.input.move.x || p.input.move.y || p.input.fire)) {
      p.input = { move: { x: 0, y: 0 }, aim: null, fire: false };
    }
    const boost = p.boostUntil > t ? BOOST_FACTOR : 1;
    const { x: mx, y: my } = p.input.move;
    const mag = Math.min(1, Math.hypot(mx, my));
    if (mag > 0.01) {
      p.x += (mx / (mag || 1)) * mag * p.stats.speed * boost * h;
      p.y += (my / (mag || 1)) * mag * p.stats.speed * boost * h;
      p.angle = turnToward(p.angle, Math.atan2(my, mx), p.stats.turnRate * h);
    }
    resolveCollisions(state, p);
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

  // ── Снаряды
  for (let i = state.shells.length - 1; i >= 0; i--) {
    const s = state.shells[i];
    s.x += s.vx * h; s.y += s.vy * h; s.life -= h;
    let lost = false;
    if (s.life <= 0 || !pointInArena(s.x, s.y)) lost = true;
    else if (state.obstacles.some(o => distPointAabb(s.x, s.y, o) < SHELL_RADIUS)) lost = true;
    else {
      for (const p of state.players) {
        if (!p.alive || p.id === s.ownerId) continue;
        // В командах союзников не задеваем: friendly fire выключен
        if (state.settings.mode === 'teams' && p.team === s.team) continue;
        if (Math.hypot(p.x - s.x, p.y - s.y) > p.stats.radius + SHELL_RADIUS) continue;
        hit(state, s, p, events);
        lost = true;
        break;
      }
    }
    if (lost) { events.push({ type: 'shellLost', x: s.x, y: s.y }); state.shells.splice(i, 1); }
  }

  // ── Бонусы
  if (state.settings.powerups) {
    if (t >= state.nextPowerupAt && state.powerups.length < MAX_POWERUPS) spawnPowerup(state, events);
    for (let i = state.powerups.length - 1; i >= 0; i--) {
      const pu = state.powerups[i];
      for (const p of state.players) {
        if (!p.alive) continue;
        if (Math.hypot(p.x - pu.x, p.y - pu.y) > p.stats.radius + POWERUP_RADIUS) continue;
        if (pu.kind === 'repair') p.hp = Math.min(p.stats.hp, p.hp + p.stats.hp * REPAIR_FRACTION);
        else p.boostUntil = t + BOOST_S;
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

function fire(state: TanksState, p: Tank, events: TanksEvent[]): void {
  const t = state.elapsed;
  const tip = p.stats.radius + 14;
  const x = p.x + Math.cos(p.turret) * tip, y = p.y + Math.sin(p.turret) * tip;
  state.shells.push({ id: state.nextShellId++, ownerId: p.id, team: p.team, x, y, vx: Math.cos(p.turret) * p.stats.shellSpeed, vy: Math.sin(p.turret) * p.stats.shellSpeed, life: p.stats.shellLife, damage: p.stats.damage });
  p.reloadLeft = p.stats.reload;
  p.score.shots++;
  // выстрел снимает защиту возрождения — нельзя стрелять из-под щита
  if (p.shieldUntil > t) p.shieldUntil = 0;
  events.push({ type: 'fire', ownerId: p.userId, x, y, angle: p.turret, tankId: p.tankId });
}

function hit(state: TanksState, s: Shell, p: Tank, events: TanksEvent[]): void {
  const t = state.elapsed;
  if (p.shieldUntil > t) { p.flash = 0.1; return; }
  const attacker = state.players.find(a => a.id === s.ownerId);
  const dmg = s.damage * (1 - p.stats.armor);
  p.hp -= dmg;
  p.flash = 0.18;
  if (attacker) { attacker.score.damage += Math.min(dmg, Math.max(0, p.hp + dmg)); attacker.score.hits++; }
  events.push({ type: 'hit', ownerId: s.ownerId, targetId: p.userId, x: s.x, y: s.y, damage: Math.round(dmg * 10) / 10 });
  if (p.hp <= 0) {
    p.hp = 0; p.alive = false; p.respawnAt = t + RESPAWN_S; p.score.deaths++;
    p.input = { move: { x: 0, y: 0 }, aim: null, fire: false };
    if (attacker && attacker !== p) attacker.score.kills++;
    const killerName = attacker && attacker !== p ? attacker.nickname : '';
    state.killFeed.unshift({ id: state.nextFeedId++, killerId: attacker && attacker !== p ? attacker.userId : p.userId, killerName, victimId: p.userId, victimName: p.nickname, at: t });
    if (state.killFeed.length > 6) state.killFeed.pop();
    events.push({ type: 'kill', killerId: attacker && attacker !== p ? attacker.userId : p.userId, killerName, victimId: p.userId, victimName: p.nickname, x: p.x, y: p.y, victimTankId: p.tankId });
  }
}

function respawn(state: TanksState, p: Tank, events: TanksEvent[]): void {
  const pt = pickSpawn(state, p.team, p.id);
  p.x = pt.x; p.y = pt.y;
  p.angle = p.team === 'blue' ? Math.PI : 0;
  p.turret = p.angle;
  p.hp = p.stats.hp; p.alive = true; p.reloadLeft = 0; p.boostUntil = 0;
  p.shieldUntil = state.elapsed + SPAWN_PROTECT_S;
  events.push({ type: 'respawn', userId: p.userId, x: p.x, y: p.y });
}

function spawnPowerup(state: TanksState, events: TanksEvent[]): void {
  state.rngState = (state.rngState + 0x9E3779B9) >>> 0;
  const r = rngNext(state.rngState);
  state.rngState = (state.rngState + 0x9E3779B9) >>> 0;
  const r2 = rngNext(state.rngState);
  const kind: PowerUpKind = r2 < 0.55 ? 'repair' : 'boost';
  for (let attempt = 0; attempt < 20; attempt++) {
    state.rngState = (state.rngState + 0x9E3779B9) >>> 0;
    const x = 120 + rngNext(state.rngState) * (ARENA_W - 240);
    state.rngState = (state.rngState + 0x9E3779B9) >>> 0;
    const y = 100 + rngNext(state.rngState) * (ARENA_H - 200);
    if (insideObstacle(state, x, y, POWERUP_RADIUS + 30)) continue;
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

export interface TankStanding { userId: number; place: number; draw: boolean; score: number; kills: number; deaths: number; damage: number; accuracy: number }

/**
 * Места. «Каждый за себя»: по убийствам, затем урон, затем меньше смерней. Команды:
 * победившая команда — 1-е место, проигравшая — 2-е; равенство — ничья.
 */
export function standings(state: TanksState): TankStanding[] {
  const acc = (p: Tank) => (p.score.shots ? p.score.hits / p.score.shots : 0);
  const rows = state.players.map(p => ({ p, kills: p.score.kills, deaths: p.score.deaths, damage: Math.round(p.score.damage), accuracy: acc(p) }));
  if (state.settings.mode === 'teams') {
    const red = teamKills(state, 'red'), blue = teamKills(state, 'blue');
    const redDmg = rows.filter(r => r.p.team === 'red').reduce((s, r) => s + r.damage, 0);
    const blueDmg = rows.filter(r => r.p.team === 'blue').reduce((s, r) => s + r.damage, 0);
    const tie = red === blue && redDmg === blueDmg;
    const winner: Team | null = tie ? null : red !== blue ? (red > blue ? 'red' : 'blue') : (redDmg > blueDmg ? 'red' : 'blue');
    return rows.map(r => ({
      userId: r.p.userId, place: tie ? 1 : r.p.team === winner ? 1 : 2, draw: tie,
      score: r.p.team === 'red' ? red : blue, kills: r.kills, deaths: r.deaths, damage: r.damage, accuracy: r.accuracy,
    }));
  }
  const sorted = [...rows].sort((a, b) => b.kills - a.kills || b.damage - a.damage || a.deaths - b.deaths || a.p.id - b.p.id);
  const out: TankStanding[] = [];
  sorted.forEach((r, i) => {
    const prev = sorted[i - 1];
    const tied = !!prev && prev.kills === r.kills && prev.damage === r.damage && prev.deaths === r.deaths;
    out.push({ userId: r.p.userId, place: tied ? out[i - 1].place : i + 1, draw: false, score: r.kills, kills: r.kills, deaths: r.deaths, damage: r.damage, accuracy: r.accuracy });
  });
  // несколько лидеров с равными показателями — ничья между ними
  if (out.filter(o => o.place === 1).length > 1) for (const o of out) if (o.place === 1) o.draw = true;
  return out;
}

export function isFinished(state: TanksState): boolean { return state.status === 'finished'; }
