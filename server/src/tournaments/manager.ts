import crypto from 'node:crypto';
import { db, now, tx } from '../db/db.ts';
import { AppError } from '../utils/errors.ts';
import {
  createRoom, joinRoom, leaveRoom, closeRoom, startMatch, gameModules, getRoomPublicState, getRoomById,
  activeMatches, setActiveRoom, takeActiveClosedRoom,
} from '../rooms/manager.ts';
import { recordChronicleEvent } from '../chronicle/index.ts';
import type { GameModule, MatchResult } from '../../../shared/src/index.ts';

export type TournamentFormat = 'rounds' | 'swiss' | 'single_elim' | 'double_elim';

const FORMAT_LIVES: Record<string, number> = {
  rounds: 999,
  swiss: 999,
  single_elim: 1,
  double_elim: 2,
};

export const FORMAT_LABELS: Record<TournamentFormat, string> = {
  rounds: 'Турнирная таблица',
  swiss: 'Швейцарская система',
  single_elim: 'Сетка (на вылет)',
  double_elim: 'Сетка (двойное выбывание)',
};

/** Игрок стола после записи результата */
interface TablePlayerRow {
  user_id: number;
  nickname: string;
  place: number | null;
  points: number;
  side: 'w' | 'b' | null;
  draw: number;
}

export interface Tiebreaks {
  buchholz: number;
  berger: number;
}

