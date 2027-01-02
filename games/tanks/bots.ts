/**
 * Боты «Танков»: серверный «игрок» без телефона — тот же танк с теми же правилами, только вход
 * ему пишет не человек, а эта логика (10 раз в секунду). Чистая функция состояния: случайность —
 * только через генератор матча (seed), поэтому бой с ботами так же детерминирован, как без них.
 *
 * Поведение: цель — ближайший враг, к которому есть прямая дорога; в режимах с задачей — флаг, зона
 * или точка; держит дистанцию 220…380 и кружит; обходит укрытия и чужие мины, подбирает бонусы,
 * захватывает турели, стреляет с упреждением, применяет способность по обстановке, отступая,
 * ставит мины и дым. «Застряв» (меньше 12 ед за 0,8 с), разворачивается в случайную сторону.
 */
import { ARENA_W, ARENA_H, WEATHER, FLAG_BASES, segmentHitsAabb, isOut, nextRandom, type TanksState, type Tank } from './engine.ts';

export const BOT_MAX = 6;
/** позывные ботов — по порядку добавления */
export const BOT_NAMES = ['Рыжик', 'Гроза', 'Барс', 'Вихрь', 'Клык', 'Смерч'];
/** как часто бот принимает решения */
export const BOT_THINK_S = 0.1;

export interface BotMind {
  thinkAt: number;
  /** в какую сторону кружит вокруг цели и обходит препятствия */
  orbit: 1 | -1;
  /** точка патруля и до каких пор к ней идти */
  goalX: number;
  goalY: number;
  goalAt: number;
  /** растерянность после застревания: до этого времени едет в wanderAngle */
  wanderUntil: number;
  wanderAngle: number;
  stuckX: number;
  stuckY: number;
  stuckAt: number;
  /** меткость 0…1: дрожь прицела = (1 − skill) × 0,12 рад */
  skill: number;
  /** когда бот впервые заметил текущую цель — реакция не мгновенная */
  targetId: number;
  seenAt: number;
}

export function newMind(state: TanksState, index: number, t: number): BotMind {
  return {
    thinkAt: t + index * 0.03, orbit: nextRandom(state) < 0.5 ? 1 : -1,
    goalX: ARENA_W / 2, goalY: ARENA_H / 2, goalAt: 0, wanderUntil: 0, wanderAngle: 0,
    stuckX: 0, stuckY: 0, stuckAt: t, skill: 0.4 + nextRandom(state) * 0.4, targetId: -1, seenAt: t,
  };
}

const dist = (ax: number, ay: number, bx: number, by: number) => Math.hypot(bx - ax, by - ay);

function angDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
}

/** прямая дорога между двумя точками не закрыта укрытием */
function pathClear(state: TanksState, ax: number, ay: number, bx: number, by: number, r: number): boolean {
  return !state.obstacles.some(o => segmentHitsAabb(ax, ay, bx, by, o, r));
}

/** точка занята: край арены, укрытие, чужая мина или зона обстрела */
function blockedAt(state: TanksState, x: number, y: number, r: number, t: number): boolean {
  if (x < r + 12 || y < r + 12 || x > ARENA_W - r - 12 || y > ARENA_H - r - 12) return true;
  for (const o of state.obstacles) if (segmentHitsAabb(x, y, x, y, o, r)) return true;
  for (const m of state.mines) if (dist(x, y, m.x, m.y) < r + 34) return true;
  for (const b of state.barrage) if (b.at - t < 2.2 && dist(x, y, b.x, b.y) < b.r + r) return true;
  return false;
}

/** направление к цели, не упирающееся в препятствие: поворачиваем на 34°, 69°, 109°, 149° в сторону orbit, затем в другую */
function steerAround(state: TanksState, p: Tank, ang: number, side: 1 | -1, t: number): number {
  const free = (a: number) => !blockedAt(state, p.x + Math.cos(a) * 90, p.y + Math.sin(a) * 90, p.stats.radius, t);
  if (free(ang)) return ang;
  for (const da of [0.6, 1.2, 1.9, 2.6]) {
    if (free(ang + da * side)) return ang + da * side;
    if (free(ang - da * side)) return ang - da * side;
  }
  return ang + Math.PI * (0.7 + 0.6 * nextRandom(state));
}

/** точка задачи по режиму: куда ехать, если рядом нет врага */
function objectivePoint(state: TanksState, p: Tank, t: number): { x: number; y: number } | null {
  const gm = state.gameMode;
  if (gm === 'ctf') {
    const home = FLAG_BASES[p.team];
    if (state.flags.some(f => f.carrierId === p.id)) return home;
    // свой флаг лежит на поле и я к нему ближе всех команды — вернуть
    const own = state.flags.find(f => f.team === p.team && !f.home && f.carrierId == null);
    if (own) {
      const mates = state.players.filter(q => q !== p && q.alive && q.team === p.team && !isOut(state, q));
      if (mates.every(q => dist(q.x, q.y, own.x, own.y) > dist(p.x, p.y, own.x, own.y))) return own;
    }
    const foe = state.flags.find(f => f.team !== p.team);
    if (foe && (foe.home || foe.carrierId == null)) return foe;
  }
  if ((gm === 'koth' || gm === 'control') && (state.hill || state.control)) {
    const z = state.hill || state.control!;
    if (z.holder !== p.team) return z;
  }
  // нейтральная или чужая турель рядом — захвачем, пока никто не мешает
  const tr = state.turrets.find(x => x.alive && x.team !== p.team && dist(p.x, p.y, x.x, x.y) < 320);
  if (tr && pathClear(state, p.x, p.y, tr.x, tr.y, p.stats.radius)) return tr;
  return null;
}