/** Что делать с турниром после записи результата стола */
export interface TableOutcome {
  tournamentId: number;
  tableId: number;
  action: 'none' | 'rematch' | 'round-done';
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function pointsFromPlace(place: number): number {
  if (place === 1) return 3;
  if (place === 2) return 2;
  if (place === 3) return 1;
  return 0;
}

/** Очки за партию в турнире: модуль с правилами — win/draw/loss, без них — 3/2/1/0 по месту */
export function tournamentPoints(mod: GameModule | undefined, r: { place: number; draw?: boolean }, tableDraw: boolean): number {
  const rules = mod?.tournament;
  if (rules) {
    if (tableDraw) return rules.drawPoints;
    return r.place === 1 ? rules.winPoints : rules.lossPoints;
  }
  if (tableDraw) return pointsFromPlace(1);
  return pointsFromPlace(r.place);
}

function winPointsOf(mod: GameModule | undefined): number {
  return mod?.tournament ? mod.tournament.winPoints : pointsFromPlace(1);
}

function parseSettings(t: any): Record<string, any> {
  try { return t.settings_json ? JSON.parse(t.settings_json) : {}; } catch { return {}; }
}

/** Настройки турнира с гарантированным autoAdvance (по умолчанию true) */
function normalizeSettings(s: any): Record<string, any> {
  const out = s && typeof s === 'object' && !Array.isArray(s) ? { ...s } : {};
  if (typeof out.autoAdvance !== 'boolean') out.autoAdvance = true;
  return out;
}

/** Автопересадка в следующий тур (false — тур запускает администратор кнопкой «Следующий тур») */
function autoAdvanceOf(t: any): boolean {
  return parseSettings(t).autoAdvance !== false;
}

/**
 * Настройки партии для комнат тура. Общеигровые флаги турнира не уходят в комнаты:
 * autoAdvance — управление турами, а tiebreak на уровне турнира означает лишь
 * «ничья в сетке → тай-брейк» (флаг самой партии ставит менеджер при создании тай-брейка).
 */
function gameSettingsOf(t: any): Record<string, any> {
  const { autoAdvance: _autoAdvance, tiebreak: _tiebreak, ...rest } = parseSettings(t);
  return rest;
}

/** Ничья в сетке 1-на-1: 'tiebreak' (Армагеддон — модуль просит и админ не выключил) либо 'replay' */
function rematchKind(tournament: any, mod: GameModule | undefined): 'tiebreak' | 'replay' {
  return mod?.tournament?.tiebreakRematch === true && parseSettings(tournament).tiebreak !== false ? 'tiebreak' : 'replay';
}

function isElimFormat(format: string): boolean {
  return format === 'single_elim' || format === 'double_elim';
}

function isTwoPlayer(mod: GameModule | undefined): boolean {
  return mod?.maxPlayers === 2;
}

function hasSides(mod: GameModule | undefined): boolean {
  return mod?.tournament?.sides === true;
}

/** Текущая партия стола — тай-брейк (Армагеддон): settings_json комнаты стола */
function isTiebreakSettings(roomSettingsJson: string | null | undefined): boolean {
  if (!roomSettingsJson) return false;
  try { return JSON.parse(roomSettingsJson)?.tiebreak === true; } catch { return false; }
}

function nickOf(uid: number): string {
  return (db.prepare('SELECT nickname FROM users WHERE id = ?').get(uid) as any)?.nickname || `#${uid}`;
}

function getTournament(id: number): any {
  return db.prepare('SELECT * FROM tournaments WHERE id = ?').get(id) as any;
}

// ==================== ТАЙ-БРЕЙКИ: Бухгольц и Бергер ====================

/**
 * Бухгольц = сумма турнирных очков всех соперников (каждый соперник считается один раз),
 * Бергер = сумма очков побеждённых соперников + 0.5 × очки соперников, с которыми была ничья.
 * Соперники — все, кто сидел за теми же завершёнными столами (стол-бай соперников не даёт).
 */
export function computeTiebreaks(tournamentId: number): Map<number, Tiebreaks> {
  const points = new Map<number, number>();
  const out = new Map<number, Tiebreaks>();
  for (const p of db.prepare('SELECT user_id, points FROM tournament_participants WHERE tournament_id = ?')
    .all(tournamentId) as Array<{ user_id: number; points: number }>) {
    points.set(p.user_id, p.points);
    out.set(p.user_id, { buchholz: 0, berger: 0 });
  }
  const opponents = new Map<number, Set<number>>();

  const rows = db.prepare(`
    SELECT tt.id AS table_id, ttp.user_id, ttp.place, ttp.draw
    FROM tournament_table_players ttp
    JOIN tournament_tables tt ON tt.id = ttp.table_id
    JOIN tournament_rounds tr ON tr.id = tt.round_id
    WHERE tr.tournament_id = ? AND tt.status = 'finished'
    ORDER BY tr.round_number, tt.table_number, ttp.rowid
  `).all(tournamentId) as Array<{ table_id: number; user_id: number; place: number | null; draw: number }>;

  const byTable = new Map<number, typeof rows>();
  for (const r of rows) {
    const list = byTable.get(r.table_id);
    if (list) list.push(r); else byTable.set(r.table_id, [r]);
  }
  for (const players of byTable.values()) {
    if (players.length < 2) continue; // бай
    for (const p of players) {
      const me = out.get(p.user_id);
      if (!me) continue;
      let seen = opponents.get(p.user_id);
      if (!seen) { seen = new Set<number>(); opponents.set(p.user_id, seen); }
      for (const o of players) {
        if (o.user_id === p.user_id) continue;
        const oppPoints = points.get(o.user_id) ?? 0;
        if (!seen.has(o.user_id)) { seen.add(o.user_id); me.buchholz += oppPoints; }
        if ((p.place ?? 0) < (o.place ?? 0)) me.berger += oppPoints;
        else if (p.draw === 1 && o.draw === 1) me.berger += 0.5 * oppPoints;
      }
    }
  }
  return out;
}

interface StandingRow {
  user_id: number;
  points: number;
  wins: number;
  total_score: number;
  rating: number | null;
  eliminated: number;
}

/** Итоговый порядок для rounds/swiss: очки → победы → Бухгольц → Бергер (далее — сумма очков, рейтинг, id) */
function compareStandings(a: StandingRow, b: StandingRow, tb: Map<number, Tiebreaks>): number {
  return (b.points - a.points)
    || (b.wins - a.wins)
    || ((tb.get(b.user_id)?.buchholz ?? 0) - (tb.get(a.user_id)?.buchholz ?? 0))
    || ((tb.get(b.user_id)?.berger ?? 0) - (tb.get(a.user_id)?.berger ?? 0))
    || (b.total_score - a.total_score)
    || ((b.rating ?? -1) - (a.rating ?? -1))
    || (a.user_id - b.user_id);
}

/**
 * Участники в порядке турнирной таблицы. ВАЖНО: join только по статистике модуля турнира —
 * иначе при наличии строк 'global' и '<module>' игрок попадёт в список дважды.
 */
function rankedStandings(tournamentId: number, gameModuleId: string, includeEliminated = false): StandingRow[] {
  const rows = db.prepare(`
    SELECT tp.user_id, tp.points, tp.wins, tp.total_score, tp.eliminated, ps.rating
    FROM tournament_participants tp
    LEFT JOIN profile_stats ps ON ps.user_id = tp.user_id AND ps.game_module_id = ?
    WHERE tp.tournament_id = ?
  `).all(gameModuleId, tournamentId) as StandingRow[];
  const tb = computeTiebreaks(tournamentId);
  return rows
    .filter(r => includeEliminated || r.eliminated !== 1)
    .sort((a, b) => compareStandings(a, b, tb));
}

function getActiveParticipantIds(tournamentId: number): number[] {
  const rows = db.prepare(`
    SELECT user_id FROM tournament_participants
    WHERE tournament_id = ? AND eliminated = 0
  `).all(tournamentId) as Array<{ user_id: number }>;
  return rows.map(r => r.user_id);
}

/** Ключи всех прошлых совместных посадок "uidA:uidB" (uidA < uidB) — для избежания повторных встреч */
function previousPairings(tournamentId: number): Set<string> {
  const rows = db.prepare(`
    SELECT t1.user_id as a, t2.user_id as b
    FROM tournament_table_players t1
    JOIN tournament_table_players t2 ON t1.table_id = t2.table_id AND t1.user_id < t2.user_id
    JOIN tournament_tables tt ON tt.id = t1.table_id
    JOIN tournament_rounds tr ON tr.id = tt.round_id
    WHERE tr.tournament_id = ?
  `).all(tournamentId) as Array<{ a: number; b: number }>;
  const set = new Set<string>();
  for (const r of rows) set.add(pairKey(r.a, r.b));
  return set;
}

function pairKey(a: number, b: number): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

function rematchCount(tables: number[][], pairs: Set<string>): number {
  let c = 0;
  for (const t of tables) {
    for (let i = 0; i < t.length; i++) {
      for (let j = i + 1; j < t.length; j++) {
        if (pairs.has(pairKey(t[i], t[j]))) c++;
      }
    }
  }
  return c;
}

/** Лучшие усилия по снижению повторных встреч: случайные обмены между столами */
function reduceRematches(tables: number[][], pairs: Set<string>): void {
  let best = rematchCount(tables, pairs);
  if (best === 0) return;
  for (let attempt = 0; attempt < 300 && best > 0; attempt++) {
    const ti = crypto.randomInt(0, tables.length);
    const tj = crypto.randomInt(0, tables.length);
    if (ti === tj || !tables[ti].length || !tables[tj].length) continue;
    if (Math.abs(tables[ti].length - tables[tj].length) > 1) continue;
    const a = crypto.randomInt(0, tables[ti].length);
    const b = crypto.randomInt(0, tables[tj].length);
    const tmp = tables[ti][a];
    tables[ti][a] = tables[tj][b];
    tables[tj][b] = tmp;
    const c = rematchCount(tables, pairs);
    if (c < best) { best = c; } else {
      // откат
      const tmp2 = tables[ti][a];
      tables[ti][a] = tables[tj][b];
      tables[tj][b] = tmp2;
    }
  }
}

/** Сбалансированная посадка по столам: размеры отличаются не больше чем на 1 */
function buildTables(uids: number[], minPlayers: number, maxPlayers: number, ordered: boolean): number[][] {
  const list = ordered ? [...uids] : shuffle(uids);
  const n = list.length;
  if (n === 0) return [];
  let numTables = Math.max(1, Math.ceil(n / maxPlayers));
  const base = Math.floor(n / numTables);
  const extra = n % numTables;
  const tables: number[][] = [];
  let idx = 0;
  for (let i = 0; i < numTables; i++) {
    const size = base + (i < extra ? 1 : 0);
    tables.push(list.slice(idx, idx + size));
    idx += size;
  }
  // Столы меньше минимального — сливаем игроков в другие столы (если есть место)
  const small = tables.filter(t => t.length > 0 && t.length < minPlayers);
  for (const s of small) {
    for (const uid of [...s]) {
      const target = tables.find(t => t !== s && t.length > 0 && t.length < maxPlayers);
      if (target) { target.push(uid); s.splice(s.indexOf(uid), 1); }
    }
  }
  return tables.filter(t => t.length >= minPlayers || tables.length === 1);
}

// ==================== ЦВЕТА (модули со сторонами: белые/чёрные) ====================

interface ColourHist {
  whites: number;
  blacks: number;
  seq: Array<'w' | 'b'>; // по турам, от раннего к позднему
}

/** Журнал цветов стола по партиям: [[userId белого, userId чёрного], ...] */
function appendSidesLog(existing: string | null | undefined, whiteUserId: number, blackUserId: number): string {
  let log: Array<[number, number]> = [];
  try { log = existing ? JSON.parse(existing) : []; } catch { log = []; }
  log.push([whiteUserId, blackUserId]);
  return JSON.stringify(log);
}

function colourHistory(tournamentId: number): Map<number, ColourHist> {
  const rows = db.prepare(`
    SELECT tt.sides_json FROM tournament_tables tt
    JOIN tournament_rounds tr ON tr.id = tt.round_id
    WHERE tr.tournament_id = ? AND tt.sides_json IS NOT NULL
    ORDER BY tr.round_number, tt.table_number
  `).all(tournamentId) as Array<{ sides_json: string }>;
  const map = new Map<number, ColourHist>();
  for (const r of rows) {
    let log: Array<[number, number]> = [];
    try { log = JSON.parse(r.sides_json); } catch { log = []; }
    for (const [white, black] of log) {
      recordColour(map, white, 'w');
      recordColour(map, black, 'b');
    }
  }
  return map;
}

function sameSideStreak(h: ColourHist, side: 'w' | 'b'): number {
  let n = 0;
  for (let i = h.seq.length - 1; i >= 0 && h.seq[i] === side; i--) n++;
  return n;
}

function recordColour(hist: Map<number, ColourHist>, uid: number, side: 'w' | 'b'): void {
  let h = hist.get(uid);
  if (!h) { h = { whites: 0, blacks: 0, seq: [] }; hist.set(uid, h); }
  if (side === 'w') h.whites++; else h.blacks++;
  h.seq.push(side);
}

/**
 * Кому из пары отдать белых: не давать один цвет три раза подряд,
 * белые — тому, у кого их пока меньше; при равенстве — чередовать с прошлой партией.
 * Полный паритет → первый игрок пары (стоит выше в таблице).
 */
function pickWhite(a: number, b: number, hist: Map<number, ColourHist>): number {
  const histOf = (uid: number): ColourHist => {
    let h = hist.get(uid);
    if (!h) { h = { whites: 0, blacks: 0, seq: [] }; hist.set(uid, h); }
    return h;
  };
  const ha = histOf(a);
  const hb = histOf(b);
  const score = (white: ColourHist, black: ColourHist) => ({
    triple: (sameSideStreak(white, 'w') >= 2 ? 1 : 0) + (sameSideStreak(black, 'b') >= 2 ? 1 : 0),
    balance: white.whites - black.whites, // меньше — лучше
    alt: (white.seq[white.seq.length - 1] === 'w' ? 1 : 0) + (black.seq[black.seq.length - 1] === 'b' ? 1 : 0),
  });
  const sa = score(ha, hb);
  const sb = score(hb, ha);
  const cmp = sa.triple - sb.triple || sa.balance - sb.balance || sa.alt - sb.alt;
  return cmp <= 0 ? a : b;
}

/** Назначить цвета паре (если у модуля есть стороны) и учесть их в истории; возвращает userId белого */
function assignColours(players: number[], mod: GameModule | undefined, hist: Map<number, ColourHist>): number | null {
  if (!hasSides(mod) || players.length !== 2) return null;
  const white = pickWhite(players[0], players[1], hist);
  const black = players[0] === white ? players[1] : players[0];
  recordColour(hist, white, 'w');
  recordColour(hist, black, 'b');
  return white;
}

// ==================== ШВЕЙЦАРКА 1-на-1 ====================

/**
 * Жеребьёвка швейцарки: пары внутри групп по очкам (верхняя половина против нижней,
 * «в свернутом порядке»), без повторов прошлых встреч; для нечётной группы нижний игрок
 * «спускается» — встречается с верхним следующей группы. Перебор с возвратом ограничен,
 * если без повторов никак — повторная встреча.
 * При нечётном числе игроков бай получает нижний в таблице, у кого его ещё не было.
 */
function pairSwiss(
  order: number[],
  pointsOf: Map<number, number>,
  prev: Set<string>,
  hadBye: Set<number>,
): { tables: Array<[number, number]>; bye: number | null } {
  let pool = [...order];
  let bye: number | null = null;
  if (pool.length % 2 === 1) {
    bye = [...pool].reverse().find(uid => !hadBye.has(uid)) ?? pool[pool.length - 1];
    pool = pool.filter(uid => uid !== bye);
  }
  const n = pool.length;
  if (n === 0) return { tables: [], bye };

  // Группы по очкам (order уже отсортирован по таблице): [начало, конец) в pool
  const groups: Array<[number, number]> = [];
  for (let i = 0; i < n; i++) {
    const g = groups[groups.length - 1];
    if (g && pointsOf.get(pool[g[0]]) === pointsOf.get(pool[i])) g[1] = i + 1;
    else groups.push([i, i + 1]);
  }
  const groupIdx = new Array<number>(n).fill(0);
  groups.forEach((g, gi) => { for (let i = g[0]; i < g[1]; i++) groupIdx[i] = gi; });

  /** Кандидаты для игрока ai: без повторов, своя группа, «свёрнутый» соперник, ближе в таблице */
  const candidates = (ai: number): number[] => {
    const [gs, ge] = groups[groupIdx[ai]];
    const h = Math.floor((ge - gs) / 2);
    const rel = ai - gs;
    const fold = rel < h ? gs + h + rel : gs + (rel - h);
    const scored: Array<{ bi: number; repeat: number; diff: number; fold: number; dist: number }> = [];
    for (let bi = 0; bi < n; bi++) {
      if (bi === ai) continue;
      scored.push({
        bi,
        repeat: prev.has(pairKey(pool[ai], pool[bi])) ? 1 : 0,
        diff: Math.abs((pointsOf.get(pool[ai]) ?? 0) - (pointsOf.get(pool[bi]) ?? 0)),
        fold: bi === fold ? 0 : 1,
        dist: Math.abs(bi - ai),
      });
    }
    scored.sort((x, y) => x.repeat - y.repeat || x.diff - y.diff || x.fold - y.fold || x.dist - y.dist);
    return scored.map(s => s.bi);
  };

  const paired = new Array<number>(n).fill(-1);
  let steps = 0;
  const STEP_LIMIT = 20000;
  /** Общий перебор с возвратом; forbidRepeats — повторные встречи не рассматривать вовсе */
  const search = (opts: { forbidRepeats: boolean; forbidden?: Set<string>; collect?: number; stepLimit?: number }): number[][] => {
    const found: number[][] = [];
    paired.fill(-1);
    steps = 0;
    const dfs = (): boolean => { // true — перебор можно прекращать
      const ai = paired.indexOf(-1);
      if (ai < 0) {
        found.push([...paired]);
        return (opts.collect ?? 1) <= found.length;
      }
      if (++steps > (opts.stepLimit ?? STEP_LIMIT)) return true;
      for (const bi of candidates(ai)) {
        if (paired[bi] !== -1) continue;
        const key = pairKey(pool[ai], pool[bi]);
        if (opts.forbidden?.has(key) || (opts.forbidRepeats && prev.has(key))) continue;
        paired[ai] = bi;
        paired[bi] = ai;
        const stop = dfs();
        paired[ai] = -1;
        paired[bi] = -1;
        if (stop) return true;
      }
      return false;
    };
    dfs();
    return found;
  };

  // 1) Строго без повторов — полный перебор в порядке предпочтения (своя группа, «свёрнутый» соперник).
  //    Из найденных берём первый вариант, после которого и следующий тур сможет пройти без повторов
  //    (иначе у малого числа игроков «неигравшие» пары могут распасться на треугольники).
  const clean = search({ forbidRepeats: true, collect: 64 });
  let chosen: number[] | undefined = clean[0];
  for (const m of clean) {
    const after = new Set(prev);
    for (let i = 0; i < n; i++) if (m[i] > i) after.add(pairKey(pool[i], pool[m[i]]));
    if (search({ forbidRepeats: true, forbidden: after, stepLimit: 4000 }).length > 0) { chosen = m; break; }
  }
  // 2) Без повторов никак — повторная встреча допустима (первый полный перебор без ограничений)
  if (!chosen) chosen = search({ forbidRepeats: false })[0];
  // 3) Крайний случай (перебор упёрся в лимит): жадно по порядку таблицы
  if (!chosen) {
    paired.fill(-1);
    for (let ai = 0; ai < n; ai++) {
      if (paired[ai] !== -1) continue;
      const bi = candidates(ai).find(c => paired[c] === -1) ?? -1;
      if (bi < 0) break;
      paired[ai] = bi;
      paired[bi] = ai;
    }
  } else {
    for (let i = 0; i < n; i++) paired[i] = chosen[i];
  }
  const tables: Array<[number, number]> = [];
  for (let i = 0; i < n; i++) {
    if (paired[i] > i) tables.push([pool[i], pool[paired[i]]]);
    else if (paired[i] === -1) tables.push([pool[i], pool[i]]); // не должно случаться: защитный паритет
  }
  return { tables: tables.filter(([a, b]) => a !== b), bye };
}

// ==================== СЕТКА НА ВЫЛЕТ 1-на-1 (посев по рейтингу) ====================

interface BracketStored {
  size: number;
  seeds: Array<{ userId: number; seed: number }>;
  slots: Array<number | null>; // номер сида в каждом слоте первого тура (null — бай)
}

/** Классический порядок посева: 1-й вверху, 2-й внизу и т.д. (для восьми: 1–8, 4–5, 2–7, 3–6) */
function bracketOrder(size: number): number[] {
  if (size <= 2) return [1, 2];
  const half = bracketOrder(size / 2);
  const out: number[] = [];
  for (const s of half) out.push(s, size + 1 - s);
  return out;
}

function nextPowerOfTwo(n: number): number {
  let p = 1;
  while (p < n) p *= 2;
  return p;
}

function buildBracket(order: number[]): BracketStored {
  const size = nextPowerOfTwo(Math.max(2, order.length));
  const positions = bracketOrder(size);
  const slots = positions.map(seed => (seed <= order.length ? seed : null));
  const seeds = order.map((userId, i) => ({ userId, seed: i + 1 }));
  return { size, seeds, slots };
}

function roundCountOf(size: number): number {
  return Math.round(Math.log2(size));
}

/** Победители стола (place = 1); если результата нет — все игроки стола */
function tableWinners(tableId: number): number[] {
  const winners = db.prepare('SELECT user_id FROM tournament_table_players WHERE table_id = ? AND place = 1 ORDER BY rowid')
    .all(tableId) as Array<{ user_id: number }>;
  if (winners.length) return winners.map(w => w.user_id);
  return (db.prepare('SELECT user_id FROM tournament_table_players WHERE table_id = ? ORDER BY rowid')
    .all(tableId) as Array<{ user_id: number }>).map(w => w.user_id);
}

function tablePlayers(tableId: number): TablePlayerRow[] {
  return db.prepare(`
    SELECT ttp.user_id, u.nickname, ttp.place, ttp.points, ttp.side, ttp.draw
    FROM tournament_table_players ttp
    JOIN users u ON u.id = ttp.user_id
    WHERE ttp.table_id = ?
    ORDER BY ttp.rowid
  `).all(tableId) as TablePlayerRow[];
}

/** Итог партии двумя знаками с точки зрения первого игрока списка («1–0», «0–1», «½–½»), иначе null */
export function scoreTextFor(players: TablePlayerRow[]): string | null {
  if (players.length === 1) return 'бай';
  if (players.length !== 2) return null;
  const [a, b] = players;
  if (a.draw === 1 && b.draw === 1) return '½–½';
  if (a.place === 1 && b.place !== 1) return '1–0';
  if (b.place === 1 && a.place !== 1) return '0–1';
  return null;
}

/** Игроки стола в порядке «первый — второй» (для сторон — белые, чёрные) */
function orderedTablePlayers(tableId: number, whiteUserId: number | null): TablePlayerRow[] {
  const players = tablePlayers(tableId);
  if (whiteUserId != null && players.length === 2) {
    const white = players.find(p => p.user_id === whiteUserId);
    const black = players.find(p => p.user_id !== whiteUserId);
    if (white && black) return [white, black];
  }
  return players;
}

// ==================== ПЛАН ТУРА ====================

type RoundItem =
  | { kind: 'match'; players: number[]; whiteUserId: number | null }
  | { kind: 'bye'; userId: number };

function bracketPlan(t: any, mod: GameModule, roundNumber: number): RoundItem[] {
  let stored: BracketStored | null = null;
  try { stored = t.bracket_json ? JSON.parse(t.bracket_json) : null; } catch { stored = null; }
  if (!stored) return [];
  const hist = colourHistory(t.id);
  const plan: RoundItem[] = [];
  const count = stored.size / 2 ** roundNumber;
  const prevRoundId = roundNumber > 1
    ? (db.prepare('SELECT id FROM tournament_rounds WHERE tournament_id = ? AND round_number = ?')
      .get(t.id, roundNumber - 1) as any)?.id
    : null;
  const feeder = (tableNumber: number): number | null => {
    if (!prevRoundId) return null;
    const tbl = db.prepare('SELECT id FROM tournament_tables WHERE round_id = ? AND table_number = ?')
      .get(prevRoundId, tableNumber) as any;
    return tbl ? tableWinners(tbl.id)[0] ?? null : null;
  };

  for (let k = 0; k < count; k++) {
    let a: number | null;
    let b: number | null;
    if (roundNumber === 1) {
      const seedOf = (slot: number | null) => (slot == null ? null : stored!.seeds[slot - 1]?.userId ?? null);
      a = seedOf(stored.slots[2 * k]);
      b = seedOf(stored.slots[2 * k + 1]);
    } else {
      // Победители соседних пар встречаются: матч k питают матчи 2k+1 и 2k+2 предыдущего тура
      a = feeder(2 * k + 1);
      b = feeder(2 * k + 2);
    }
    if (a != null && b != null) {
      plan.push({ kind: 'match', players: [a, b], whiteUserId: assignColours([a, b], mod, hist) });
    } else {
      const solo = a ?? b;
      if (solo != null) plan.push({ kind: 'bye', userId: solo });
    }
  }
  return plan;
}

function planRound(t: any, mod: GameModule, roundNumber: number): RoundItem[] {
  const format: TournamentFormat = t.format || 'rounds';
  const pairs = previousPairings(t.id);
  const twoPlayer = isTwoPlayer(mod);

  if (format === 'single_elim' && twoPlayer) {
    return bracketPlan(t, mod, roundNumber);
  }

  if (format === 'swiss' && twoPlayer) {
    const standings = rankedStandings(t.id, t.game_module_id);
    const pointsOf = new Map(standings.map(s => [s.user_id, s.points] as const));
    const hadBye = new Set((db.prepare(
      'SELECT user_id FROM tournament_participants WHERE tournament_id = ? AND byes > 0',
    ).all(t.id) as Array<{ user_id: number }>).map(r => r.user_id));
    const { tables, bye } = pairSwiss(standings.map(s => s.user_id), pointsOf, pairs, hadBye);
    const hist = colourHistory(t.id);
    const plan: RoundItem[] = tables.map(([a, b]) => ({ kind: 'match', players: [a, b], whiteUserId: assignColours([a, b], mod, hist) }));
    if (bye != null) plan.push({ kind: 'bye', userId: bye });
    return plan;
  }

  if (format === 'swiss') {
    // FFA-швейцарка: игроки с близкими очками играют вместе (блоки по очкам) + снижение повторов
    const order = rankedStandings(t.id, t.game_module_id).map(s => s.user_id);
    const tables = buildTables(order, mod.minPlayers, mod.maxPlayers, true);
    reduceRematches(tables, pairs);
    return tables.map(players => ({ kind: 'match', players, whiteUserId: null }) as RoundItem);
  }

  // rounds / single_elim / double_elim для настольных игр: случайная посадка, меньше повторов
  const active = getActiveParticipantIds(t.id);
  const tables = buildTables(active, mod.minPlayers, mod.maxPlayers, false);
  if (format !== 'rounds' || twoPlayer) reduceRematches(tables, pairs);
  const hist = colourHistory(t.id);
  return tables.map(players => ({
    kind: 'match',
    players,
    whiteUserId: twoPlayer ? assignColours(players, mod, hist) : null,
  }) as RoundItem);
}

// ==================== ПЕРЕСАДКА ИГРОКОВ ====================

interface SeatMove {
  userId: number;
  roomId: number;
  oldRooms: number[];
}

/** Захватить игрока в комнату турнирного стола (только БД; сокеты пересаживаем после коммита) */
function seatInDb(uid: number, room: { id: number; join_code: string }, moves: SeatMove[]): void {
  const oldRooms = (db.prepare(
    'SELECT room_id FROM room_players WHERE user_id = ? AND left_at IS NULL AND room_id != ?',
  ).all(uid, room.id) as Array<{ room_id: number }>).map(r => r.room_id);
  leaveRoom(uid);
  joinRoom(uid, room.join_code, false);
  moves.push({ userId: uid, roomId: room.id, oldRooms });
}

/** Пересадить сокеты игроков в комнату нового матча и отправить им состояние комнаты */
function applySeatSockets(moves: SeatMove[], roomId: number): void {
  const io = (globalThis as any).__io;
  if (!io) return;
  const mine = moves.filter(m => m.roomId === roomId);
  if (!mine.length) return;
  for (const m of mine) {
    for (const old of m.oldRooms) io.in(`user:${m.userId}`).socketsLeave(`room:${old}`);
    io.in(`user:${m.userId}`).socketsJoin(`room:${roomId}`);
  }
  const state = getRoomPublicState(roomId);
  if (state) for (const m of mine) io.to(`user:${m.userId}`).emit('room:state', state);
}

// ==================== ТУРНИРЫ: СОЗДАНИЕ / РЕДАКТИРОВАНИЕ ====================

export function createTournament(data: {
  name: string; gameModuleId: string; roundsPlanned: number; format?: TournamentFormat; settings?: any; createdBy: number;
}) {
  const mod = gameModules.get(data.gameModuleId);
  if (!mod) throw new AppError('NOT_FOUND', 'Модуль игры не найден', 404);
  const format: TournamentFormat = data.format && FORMAT_LIVES[data.format] ? data.format : 'rounds';
  const ts = now();
  const info = db.prepare(`
    INSERT INTO tournaments (name, status, game_module_id, rounds_planned, format, settings_json, created_by, created_at)
    VALUES (?, 'draft', ?, ?, ?, ?, ?, ?)
  `).run(data.name, data.gameModuleId, data.roundsPlanned, format, JSON.stringify(normalizeSettings(data.settings)), data.createdBy, ts);
  return { id: Number(info.lastInsertRowid) };
}

export function updateTournament(id: number, data: Partial<{ name: string; roundsPlanned: number; format: TournamentFormat; settings: any }>) {
  const t = getTournament(id);
  if (!t) throw new AppError('NOT_FOUND', 'Турнир не найден', 404);
  if (t.status !== 'draft') throw new AppError('CONFLICT', 'Нельзя редактировать после старта', 409);
  const sets: string[] = []; const v: any[] = [];
  if (data.name !== undefined) { sets.push('name = ?'); v.push(data.name); }
  if (data.roundsPlanned !== undefined) { sets.push('rounds_planned = ?'); v.push(data.roundsPlanned); }
  if (data.format !== undefined && FORMAT_LIVES[data.format]) { sets.push('format = ?'); v.push(data.format); }
  if (data.settings !== undefined) { sets.push('settings_json = ?'); v.push(JSON.stringify(normalizeSettings(data.settings))); }
  if (sets.length) { v.push(id); db.prepare(`UPDATE tournaments SET ${sets.join(', ')} WHERE id = ?`).run(...v); }
}

export function addParticipant(tournamentId: number, userId: number) {
  const t = db.prepare('SELECT status FROM tournaments WHERE id = ?').get(tournamentId) as any;
  if (!t) throw new AppError('NOT_FOUND', 'Турнир не найден', 404);
  if (t.status !== 'draft') throw new AppError('CONFLICT', 'Турнир уже начался', 409);
  db.prepare(`
    INSERT INTO tournament_participants (tournament_id, user_id, joined_at)
    VALUES (?, ?, ?)
  `).run(tournamentId, userId, now());
}

export function removeParticipant(tournamentId: number, userId: number) {
  const t = db.prepare('SELECT status FROM tournaments WHERE id = ?').get(tournamentId) as any;
  if (!t) throw new AppError('NOT_FOUND', 'Турнир не найден', 404);
  if (t.status !== 'draft') throw new AppError('CONFLICT', 'Нельзя убрать после старта', 409);
  db.prepare('DELETE FROM tournament_participants WHERE tournament_id = ? AND user_id = ?')
    .run(tournamentId, userId);
}

// ==================== ЗАВЕРШЕНИЕ ТУРНИРА ====================

function finishTournament(t: any, champions: number[]): void {
  db.prepare("UPDATE tournaments SET status = 'finished', finished_at = ? WHERE id = ?")
    .run(now(), t.id);

  const format: string = t.format || 'rounds';
  if (isElimFormat(format)) {
    // Итоговые места: чемпионы — 1; затем не выбывшие, но не чемпионы (например, проигравший финал
    // при «двух жизнях») — по таблице; затем выбывшие — по раунду выбытия (кто выбыл позже, стоит выше)
    const championSet = new Set(champions);
    const others = rankedStandings(t.id, t.game_module_id, true)
      .filter(r => r.eliminated !== 1 && !championSet.has(r.user_id));
    const eliminated = (db.prepare(`
      SELECT user_id, eliminated_round FROM tournament_participants
      WHERE tournament_id = ? AND eliminated = 1
    `).all(t.id) as Array<{ user_id: number; eliminated_round: number | null }>)
      .sort((a, b) => (b.eliminated_round ?? 0) - (a.eliminated_round ?? 0) || a.user_id - b.user_id);
    let place = champions.length;
    const setPlace = (uid: number, p: number) =>
      db.prepare('UPDATE tournament_participants SET out_place = ? WHERE tournament_id = ? AND user_id = ?').run(p, t.id, uid);
    for (const uid of champions) setPlace(uid, 1);
    for (const o of others) setPlace(o.user_id, ++place);
    for (const e of eliminated) setPlace(e.user_id, ++place);
  } else {
    // rounds/swiss: места по очкам → победы → Бухгольц → Бергер
    const ranked = rankedStandings(t.id, t.game_module_id, true);
    ranked.forEach((r, i) => {
      db.prepare('UPDATE tournament_participants SET out_place = ? WHERE tournament_id = ? AND user_id = ?')
        .run(i + 1, t.id, r.user_id);
    });
  }

  const nicks = champions.map(uid => nickOf(uid));
  recordChronicleEvent({
    type: 'tournament_champion',
    title: `Чемпион турнира «${t.name}»: ${nicks.slice(0, 3).join(', ')}${nicks.length > 3 ? ` и ещё ${nicks.length - 3}` : ''}`,
    tournamentId: t.id,
    gameModuleId: t.game_module_id,
    actorUserId: champions.length === 1 ? champions[0] : null,
    payload: { champions: champions.map((uid, i) => ({ userId: uid, nickname: nicks[i] })) },
  });
  broadcastTournamentUpdate(t.id);
}

// ==================== СТАРТ И ПРОДВИЖЕНИЕ ====================

/** Есть ли в туре незавершённые столы */
function pendingTablesInRound(roundId: number): number {
  return (db.prepare("SELECT COUNT(*) as c FROM tournament_tables WHERE round_id = ? AND status != 'finished'")
    .get(roundId) as any).c;
}

export function startTournament(tournamentId: number) {
  const t = getTournament(tournamentId);
  if (!t) throw new AppError('NOT_FOUND', 'Турнир не найден', 404);
  if (t.status !== 'draft') throw new AppError('CONFLICT', 'Турнир уже запущен', 409);

  const mod = gameModules.get(t.game_module_id);
  if (!mod) throw new AppError('NOT_FOUND', 'Модуль игры не найден', 404);

  const count = (db.prepare('SELECT COUNT(*) as c FROM tournament_participants WHERE tournament_id = ?')
    .get(tournamentId) as any).c;
  if (count < mod.minPlayers) throw new AppError('VALIDATION', `Нужно минимум ${mod.minPlayers} участников`, 422);

  // Сетка на вылет 1-на-1: посев по рейтингу (все с нулём очков — порядок таблицы задаёт рейтинг)
  const bracket = (t.format === 'single_elim' && isTwoPlayer(mod))
    ? buildBracket(rankedStandings(tournamentId, t.game_module_id).map(s => s.user_id))
    : null;

  tx(() => {
    db.prepare("UPDATE tournaments SET status = 'active', started_at = ?, bracket_json = ? WHERE id = ?")
      .run(now(), bracket ? JSON.stringify(bracket) : null, tournamentId);
    db.prepare(`
      UPDATE tournament_participants SET losses = 0, eliminated = 0, out_place = NULL, eliminated_round = NULL,
        draws = 0, byes = 0
      WHERE tournament_id = ?
    `).run(tournamentId);
  });
  advanceTournament(tournamentId);
}

/**
 * Следующий тур (или завершение турнира). Вызывается автоматически после последнего стола тура
 * (autoAdvance) либо администратором (opts.forced — принудительный переход).
 */
export function advanceTournament(tournamentId: number, opts: { forced?: boolean } = {}) {
  const t = getTournament(tournamentId);
  if (!t) throw new AppError('NOT_FOUND', 'Турнир не найден', 404);
  if (t.status !== 'active') return;

  const format: TournamentFormat = t.format || 'rounds';
  const mod = gameModules.get(t.game_module_id);
  const twoPlayer = isTwoPlayer(mod);
  const nextRoundNum = t.current_round + 1;
  const active = getActiveParticipantIds(tournamentId);
  const isBracket = format === 'single_elim' && twoPlayer && !!t.bracket_json;

  const currentRound = t.current_round > 0
    ? (db.prepare('SELECT id FROM tournament_rounds WHERE tournament_id = ? AND round_number = ?')
      .get(tournamentId, t.current_round) as any)
    : null;
  const pendingCurrent = currentRound ? pendingTablesInRound(currentRound.id) : 0;

  // Принудительный переход (кнопка админа) в сетке 1-на-1 невозможен, пока не сыграны все столы тура:
  // пары следующего тура составляются из победителей текущего
  if (opts.forced && pendingCurrent > 0 && isElimFormat(format) && twoPlayer) {
    throw new AppError('CONFLICT', 'В туре ещё есть незавершённые столы: дождитесь конца партий или вынесите судейское решение', 409);
  }

  // --- Условия завершения ---
  if (active.length <= 1) {
    finishTournament(t, active);
    return;
  }

  if (isBracket) {
    // Сетка завершена, когда сыгран финал — единственный стол последнего тура
    const finalRound = roundCountOf(JSON.parse(t.bracket_json).size);
    if (currentRound && t.current_round >= finalRound) {
      const finalTable = db.prepare('SELECT * FROM tournament_tables WHERE round_id = ? AND table_number = 1')
        .get(currentRound.id) as any;
      if (finalTable && finalTable.status === 'finished') {
        finishTournament(t, tableWinners(finalTable.id));
        return;
      }
    }
  } else if (isElimFormat(format)) {
    // Последний сыгранный тур был финальным столом (один стол) — чемпион(ы) определены результатами
    if (currentRound && t.current_round > 0 && pendingCurrent === 0) {
      const tables = db.prepare('SELECT * FROM tournament_tables WHERE round_id = ?').all(currentRound.id) as any[];
      if (tables.length === 1 && tables[0].status === 'finished') {
        if (format === 'double_elim' && twoPlayer) {
          // «Две жизни» без сетки проигравших: единственный стол — финал, только если за ним сидели
          // все оставшиеся и жизней у них поровну. Иначе играем дальше (у кого-то жизнь в запасе) —
          // так турнир из двух игроков не может зациклиться
          const atTable = new Set(tablePlayers(tables[0].id).map(p => p.user_id));
          const allAtTable = active.length >= 2 && active.every(uid => atTable.has(uid));
          const losses = (db.prepare(`
            SELECT losses FROM tournament_participants
            WHERE tournament_id = ? AND user_id IN (${active.map(() => '?').join(',')})
          `).all(t.id, ...active) as Array<{ losses: number }>).map(r => r.losses);
          const sameLives = losses.length > 0 && losses.every(l => l === losses[0]);
          if (allAtTable && sameLives) {
            finishTournament(t, tableWinners(tables[0].id));
            return;
          }
        } else {
          finishTournament(t, tableWinners(tables[0].id));
          return;
        }
      }
    }
  }

  if (!mod) throw new AppError('NOT_FOUND', 'Модуль игры не найден', 404);

  // Для сетки 1-на-1 число туров задаёт размер сетки (финал обязан быть сыгран), а не rounds_planned
  if (!isBracket && (nextRoundNum > t.rounds_planned || active.length < mod.minPlayers)) {
    // Финал по очкам (rounds/swiss) либо не осталось достаточного числа игроков
    const top = rankedStandings(tournamentId, t.game_module_id)[0];
    const isScoreFinal = format === 'rounds' || format === 'swiss';
    finishTournament(t, isScoreFinal && top ? [top.user_id] : active.slice(0, 1));
    return;
  }

  const plan = planRound(t, mod, nextRoundNum);
  if (plan.length === 0) {
    const top = rankedStandings(tournamentId, t.game_module_id)[0];
    finishTournament(t, top ? [top.user_id] : active.slice(0, 1));
    return;
  }
  createRound(t, mod, nextRoundNum, plan);

  recordChronicleEvent({
    type: 'tournament_round',
    title: `Турнир «${t.name}»: раунд ${nextRoundNum} начался`,
    tournamentId,
    gameModuleId: t.game_module_id,
    payload: {
      roundNumber: nextRoundNum,
      tables: plan.filter(p => p.kind === 'match').length,
      byes: plan.filter(p => p.kind === 'bye').map(p => nickOf(p.userId)),
    },
  });

  broadcastTournamentUpdate(tournamentId);
  broadcastRoomsForTournament(tournamentId);
}

/** Создать тур по плану: столы-комнаты, пересадка игроков (БД + сокеты), старт партий; байи — сразу завершённые столы */
function createRound(t: any, mod: GameModule, roundNumber: number, plan: RoundItem[]): void {
  const tournamentId = t.id;
  const settings = gameSettingsOf(t);
  const moves: SeatMove[] = [];
  const roomIds: number[] = [];

  tx(() => {
    const rInfo = db.prepare(`
      INSERT INTO tournament_rounds (tournament_id, round_number, status, started_at)
      VALUES (?, ?, 'playing', ?)
    `).run(tournamentId, roundNumber, now());
    const roundId = Number(rInfo.lastInsertRowid);

    plan.forEach((item, idx) => {
      const tableNumber = idx + 1;
      if (item.kind === 'bye') {
        // Бай: игрок пропускает тур и получает очки как за победу; стол с одним игроком — сразу завершён
        const tblInfo = db.prepare(`
          INSERT INTO tournament_tables (round_id, room_id, table_number, status)
          VALUES (?, NULL, ?, 'finished')
        `).run(roundId, tableNumber);
        const tableId = Number(tblInfo.lastInsertRowid);
        db.prepare('INSERT INTO tournament_table_players (table_id, user_id, place, points) VALUES (?, ?, 1, ?)')
          .run(tableId, item.userId, winPointsOf(mod));
        db.prepare(`
          UPDATE tournament_participants
          SET points = points + ?, wins = wins + 1, byes = byes + 1
          WHERE tournament_id = ? AND user_id = ?
        `).run(winPointsOf(mod), tournamentId, item.userId);
        return;
      }
      const roomSettings: Record<string, any> = { ...settings, tournamentId, roundNumber, tableNumber };
      if (item.whiteUserId != null) roomSettings.whiteUserId = item.whiteUserId;
      const room = createRoom(t.game_module_id, roomSettings, t.created_by);

      const tblInfo = db.prepare(`
        INSERT INTO tournament_tables (round_id, room_id, table_number, status, white_user_id, sides_json)
        VALUES (?, ?, ?, 'playing', ?, ?)
      `).run(roundId, room.id, tableNumber, item.whiteUserId,
        item.whiteUserId != null ? appendSidesLog(null, item.whiteUserId, item.players.find(uid => uid !== item.whiteUserId)!) : null);
      const tableId = Number(tblInfo.lastInsertRowid);

      for (const uid of item.players) {
        seatInDb(uid, room, moves);
        const side = item.whiteUserId == null ? null : (uid === item.whiteUserId ? 'w' : 'b');
        db.prepare('INSERT INTO tournament_table_players (table_id, user_id, side) VALUES (?, ?, ?)')
          .run(tableId, uid, side);
      }
      roomIds.push(room.id);
    });

    db.prepare('UPDATE tournaments SET current_round = ? WHERE id = ?').run(roundNumber, tournamentId);
  });

  // Пересадка сокетов и старт партий — после фиксации транзакции
  for (const roomId of roomIds) applySeatSockets(moves, roomId);
  for (const roomId of roomIds) {
    try {
      startMatch(roomId);
    } catch (e) { console.error('[tournament] startMatch failed for room', roomId, e); }
  }
}

/** Тай-брейк (Армагеддон) или переигровка после ничьей: тот же стол, новая комната, цвета меняются */
function startRematch(tableId: number): void {
  const tbl = db.prepare('SELECT * FROM tournament_tables WHERE id = ?').get(tableId) as any;
  if (!tbl || tbl.status !== 'playing') return;
  const round = db.prepare('SELECT * FROM tournament_rounds WHERE id = ?').get(tbl.round_id) as any;
  const tournament = round ? getTournament(round.tournament_id) : null;
  if (!round || !tournament || tournament.status !== 'active') return;
  const mod = gameModules.get(tournament.game_module_id);
  const players = db.prepare('SELECT user_id, side FROM tournament_table_players WHERE table_id = ? ORDER BY rowid')
    .all(tableId) as Array<{ user_id: number; side: 'w' | 'b' | null }>;
  if (!mod || players.length < 2) {
    db.prepare("UPDATE tournament_tables SET status = 'finished' WHERE id = ?").run(tableId);
    return;
  }

  // Цвета — наоборот: белыми играет тот, кто был чёрными в ничьей
  let whiteUserId: number | null = null;
  if (hasSides(mod)) {
    const blacks = players.filter(p => p.side === 'b');
    const whites = players.filter(p => p.side === 'w');
    if (blacks.length === 1) whiteUserId = blacks[0].user_id;
    else if (whites.length === 1) whiteUserId = players.find(p => p.side !== 'w')?.user_id ?? null;
    if (whiteUserId == null) whiteUserId = pickWhite(players[0].user_id, players[1].user_id, colourHistory(tournament.id));
  }
  const tiebreak = rematchKind(tournament, mod) === 'tiebreak';
  const settings: Record<string, any> = {
    ...gameSettingsOf(tournament),
    tournamentId: tournament.id,
    roundNumber: round.round_number,
    tableNumber: tbl.table_number,
    ...(tiebreak ? { tiebreak: true } : {}),
    ...(whiteUserId != null ? { whiteUserId } : {}),
  };

  const moves: SeatMove[] = [];
  let newRoomId: number = tbl.room_id;
  tx(() => {
    const room = createRoom(tournament.game_module_id, settings, tournament.created_by);
    newRoomId = room.id;
    const otherUserId = players.find(p => p.user_id !== whiteUserId)?.user_id ?? 0;
    db.prepare(`
      UPDATE tournament_tables
      SET room_id = ?, rematch_count = rematch_count + 1, white_user_id = ?,
          sides_json = COALESCE(?, sides_json)
      WHERE id = ?
    `).run(room.id, whiteUserId,
      whiteUserId != null ? appendSidesLog(tbl.sides_json, whiteUserId, otherUserId) : null, tableId);
    for (const p of players) {
      seatInDb(p.user_id, room, moves);
      db.prepare('UPDATE tournament_table_players SET side = ? WHERE table_id = ? AND user_id = ?')
        .run(whiteUserId == null ? null : (p.user_id === whiteUserId ? 'w' : 'b'), tableId, p.user_id);
    }
  });
  applySeatSockets(moves, newRoomId);
  try {
    startMatch(newRoomId);
  } catch (e) { console.error('[tournament] startMatch failed for tie-break room', newRoomId, e); }
  // ТВ следит за столом: если старая комната была «на ТВ» (в т.ч. до закрытия судейским
  // решением), тай-брейк показываем там же
  try {
    const oldRoom = getRoomById(tbl.room_id);
    if (oldRoom?.is_active === 1 || takeActiveClosedRoom(tbl.room_id)) {
      setActiveRoom(newRoomId);
      (globalThis as any).__io?.emit('tv:active-changed', { roomId: newRoomId });
    }
  } catch (e) { console.error('[tournament] tv follow failed', e); }
  broadcastTournamentUpdate(tournament.id);
}

// ==================== ЗАПИСЬ РЕЗУЛЬТАТА СТОЛА ====================

/**
 * Записать итог партии турнирного стола: очки/ничьи/поражения, выбывание, стороны, хроника.
 * Возвращает действие, которое нужно выполнить после того, как комната партии перестанет
 * быть активной (переигровка на том же столе или переход к следующему туру).
 */
export function recordTableResult(tbl: any, results: MatchResult[], opts: { adjudicated?: boolean } = {}): TableOutcome {
  const round = db.prepare('SELECT * FROM tournament_rounds WHERE id = ?').get(tbl.round_id) as any;
  const none: TableOutcome = { tournamentId: round?.tournament_id ?? 0, tableId: tbl.id, action: 'none' };
  if (!round) return none;
  const tournament = getTournament(round.tournament_id);
  if (!tournament) return none;
  const tournamentId = round.tournament_id;

  const format: string = tournament.format || 'rounds';
  const lives = FORMAT_LIVES[format] ?? 999;
  const isElim = lives < 999;
  const mod = gameModules.get(tournament.game_module_id);
  const twoPlayer = isTwoPlayer(mod);
  const whiteUserId: number | null = tbl.white_user_id ?? null;
  // Ничья — только в двухместном столе, когда она объявлена обоим
  const tableDraw = results.length === 2 && results.every(r => r.draw === true);
  let rematch: 'tiebreak' | 'replay' | null = null;

  tx(() => {
    for (const r of results) {
      const draw = tableDraw;
      const place = draw ? 1 : r.place;
      const pts = tournamentPoints(mod, r, tableDraw);
      // Сторону фиксируем только у модулей со сторонами (шахматы отдают её в stats.color)
      const color = hasSides(mod) ? r.stats?.color : undefined;
      const side: 'w' | 'b' | null = color === 'w' || color === 'b'
        ? color
        : (whiteUserId != null && twoPlayer ? (r.userId === whiteUserId ? 'w' : 'b') : null);
      db.prepare(`
        UPDATE tournament_table_players SET place = ?, points = ?, draw = ?, side = COALESCE(?, side)
        WHERE table_id = ? AND user_id = ?
      `).run(place, pts, draw ? 1 : 0, side, tbl.id, r.userId);

      db.prepare(`
        UPDATE tournament_participants
        SET points = points + ?,
            wins = wins + ?,
            total_score = total_score + ?,
            losses = losses + ?,
            draws = draws + ?
        WHERE tournament_id = ? AND user_id = ?
      `).run(pts, place === 1 && !draw ? 1 : 0, r.score || 0, place === 1 ? 0 : 1, draw ? 1 : 0, tournamentId, r.userId);

      // Сетка на выбывание: игрок потерял жизнь; если жизней больше нет — выбыл
      if (isElim && place !== 1) {
        const p = db.prepare(
          'SELECT losses FROM tournament_participants WHERE tournament_id = ? AND user_id = ?',
        ).get(tournamentId, r.userId) as { losses: number } | undefined;
        if (p && p.losses >= lives) {
          db.prepare(`
            UPDATE tournament_participants
            SET eliminated = 1, eliminated_round = ?
            WHERE tournament_id = ? AND user_id = ?
          `).run(round.round_number, tournamentId, r.userId);
        }
      }
    }

    if (tableDraw && isElim && twoPlayer) {
      // Ничья в сетке 1-на-1 и модуль с tiebreakRematch (шахматы): стол не закрываем — та же пара
      // играет тай-брейк (Армагеддон) в новой комнате. Без tiebreakRematch: в single_elim нужна
      // решающая партия — переигровка; в double_elim ничья — только очки, жизней не теряет никто
      const kind = rematchKind(tournament, mod);
      if (kind === 'tiebreak' || format === 'single_elim') rematch = kind;
    }

    if (!rematch) {
      db.prepare("UPDATE tournament_tables SET status = 'finished' WHERE id = ?").run(tbl.id);
    }

    if (pendingTablesInRound(tbl.round_id) === 0) {
      db.prepare("UPDATE tournament_rounds SET status = 'finished', finished_at = ? WHERE id = ?")
        .run(now(), tbl.round_id);
    }
  });

  // Хроника: каждая завершённая партия двухместного стола
  const players = orderedTablePlayers(tbl.id, whiteUserId);
  if (players.length === 2) {
    const scoreText = scoreTextFor(players) ?? '–';
    const soleWinner = players.filter(p => p.place === 1 && p.draw !== 1);
    recordChronicleEvent({
      type: 'tournament_game',
      title: `Турнир «${tournament.name}», тур ${round.round_number}, стол ${tbl.table_number}: `
        + `${players[0].nickname} ${scoreText} ${players[1].nickname}`,
      tournamentId,
      gameModuleId: tournament.game_module_id,
      roomId: tbl.room_id ?? null,
      actorUserId: soleWinner.length === 1 ? soleWinner[0].user_id : null,
      payload: {
        roundNumber: round.round_number,
        tableNumber: tbl.table_number,
        tableId: tbl.id,
        scoreText,
        adjudicated: opts.adjudicated === true,
        rematch,
        players: players.map(p => ({
          userId: p.user_id, nickname: p.nickname, place: p.place, draw: p.draw === 1, side: p.side,
        })),
      },
    });
  }
  const winnerResult = tableDraw ? undefined : results.find(r => r.place === 1);
  if (opts.adjudicated) {
    const verdict = tableDraw ? 'ничья' : `победа ${nickOf(winnerResult?.userId ?? 0)}`;
    recordChronicleEvent({
      type: 'tournament_adjudication',
      title: `Судейское решение: турнир «${tournament.name}», тур ${round.round_number}, `
        + `стол ${tbl.table_number} — ${verdict}`,
      tournamentId,
      gameModuleId: tournament.game_module_id,
      roomId: tbl.room_id ?? null,
      actorUserId: winnerResult?.userId ?? null,
      payload: { roundNumber: round.round_number, tableNumber: tbl.table_number, tableId: tbl.id, draw: tableDraw },
    });
  }
  if (rematch) {
    recordChronicleEvent({
      type: 'tournament_tiebreak',
      title: `Турнир «${tournament.name}», тур ${round.round_number}, стол ${tbl.table_number}: ничья — `
        + (rematch === 'tiebreak' ? 'тай-брейк (Армагеддон)' : 'переигровка'),
      tournamentId,
      gameModuleId: tournament.game_module_id,
      payload: {
        roundNumber: round.round_number, tableNumber: tbl.table_number, tableId: tbl.id, kind: rematch,
      },
    });
  }

  if (rematch) return { tournamentId, tableId: tbl.id, action: 'rematch' };
  const roundIsCurrent = (getTournament(tournamentId)?.current_round ?? 0) === round.round_number;
  if (pendingTablesInRound(tbl.round_id) === 0 && roundIsCurrent && tournament.status === 'active') {
    return { tournamentId, tableId: tbl.id, action: 'round-done' };
  }
  return none;
}

/** Продолжить турнир после записи результата: переигровка либо следующий тур (автоматически или по кнопке) */
export function continueAfterTable(outcome: TableOutcome): void {
  if (outcome.action === 'rematch') {
    startRematch(outcome.tableId);
    return;
  }
  if (outcome.action !== 'round-done') return;
  const t = getTournament(outcome.tournamentId);
  if (!t || t.status !== 'active') return;
  if (autoAdvanceOf(t)) {
    advanceTournament(outcome.tournamentId);
  } else {
    // Тур сыгран — ждём кнопку «Следующий тур» администратора
    broadcastTournamentUpdate(outcome.tournamentId);
  }
}

/**
 * Судейское решение по столу: победитель или ничья. Закрывает идущую партию, записывает результат
 * как при обычном окончании игры (без рейтинга и наград — партия не доиграна) и продолжает турнир.
 */
export function adjudicateTable(
  tournamentId: number,
  tableId: number,
  input: { winnerUserId?: number; draw?: boolean },
): { tableId: number; action: TableOutcome['action'] } {
  const t = getTournament(tournamentId);
  if (!t) throw new AppError('NOT_FOUND', 'Турнир не найден', 404);
  const tbl = db.prepare('SELECT * FROM tournament_tables WHERE id = ?').get(tableId) as any;
  const round = tbl ? db.prepare('SELECT * FROM tournament_rounds WHERE id = ?').get(tbl.round_id) as any : null;
  if (!tbl || !round || round.tournament_id !== tournamentId) {
    throw new AppError('NOT_FOUND', 'Стол не найден', 404);
  }
  if (tbl.status === 'finished') throw new AppError('CONFLICT', 'Стол уже завершён', 409);
  const players = db.prepare('SELECT user_id, side FROM tournament_table_players WHERE table_id = ? ORDER BY rowid')
    .all(tableId) as Array<{ user_id: number; side: 'w' | 'b' | null }>;
  if (!players.length) throw new AppError('CONFLICT', 'За столом нет игроков', 409);
  if (input.winnerUserId != null && !players.some(p => p.user_id === input.winnerUserId)) {
    throw new AppError('VALIDATION', 'Победитель должен быть игроком этого стола', 422);
  }

  const draw = input.draw === true;
  const results: MatchResult[] = players.map(p => {
    const win = !draw && p.user_id === input.winnerUserId;
    return {
      userId: p.user_id,
      place: win || draw ? 1 : 2,
      score: draw ? 0.5 : win ? 1 : 0,
      draw,
      stats: { color: p.side ?? undefined, result: 'adjudication' },
    };
  });

  // Ещё идущая партия — закрываем комнату (стол остаётся за турниром)
  const room = tbl.room_id ? getRoomById(tbl.room_id) : null;
  if (room && (room.status === 'playing' || room.status === 'lobby')) {
    closeRoom(room.id, 'tournament_adjudication');
    const io = (globalThis as any).__io;
    if (io) io.to(`room:${room.id}`).emit('room:closed', { reason: 'tournament_adjudication' });
    // Недоигранный матч в истории — завершён решением судьи
    const m = db.prepare('SELECT id FROM matches WHERE room_id = ? AND finished_at IS NULL ORDER BY id DESC LIMIT 1')
      .get(room.id) as { id: number } | undefined;
    if (m) {
      db.prepare('UPDATE matches SET finished_at = ?, result_json = ? WHERE id = ?')
        .run(now(), JSON.stringify(results), m.id);
      for (const r of results) {
        db.prepare('UPDATE match_players SET place = ?, score = ?, stats_json = ? WHERE match_id = ? AND user_id = ?')
          .run(r.place, r.score ?? 0, JSON.stringify(r.stats || {}), m.id, r.userId);
      }
    }
  }

  const outcome = recordTableResult(tbl, results, { adjudicated: true });
  continueAfterTable(outcome);
  return { tableId, action: outcome.action };
}

export function cancelTournament(tournamentId: number, _reason: string) {
  const t = getTournament(tournamentId);
  if (!t) throw new AppError('NOT_FOUND', 'Турнир не найден', 404);
  if (t.status === 'finished') throw new AppError('CONFLICT', 'Уже завершён', 409);

  const activeTables = db.prepare(`
    SELECT tt.room_id FROM tournament_tables tt
    JOIN tournament_rounds tr ON tr.id = tt.round_id
    WHERE tr.tournament_id = ? AND tt.status != 'finished'
  `).all(tournamentId) as any[];
  for (const tb of activeTables) {
    if (tb.room_id) closeRoom(tb.room_id, 'tournament_cancelled');
  }
  db.prepare("UPDATE tournaments SET status = 'cancelled', finished_at = ? WHERE id = ?")
    .run(now(), tournamentId);
  broadcastTournamentUpdate(tournamentId);
}

// ==================== ДЕТАЛИ ТУРНИРА ====================

/**
 * Сетка на вылет 1-на-1 для отображения. Матчи = столы туров; матч k тура r питают матчи
 * 2k−1 и 2k предыдущего тура (players[0] — из матча 2k−1). Матчи туров, которые ещё не начались,
 * отдаются с tableId: null и уже известными игроками.
 */
function buildBracketView(t: any, tablesByRound: Map<number, Map<number, any>>): any | null {
  let stored: BracketStored | null = null;
  try { stored = t.bracket_json ? JSON.parse(t.bracket_json) : null; } catch { stored = null; }
  if (!stored) return null;
  const br = stored;
  const winnerOf = (tableId: number): number | null => {
    // Победитель — единственный игрок с 1-м местом БЕЗ флага ничьей. При ничьей оба
    // на 1-м месте, а кто проходит дальше, решает тай-брейк/переигровка на этом же столе —
    // до её конца победителя нет, иначе сетка показывает в следующем туре случайного игрока.
    const winners = tablePlayers(tableId).filter(p => p.place === 1 && p.draw !== 1);
    return winners.length === 1 ? winners[0].user_id : null;
  };
  const matches: any[] = [];
  for (let r = 1; r <= roundCountOf(br.size); r++) {
    const count = br.size / 2 ** r;
    for (let k = 1; k <= count; k++) {
      const tbl = tablesByRound.get(r)?.get(k);
      if (tbl) {
        const players = tablePlayers(tbl.id);
        matches.push({
          roundNumber: r, tableNumber: k, tableId: tbl.id,
          players: [players[0]?.user_id ?? null, players[1]?.user_id ?? null],
          winnerUserId: winnerOf(tbl.id),
          scoreText: scoreTextFor(orderedTablePlayers(tbl.id, tbl.white_user_id)),
        });
      } else {
        let a: number | null = null;
        let b: number | null = null;
        if (r === 1) {
          const seedUser = (slot: number | null) => (slot == null ? null : br.seeds[slot - 1]?.userId ?? null);
          a = seedUser(br.slots[2 * (k - 1)]);
          b = seedUser(br.slots[2 * (k - 1) + 1]);
        } else {
          const prevA = tablesByRound.get(r - 1)?.get(2 * (k - 1) + 1);
          const prevB = tablesByRound.get(r - 1)?.get(2 * (k - 1) + 2);
          a = prevA ? winnerOf(prevA.id) : null;
          b = prevB ? winnerOf(prevB.id) : null;
        }
        matches.push({ roundNumber: r, tableNumber: k, tableId: null, players: [a, b], winnerUserId: null, scoreText: null });
      }
    }
  }
  return { size: br.size, seeds: br.seeds, matches };
}

export function getTournamentDetails(id: number, viewerId?: number) {
  const t = getTournament(id);
  if (!t) return null;
  const mod = gameModules.get(t.game_module_id);
  const format: TournamentFormat = t.format || 'rounds';
  const lives = FORMAT_LIVES[format];
  const tb = computeTiebreaks(id);

  // Белые/чёрные по всем партиям турнира (журнал цветов столов)
  const colours = colourHistory(id);
  const whiteCount = (uid: number) => colours.get(uid)?.whites ?? 0;
  const blackCount = (uid: number) => colours.get(uid)?.blacks ?? 0;

  type ParticipantRow = StandingRow & {
    nickname: string; losses: number; draws: number; byes: number; out_place: number | null; user_rating: number | null;
  };
  const participantRows = db.prepare(`
    SELECT tp.user_id, tp.points, tp.wins, tp.total_score, tp.losses, tp.draws, tp.byes, tp.eliminated, tp.out_place,
           u.nickname, ps.rating as user_rating
    FROM tournament_participants tp
    JOIN users u ON u.id = tp.user_id
    LEFT JOIN profile_stats ps ON ps.user_id = tp.user_id AND ps.game_module_id = ?
    WHERE tp.tournament_id = ?
  `).all(t.game_module_id, id) as ParticipantRow[];
  participantRows.sort((a, b) => (a.eliminated - b.eliminated) || compareStandings(a, b, tb));

  const participants = participantRows.map((p, idx) => {
    const tbs = tb.get(p.user_id) ?? { buchholz: 0, berger: 0 };
    return {
      userId: p.user_id, nickname: p.nickname,
      points: p.points, wins: p.wins, totalScore: p.total_score,
      rating: p.user_rating ?? null,
      losses: p.losses ?? 0,
      draws: p.draws ?? 0,
      byes: p.byes ?? 0,
      tiebreaks: { buchholz: tbs.buchholz, berger: tbs.berger },
      whiteCount: whiteCount(p.user_id),
      blackCount: blackCount(p.user_id),
      eliminated: p.eliminated === 1,
      outPlace: p.out_place ?? null,
      rank: p.eliminated === 1 ? null : idx + 1,
    };
  });

  // Раунды и столы
  const rounds = db.prepare('SELECT * FROM tournament_rounds WHERE tournament_id = ? ORDER BY round_number ASC')
    .all(id) as any[];
  const tableRows = db.prepare(`
    SELECT tt.*, tr.round_number, r.settings_json AS room_settings
    FROM tournament_tables tt
    JOIN tournament_rounds tr ON tr.id = tt.round_id
    LEFT JOIN rooms r ON r.id = tt.room_id
    WHERE tr.tournament_id = ?
    ORDER BY tr.round_number ASC, tt.table_number ASC
  `).all(id) as any[];
  const tablesByRound = new Map<number, Map<number, any>>();
  for (const row of tableRows) {
    let byNumber = tablesByRound.get(row.round_number);
    if (!byNumber) { byNumber = new Map(); tablesByRound.set(row.round_number, byNumber); }
    byNumber.set(row.table_number, row);
  }
  const sidesMod = hasSides(mod);
  const tableOut = (row: any) => {
    // Для модулей со сторонами игроки идут в порядке «белые, чёрные» — scoreText с точки зрения первых
    const players = orderedTablePlayers(row.id, sidesMod ? row.white_user_id ?? null : null);
    const roomState = row.room_id ? getRoomPublicState(row.room_id) : null;
    return {
      id: row.id, tableNumber: row.table_number, status: row.status,
      roomId: row.room_id ?? null, joinCode: roomState?.joinCode || null,
      tiebreak: isTiebreakSettings(row.room_settings),
      rematchCount: row.rematch_count ?? 0,
      whiteUserId: row.white_user_id ?? null,
      scoreText: scoreTextFor(players),
      players: players.map(p => ({
        userId: p.user_id, nickname: p.nickname, place: p.place, points: p.points,
        side: p.side ?? null, draw: p.draw === 1,
      })),
    };
  };
  const roundsOut = rounds.map(r => ({
    roundNumber: r.round_number, status: r.status,
    startedAt: r.started_at, finishedAt: r.finished_at,
    tables: [...(tablesByRound.get(r.round_number)?.values() ?? [])].map(tableOut),
  }));

  // Мой текущий матч: незавершённый стол текущего тура с моим участием
  let myMatch: any = null;
  if (viewerId && t.status === 'active') {
    const me = participantRows.find(p => p.user_id === viewerId);
    if (me && me.eliminated !== 1) {
      const current = roundsOut.find(r => r.status === 'playing' && r.roundNumber === t.current_round);
      const tbl = current?.tables.find(tb => tb.players.some(p => p.userId === viewerId) && tb.status !== 'finished');
      if (tbl && current) {
        myMatch = {
          roundNumber: current.roundNumber,
          tableNumber: tbl.tableNumber,
          joinCode: tbl.joinCode,
          roomId: tbl.roomId,
          status: tbl.status,
          players: tbl.players,
          tiebreak: tbl.tiebreak,
          whiteUserId: tbl.whiteUserId,
        };
      }
    }
  }

  return {
    id: t.id, name: t.name, status: t.status,
    gameModuleId: t.game_module_id,
    gameName: mod?.name || t.game_module_id,
    format,
    formatLabel: FORMAT_LABELS[format],
    lives: lives >= 999 ? null : lives,
    roundsPlanned: t.rounds_planned, currentRound: t.current_round,
    settings: parseSettings(t),
    autoAdvance: autoAdvanceOf(t),
    createdAt: t.created_at, startedAt: t.started_at, finishedAt: t.finished_at,
    participants,
    rounds: roundsOut,
    bracket: buildBracketView(t, tablesByRound),
    myMatch,
  };
}

export function listTournaments() {
  const rows = db.prepare(`
    SELECT t.*,
      (SELECT COUNT(*) FROM tournament_participants tp WHERE tp.tournament_id = t.id) as participants_count
    FROM tournaments t ORDER BY t.created_at DESC LIMIT 100
  `).all() as any[];
  return rows.map(t => {
    const mod = gameModules.get(t.game_module_id);
    return {
      id: t.id, name: t.name, status: t.status,
      gameModuleId: t.game_module_id, gameName: mod?.name || t.game_module_id,
      format: t.format || 'rounds',
      formatLabel: FORMAT_LABELS[(t.format || 'rounds') as TournamentFormat],
      roundsPlanned: t.rounds_planned, currentRound: t.current_round,
      participantsCount: t.participants_count,
      createdAt: t.created_at, startedAt: t.started_at, finishedAt: t.finished_at,
    };
  });
}

export function listActiveOrUpcoming() {
  const rows = db.prepare(`
    SELECT t.*,
      (SELECT COUNT(*) FROM tournament_participants tp WHERE tp.tournament_id = t.id) as participants_count
    FROM tournaments t
    WHERE t.status IN ('draft', 'active')
    ORDER BY (CASE WHEN t.status = 'active' THEN 0 ELSE 1 END), t.created_at DESC
    LIMIT 10
  `).all() as any[];
  return rows.map(t => ({
    id: t.id, name: t.name, status: t.status,
    gameModuleId: t.game_module_id,
    format: t.format || 'rounds',
    formatLabel: FORMAT_LABELS[(t.format || 'rounds') as TournamentFormat],
    roundsPlanned: t.rounds_planned,
    currentRound: t.current_round, participantsCount: t.participants_count,
    createdAt: t.created_at, startedAt: t.started_at,
  }));
}

// ==================== ТВ-ОБЗОР ТУРНИРА ====================

/** Сводка досок текущего тура: { tournamentId, roundNumber, boards[] } */
export function buildTournamentBoards(tournamentId: number) {
  const t = getTournament(tournamentId);
  if (!t) return null;
  const roundNumber: number = t.current_round ?? 0;
  const boards: any[] = [];
  if (roundNumber > 0) {
    const round = db.prepare('SELECT id FROM tournament_rounds WHERE tournament_id = ? AND round_number = ?')
      .get(tournamentId, roundNumber) as any;
    const tables = round
      ? (db.prepare(`
          SELECT tt.*, r.settings_json AS room_settings
          FROM tournament_tables tt LEFT JOIN rooms r ON r.id = tt.room_id
          WHERE tt.round_id = ? ORDER BY tt.table_number ASC
        `).all(round.id) as any[])
      : [];
    for (const tb of tables) {
      const players = db.prepare(`
        SELECT ttp.user_id, u.nickname
        FROM tournament_table_players ttp JOIN users u ON u.id = ttp.user_id
        WHERE ttp.table_id = ?
      `).all(tb.id) as Array<{ user_id: number; nickname: string }>;
      const whiteUid: number | null = tb.white_user_id ?? null;
      const white = whiteUid != null ? players.find(p => p.user_id === whiteUid) ?? null : null;
      const black = white ? players.find(p => p.user_id !== whiteUid) ?? null : null;
      let publicView: any = null;
      const match = tb.room_id ? activeMatches.get(tb.room_id) : null;
      if (match) {
        const mod = gameModules.get(match.moduleId);
        if (mod) {
          try { publicView = mod.getPublicView(match.state); } catch { publicView = null; }
        }
      }
      boards.push({
        tableId: tb.id,
        roomId: tb.room_id ?? null,
        tableNumber: tb.table_number,
        status: tb.status,
        tiebreak: isTiebreakSettings(tb.room_settings),
        white: white ? { userId: white.user_id, nickname: white.nickname } : null,
        black: black ? { userId: black.user_id, nickname: black.nickname } : null,
        // Все игроки стола — для многомерных игр (у «аула» за столом 5–50 человек)
        players: players.map(p => ({ userId: p.user_id, nickname: p.nickname })),
        public: publicView,
      });
    }
  }
  return { tournamentId, roundNumber, boards };
}

/**
 * Турнир для ТВ-эфира: идущий (свежее по дате старта), а если идущего нет —
 * последний в наборе. Только что завершённый (до 10 минут назад) турнир тоже
 * отдаётся: на ТВ остаётся церемония награждения и итоговая таблица.
 * ТВ показывает эфир, даже если ни один стол не выведен «на ТВ».
 */
export function getTournamentForTv(): { tournament: any; boards: any } | null {
  const freshAfter = now() - 10 * 60 * 1000;
  const row = db.prepare(`
    SELECT id, status FROM tournaments
    WHERE status IN ('draft', 'active') OR (status = 'finished' AND finished_at >= ?)
    ORDER BY (CASE WHEN status = 'active' THEN 0 WHEN status = 'draft' THEN 1 ELSE 2 END),
             CASE WHEN status = 'active' THEN started_at WHEN status = 'draft' THEN created_at ELSE finished_at END DESC
    LIMIT 1
  `).get(freshAfter) as { id: number; status: string } | undefined;
  if (!row) return null;
  const t = getTournament(row.id);
  if (!t) return null;
  let tournament: any = null;
  try { tournament = getTournamentDetails(row.id); } catch { tournament = null; }
  if (!tournament) return null;
  return { tournament, boards: t.status === 'active' ? buildTournamentBoards(row.id) : null };
}

/** Отправить сводку досок всем ТВ, подключённым к обзору турнира (дёшево, если таких нет) */
export function emitTournamentBoards(tournamentId: number): void {
  const io = (globalThis as any).__io;
  if (!io) return;
  const roomName = `tournament:${tournamentId}`;
  const subscribers = io.sockets?.adapter?.rooms?.get?.(roomName);
  if (!subscribers || subscribers.size === 0) return;
  const payload = buildTournamentBoards(tournamentId);
  if (payload) io.to(roomName).emit('tournament:boards', payload);
}

/** Комната относится к столу текущего тура какого-то турнира → обновить сводку досок этого турнира */
export function emitTournamentBoardsForRoom(roomId: number): void {
  const row = db.prepare(`
    SELECT tr.tournament_id, tr.round_number, t.current_round
    FROM tournament_tables tt
    JOIN tournament_rounds tr ON tr.id = tt.round_id
    JOIN tournaments t ON t.id = tr.tournament_id
    WHERE tt.room_id = ?
    LIMIT 1
  `).get(roomId) as { tournament_id: number; round_number: number; current_round: number } | undefined;
  if (!row || row.round_number !== row.current_round) return;
  emitTournamentBoards(row.tournament_id);
}

export function broadcastTournamentUpdate(tournamentId: number) {
  const io = (globalThis as any).__io;
  if (!io) return;
  try {
    const details = getTournamentDetails(tournamentId);
    if (details) io.emit('tournament:update', { tournament: details });
  } catch (e) { console.error('[tournament] broadcast failed', e); }
  try { emitTournamentBoards(tournamentId); } catch (e) { console.error('[tournament] boards broadcast failed', e); }
}

export function broadcastRoomsForTournament(tournamentId: number) {
  const io = (globalThis as any).__io;
  if (!io) return;
  const tables = db.prepare(`
    SELECT tt.room_id FROM tournament_tables tt
    JOIN tournament_rounds tr ON tr.id = tt.round_id
    WHERE tr.tournament_id = ? AND tt.status = 'playing' AND tt.room_id IS NOT NULL
  `).all(tournamentId) as any[];
  for (const tb of tables) {
    const st = getRoomPublicState(tb.room_id);
    if (st) io.to(`room:${tb.room_id}`).emit('room:state', st);
  }
}