/** Решение бота: записывает вход (как будто его прислал телефон) */
export function botThink(state: TanksState, p: Tank, t: number): void {
  const m = p.bot!;
  m.thinkAt = t + BOT_THINK_S;
  const teams = state.settings.mode === 'teams';
  const foes = state.players.filter(e => e !== p && e.alive && !isOut(state, e) && !(teams && e.team === p.team));

  // цель: ближайший враг, видимый — ближе «по весу»
  let target: Tank | null = null, bestW = Infinity;
  for (const e of foes) {
    const clear = pathClear(state, p.x, p.y, e.x, e.y, 14);
    const w = dist(p.x, p.y, e.x, e.y) - (clear ? 220 : 0);
    if (w < bestW) { bestW = w; target = e; }
  }
  const td = target ? dist(p.x, p.y, target.x, target.y) : Infinity;
  // реакция: новую цель бот обрабатывает полсекунды, прежде чем открыть огонь
  if (target && m.targetId !== target.id) { m.targetId = target.id; m.seenAt = t; }
  if (!target) m.targetId = -1;

  // ── куда ехать
  let gx = m.goalX, gy = m.goalY, moving = true;
  if (m.wanderUntil > t) {
    gx = p.x + Math.cos(m.wanderAngle) * 200; gy = p.y + Math.sin(m.wanderAngle) * 200;
  } else {
    const obj = objectivePoint(state, p, t);
    const od = obj ? dist(p.x, p.y, obj.x, obj.y) : Infinity;
    if (obj && (!target || od < 700 || td > 420)) { gx = obj.x; gy = obj.y; }
    else if (target) {
      // держим дистанцию 220…380: дальше — подходим, ближе — отходим, между — кружим
      if (td > 380) { gx = target.x; gy = target.y; }
      else if (td < 220) { gx = p.x - (target.x - p.x); gy = p.y - (target.y - p.y); }
      else { const a = Math.atan2(p.y - target.y, p.x - target.x) + m.orbit * 0.7; gx = target.x + Math.cos(a) * td; gy = target.y + Math.sin(a) * td; }
    } else {
      // патруль: к случайной точке, у цели или по таймеру — новая
      if (m.goalAt < t || dist(p.x, p.y, m.goalX, m.goalY) < 70) {
        m.goalX = 150 + nextRandom(state) * (ARENA_W - 300); m.goalY = 130 + nextRandom(state) * (ARENA_H - 260);
        m.goalAt = t + 7;
      }
      gx = m.goalX; gy = m.goalY;
    }
    // бонус по пути: рядом, без врага под боком и с прямой дорогой
    if (m.wanderUntil <= t) {
      for (const pu of state.powerups) {
        if (dist(p.x, p.y, pu.x, pu.y) > 280) continue;
        if (target && dist(target.x, target.y, pu.x, pu.y) < 180) continue;
        if (!pathClear(state, p.x, p.y, pu.x, pu.y, p.stats.radius)) continue;
        gx = pu.x; gy = pu.y; break;
      }
    }
  }
  const gd = dist(p.x, p.y, gx, gy);
  // застревание: за 0,8 с сдвинулись меньше чем на 12 ед, хотя ехали
  if (t - m.stuckAt > 0.8) {
    if (Math.hypot(p.x - m.stuckX, p.y - m.stuckY) < 12 && (p.input.move.x || p.input.move.y)) {
      m.wanderAngle = nextRandom(state) * Math.PI * 2; m.wanderUntil = t + 0.7; m.orbit = -m.orbit as 1 | -1;
    }
    m.stuckX = p.x; m.stuckY = p.y; m.stuckAt = t;
  }
  let ang = Math.atan2(gy - p.y, gx - p.x);
  if (m.wanderUntil > t) ang = m.wanderAngle;
  else if (gd > 30) ang = steerAround(state, p, ang, m.orbit, t);
  moving = m.wanderUntil > t || gd > 30;
  p.input.move.x = moving ? Math.cos(ang) : 0;
  p.input.move.y = moving ? Math.sin(ang) : 0;

  // ── прицел и огонь: упреждение по скорости цели, лёгкая дрожь по меткости
  const hpFrac = p.hp / p.stats.hp;
  if (target) {
    const speed = p.stats.shellSpeed * WEATHER[state.weather].range;
    let tt = td / speed;
    for (let i = 0; i < 2; i++) tt = dist(p.x, p.y, target.x + target.vx * tt, target.y + target.vy * tt) / speed;
    const lead = Math.atan2(target.y + target.vy * tt - p.y, target.x + target.vx * tt - p.x);
    p.input.aim = lead + (1 - m.skill) * 0.12 * Math.sin(t * 3.1 + p.id * 1.7);
    const range = p.stats.shellSpeed * p.stats.shellLife * WEATHER[state.weather].range * 0.92;
    const aimed = Math.abs(angDiff(p.turret, lead)) < (td < 180 ? 0.3 : 0.1);
    p.input.fire = td < range && aimed && target.shieldUntil < t && t - m.seenAt > 0.5 && pathClear(state, p.x, p.y, target.x, target.y, 12);
  } else { p.input.aim = moving ? ang : p.angle; p.input.fire = false; }

  // ── способность по обстановке (одно нажатие — сбросится на следующем решении)
  const use = p.abilityReadyAt <= t;
  const close = !!target && td < 420;
  const kind = p.abilityKind;
  p.input.ability = !!(use && (
    (kind === 'guard' && hpFrac < 0.6 && close) ||
    (kind === 'adrenaline' && hpFrac < 0.55 && close) ||
    (kind === 'sniper' && close && td > 320 && pathClear(state, p.x, p.y, target!.x, target!.y, 12)) ||
    (kind === 'dash' && ((hpFrac < 0.4 && close && td < 300) || (!target && gd > 600 && nextRandom(state) < 0.2))) ||
    // ракета — в видимого врага не дальше 650; залп — по цели на средней дистанции; ЭМИ — в упор; блиндаж — под огнём на открытом месте
    (kind === 'missile' && close && td < 650 && pathClear(state, p.x, p.y, target!.x, target!.y, 12)) ||
    (kind === 'mortar' && close && td > 260 && td < 560) ||
    (kind === 'jam' && close && td < 240) ||
    (kind === 'fort' && close && hpFrac < 0.7 && td > 300)
  ));
  // отступая — мина; сильно битый — дымовая завеса
  const dropReady = p.deployReadyAt <= t;
  p.input.drop = dropReady && p.mines > 0 && target && td < 230 && hpFrac < 0.7 && nextRandom(state) < 0.35 ? 'mine'
    : dropReady && p.smokes > 0 && hpFrac < 0.35 && close && nextRandom(state) < 0.4 ? 'smoke' : null;
  // спецснаряды: если есть — бережём для среднего расстояния
  p.input.ammo = p.ammo.he > 0 && target && td < 420 ? 'he' : p.ammo.ap > 0 && target && td < 520 ? 'ap' : 'std';
}
