import crypto from 'node:crypto';
import type { GameModule, PlayerInfo, MatchResult, GameEvent } from '../../shared/src/index.ts';
import { pickPhrase } from './phrases.ts';
import { ROLES, type RoleId } from './roles.ts';

type Phase = 'reveal' | 'night' | 'morning' | 'speeches' | 'day' | 'voting' | 'vote_result' | 'finished';

// Голос тамады считается за два голоса
export const TAMADA_VOTE_WEIGHT = 2;

export interface AulSettings {
  revealSeconds: number;
  stageSeconds: number;
  morningSeconds: number;
  speechesEnabled: boolean; // поочерёдные выступления перед общим обсуждением
  speechSeconds: number;    // время на выступление одного игрока
  daySeconds: number;
  votingSeconds: number;
  voteResultSeconds: number;
  mafiaCount: number;
  doctorCount: number;
  commissarCount: number;
  mistressCount: number;
  tamadaCount: number;
  voiceEnabled: boolean;
  allowAbstain: boolean;
  doctorSelfHeal: boolean;
  showDeadRole: boolean;
  // Кинематографичное утро: ночь унесла кого-то — имя открывается всем одновременно,
  // сначала идёт «тёмный субтитр», который никто не может прочитать.
  morningRevealSeconds: number;
  // Ставки наблюдателей — проценты настраиваются в лобби (админка комнаты)
  betsEnabled: boolean;
  betsMinStake: number;
  betsMaxStake: number;
  betsPayoutPct: number; // процент выигрыша: 100 => ставка ×2
  // Голос ведущего (ТВ): скорость, тон, громкость, предпочитаемый голос
  voiceRate: number;
  voicePitch: number;
  voiceVolume: number;
  voiceName: string;
}

export const DEFAULT_SETTINGS: AulSettings = {
  revealSeconds: 30,
  stageSeconds: 20,
  morningSeconds: 15,
  speechesEnabled: true,
  speechSeconds: 25,
  daySeconds: 120,
  votingSeconds: 30,
  voteResultSeconds: 15,
  mafiaCount: 1,
  doctorCount: 1,
  commissarCount: 1,
  mistressCount: 1,
  tamadaCount: 0,
  voiceEnabled: true,
  allowAbstain: true,
  doctorSelfHeal: true,
  showDeadRole: true,
  morningRevealSeconds: 6,
  betsEnabled: true,
  betsMinStake: 10,
  betsMaxStake: 200,
  betsPayoutPct: 100,
  voiceRate: 0.9,
  voicePitch: 0.8,
  voiceVolume: 1,
  voiceName: '',
};

function numOr(v: any, def: number, min: number, max: number): number {
  const n = typeof v === 'number' ? v : parseInt(String(v), 10);
  if (!Number.isFinite(n)) return def;
  return Math.max(min, Math.min(max, n));
}

// Алгоритм ставок: чем раньше ночь — тем выше процент выигрыша (исход ещё не ясен).
// С каждой ночью риск падает, и процент уменьшается. Должно совпадать с
// betDayFactor() в server/src/bets/index.ts.
function betDayFactor(dayNumber: number): number {
  const d = Math.max(1, Math.round(dayNumber || 1));
  if (d <= 1) return 1.6;
  if (d === 2) return 1.4;
  if (d === 3) return 1.2;
  if (d === 4) return 1.0;
  return 0.85;
}

function betsView(state: AulState) {
  const pct = state.settings.betsPayoutPct;
  const day = state.dayNumber;
  return {
    enabled: state.settings.betsEnabled,
    minStake: state.settings.betsMinStake,
    maxStake: state.settings.betsMaxStake,
    payoutPct: pct,
    payoutPctNow: Math.round(pct * betDayFactor(day)),
    dayNumber: day,
    factor: betDayFactor(day),
    multiplier: Math.round((1 + (pct * betDayFactor(day)) / 100) * 100) / 100,
    // Расписание для подсказки игрокам
    schedule: [1, 2, 3, 4, 5].map(n => ({ day: n, pct: Math.round(pct * betDayFactor(n)) })),
  };
}

export function mergeSettings(raw: any): AulSettings {
  const r = raw || {};
  return {
    revealSeconds: numOr(r.revealSeconds, DEFAULT_SETTINGS.revealSeconds, 10, 180),
    stageSeconds: numOr(r.stageSeconds, DEFAULT_SETTINGS.stageSeconds, 10, 60),
    morningSeconds: numOr(r.morningSeconds, DEFAULT_SETTINGS.morningSeconds, 5, 60),
    speechesEnabled: r.speechesEnabled !== false,
    speechSeconds: numOr(r.speechSeconds, DEFAULT_SETTINGS.speechSeconds, 10, 120),
    daySeconds: numOr(r.daySeconds, DEFAULT_SETTINGS.daySeconds, 30, 600),
    votingSeconds: numOr(r.votingSeconds, DEFAULT_SETTINGS.votingSeconds, 10, 180),
    voteResultSeconds: numOr(r.voteResultSeconds, DEFAULT_SETTINGS.voteResultSeconds, 5, 60),
    mafiaCount: numOr(r.mafiaCount, DEFAULT_SETTINGS.mafiaCount, 1, 10),
    doctorCount: numOr(r.doctorCount, DEFAULT_SETTINGS.doctorCount, 0, 3),
    commissarCount: numOr(r.commissarCount, DEFAULT_SETTINGS.commissarCount, 0, 3),
    mistressCount: numOr(r.mistressCount, DEFAULT_SETTINGS.mistressCount, 0, 2),
    tamadaCount: numOr(r.tamadaCount, DEFAULT_SETTINGS.tamadaCount, 0, 2),
    voiceEnabled: r.voiceEnabled !== false,
    allowAbstain: r.allowAbstain !== false,
    doctorSelfHeal: r.doctorSelfHeal !== false,
    showDeadRole: r.showDeadRole !== false,
    morningRevealSeconds: numOr(r.morningRevealSeconds, DEFAULT_SETTINGS.morningRevealSeconds, 0, 20),
    betsEnabled: r.betsEnabled !== false,
    betsMinStake: numOr(r.betsMinStake, DEFAULT_SETTINGS.betsMinStake, 1, 10000),
    betsMaxStake: numOr(r.betsMaxStake, DEFAULT_SETTINGS.betsMaxStake, 1, 100000),
    betsPayoutPct: numOr(r.betsPayoutPct, DEFAULT_SETTINGS.betsPayoutPct, 0, 500),
    voiceRate: numOr(r.voiceRate, DEFAULT_SETTINGS.voiceRate, 0.5, 1.5),
    voicePitch: numOr(r.voicePitch, DEFAULT_SETTINGS.voicePitch, 0.5, 1.5),
    voiceVolume: numOr(r.voiceVolume, DEFAULT_SETTINGS.voiceVolume, 0, 1),
    voiceName: typeof r.voiceName === 'string' ? r.voiceName.slice(0, 100) : '',
  };
}

// ===== Масштабирование ролей под большие компании (до 50 игроков) =====
// Базовые пороги включения: лекарь/следопыт с 5 игроков, заговорщик с 8,
// тхамада с 10. В больших компаниях (16/20+) разрешаем несколько лекарей,
// следопытов, заговорщиков и тхамад.
function roleCap(role: RoleId, n: number): number {
  switch (role) {
    case 'mafia': return 10;
    case 'doctor': return n >= 16 ? 3 : n >= 9 ? 2 : 1;
    case 'commissar': return n >= 16 ? 3 : n >= 9 ? 2 : 1;
    case 'mistress': return n >= 20 ? 2 : 1;
    case 'tamada': return n >= 20 ? 2 : 1;
    default: return 0;
  }
}

export function computeRolesPreview(n: number, settings: Partial<AulSettings> = {}) {
  const s = mergeSettings(settings);
  let mafia = Math.max(1, Math.min(s.mafiaCount, Math.floor((n - 1) / 2), roleCap('mafia', n)));
  let doctor = n >= 5 ? Math.min(s.doctorCount, roleCap('doctor', n)) : 0;
  let commissar = n >= 5 ? Math.min(s.commissarCount, roleCap('commissar', n)) : 0;
  let mistress = n >= 8 ? Math.min(s.mistressCount, roleCap('mistress', n)) : 0;
  let tamada = n >= 10 ? Math.min(s.tamadaCount, roleCap('tamada', n)) : 0;
  while (mafia + doctor + commissar + mistress + tamada >= n && (doctor + commissar + mistress + tamada) > 0) {
    if (tamada > 0) tamada--;
    else if (mistress > 0) mistress--;
    else if (commissar > 0) commissar--;
    else if (doctor > 0) doctor--;
    else break;
  }
  const civilians = Math.max(0, n - mafia - doctor - commissar - mistress - tamada);
  return { mafia, doctor, commissar, mistress, tamada, civilians };
}

interface PlayerSlot { userId: number; nickname: string; }

interface Death {
  userId: number;
  nickname: string;
  cause: 'mafia' | 'vote';
  dayNumber: number;
  role: RoleId;
  /** Момент публичного раскрытия (ms). null — раскрыто сразу (голосование). */
  revealedAt: number | null;
}

// История ночей — для триггерных достижений «Тайны горного аула»
interface NightActionRec { id: number; target: number; blocked: boolean }
interface NightRecord {
  dayNumber: number;
  mafiaActions: NightActionRec[];
  doctorActions: NightActionRec[];
  mistressActions: Array<{ id: number; target: number }>;
  commissarActions: NightActionRec[];
  /** Цель альмастов до учёта спасения (null — не выбирали/все заблокированы) */
  killTarget: number | null;
  killed: number | null;
  saved: boolean;
}

interface VoteRecord {
  dayNumber: number;
  cast: Record<number, number | null>;
  eliminated: number | null;
  unanimous: boolean;
}

interface PlayerStats {
  kills: number;         // альмасты: успешные ночные убийства (командные)
  heals: number;         // лекарь: сколько раз выбрал цель
  saves: number;         // лекарь: сколько раз спас от убийства
  checks: number;        // следопыт: количество проверок
  correctChecks: number; // следопыт: найдено альмастов
  blocks: number;        // заговорщик: количество блокировок
  votes: number;         // голосований с участием (не воздержался)
}

function emptyStats(): PlayerStats {
  return { kills: 0, heals: 0, saves: 0, checks: 0, correctChecks: 0, blocks: 0, votes: 0 };
}

interface LogEntry {
  day: number;
  phase: string;
  text: string;
  ts: number;
}

interface AulState {
  players: PlayerSlot[];
  assignments: Record<number, RoleId>;
  phase: Phase;
  // Выступления: поочерёдные высказывания перед общим обсуждением
  speechOrder: number[];
  speechIndex: number;
  phaseEndsAt: number;
  dayNumber: number;
  settings: AulSettings;
  deaths: Death[];
  nightActions: {
    mafia: Record<number, number | null>;
    doctor: Record<number, number | null>;
    commissar: Record<number, number | null>;
    mistress: Record<number, number | null>;
  };
  // Память ночей: кого лечил/блокировал в прошлую ночь (нельзя повторить)
  lastHeal: Record<number, number | null>;
  lastBlock: Record<number, number | null>;
  // Ознакомление с ролью (фаза reveal)
  acknowledged: number[];
  // Ночь идёт по стадиям: каждая активная роль ходит отдельно
  nightStageOrder: RoleId[];
  nightStageIndex: number;
  checkResults: Record<number, Array<{ targetId: number; isMafia: boolean; dayNumber: number }>>;
  votes: Record<number, number | null>;
  lastNight: { deaths: Death[]; healed: boolean; blocked: boolean } | null;
  lastVote: { eliminated: number | null; votesByTarget: Record<number, number>; tie: boolean } | null;
  nightHistory: NightRecord[];
  voteHistory: VoteRecord[];
  winner: 'town' | 'mafia' | null;
  finished: boolean;
  usedPhrases: Record<string, string[]>;
  currentPhrase: string;
  currentPhraseCategory: string;
  phraseSeq: number; // растёт при каждой новой фразе — ТВ перезапускает анимацию
  lastCallKey: string; // последнее ночное предупреждение (чтобы не повторять)
  lastAction: { type: string; text: string } | null;
  stats: Record<number, PlayerStats>;
  log: LogEntry[];
  /** Тёмный субтитр утра: до revealAt имя погибшего никому не показывается */
  morningReveal: { revealAt: number; names: string[]; dayNumber: number } | null;
  /** Мгновенный результат проверки следопыта: ночь → (следопыт → результат).
   *  Игрок видит свою проверку СРАЗУ после подтверждения, не дожидаясь конца ночи. */
  nightCheckReveals?: Record<number, Record<number, { targetId: number; isMafia: boolean }>>;
}

/** Полная длительность текущей фазы в секундах (сервер знает точно). */
function phaseTotalFor(state: AulState): number {
  const s = state.settings;
  switch (state.phase) {
    case 'reveal': return s.revealSeconds;
    case 'night': return s.stageSeconds;
    case 'morning': return s.morningSeconds;
    case 'speeches': return s.speechSeconds;
    case 'day': return s.daySeconds;
    case 'voting': return s.votingSeconds;
    case 'vote_result': return s.voteResultSeconds;
    default: return 0;
  }
}

/** Сколько секунд осталось до конца фазы — считает СЕРВЕР по своим часам,
 *  чтобы ТВ/телефон с неправильно настроенными часами не показывали чушь. */
function phaseSecondsLeftFor(state: AulState): number {
  if (!state.phaseEndsAt) return 0;
  return Math.max(0, Math.ceil((state.phaseEndsAt - Date.now()) / 1000));
}

function aliveIds(state: AulState): number[] {
  const dead = new Set(state.deaths.map(d => d.userId));
  return state.players.filter(p => !dead.has(p.userId)).map(p => p.userId);
}

function isAlive(state: AulState, userId: number): boolean {
  // Живой = есть в партии И не погиб. Без проверки на участие любой несуществующий
  // id (например, 999999) считался «живым»: мафия могла «убить» призрака,
  // а голос за несуществующего игрока принимался.
  if (!state.players.some(p => p.userId === userId)) return false;
  return !state.deaths.some(d => d.userId === userId);
}

function playerById(state: AulState, userId: number): PlayerSlot | undefined {
  return state.players.find(p => p.userId === userId);
}

function statOf(state: AulState, userId: number): PlayerStats {
  if (!state.stats[userId]) state.stats[userId] = emptyStats();
  return state.stats[userId];
}

function pushLog(state: AulState, phase: string, text: string) {
  state.log.push({ day: state.dayNumber, phase, text, ts: Date.now() });
  if (state.log.length > 40) state.log = state.log.slice(-40);
}

function setPhrase(state: AulState, category: string, vars: Record<string, any> = {}): string {
  const phrase = pickPhrase(category, state.usedPhrases, vars);
  state.currentPhrase = phrase;
  state.currentPhraseCategory = category;
  state.phraseSeq += 1;
  pushLog(state, state.phase, phrase);
  return phrase;
}

function assignRoles(players: PlayerSlot[], settings: AulSettings): Record<number, RoleId> {
  const counts = computeRolesPreview(players.length, settings);
  const pool: RoleId[] = [];
  for (let i = 0; i < counts.mafia; i++) pool.push('mafia');
  for (let i = 0; i < counts.doctor; i++) pool.push('doctor');
  for (let i = 0; i < counts.commissar; i++) pool.push('commissar');
  for (let i = 0; i < counts.mistress; i++) pool.push('mistress');
  for (let i = 0; i < counts.tamada; i++) pool.push('tamada');
  for (let i = 0; i < counts.civilians; i++) pool.push('civilian');
  // Полностью случайная раздача: CSPRNG (crypto.randomInt) + двойное перемешивание
  // (Фишер—Йетс по пулу ролей + сортировка игроков по случайным ключам).
  // Никаких закономерностей: даже смещения Math.random() здесь исключены.
  for (let i = pool.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  // Ключи сортировки — свежие криптослучайные 64-битные числа на каждого игрока
  const orderKey = new Map<number, bigint>();
  for (const p of players) {
    orderKey.set(p.userId, crypto.randomBytes(8).readBigUInt64BE());
  }
  const shuffled = [...players].sort((a, b) => {
    const ka = orderKey.get(a.userId)!, kb = orderKey.get(b.userId)!;
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });
  const out: Record<number, RoleId> = {};
  shuffled.forEach((p, i) => { out[p.userId] = pool[i] || 'civilian'; });
  return out;
}

function emptyActions(players: PlayerSlot[], role: RoleId, assignments: Record<number, RoleId>): Record<number, number | null> {
  const out: Record<number, number | null> = {};
  for (const p of players) if (assignments[p.userId] === role) out[p.userId] = null;
  return out;
}

function checkWinCondition(state: AulState): 'town' | 'mafia' | null {
  let mafiaAlive = 0;
  let townAlive = 0;
  for (const uid of aliveIds(state)) {
    if (ROLES[state.assignments[uid]].team === 'mafia') mafiaAlive++;
    else townAlive++;
  }
  if (mafiaAlive === 0) return 'town';
  if (mafiaAlive >= townAlive) return 'mafia';
  return null;
}

function resolveNight(state: AulState, events: GameEvent[]) {
  const blocked = new Set<number>();
  for (const [mistId, t] of Object.entries(state.nightActions.mistress)) {
    if (t !== null && !isNaN(Number(mistId))) {
      blocked.add(t as number);
      statOf(state, Number(mistId)).blocks += 1;
    }
  }

  let healed: number | null = null;
  let healerId: number | null = null;
  for (const [docId, t] of Object.entries(state.nightActions.doctor)) {
    if (t !== null && !blocked.has(Number(docId))) {
      healed = t;
      healerId = Number(docId);
      statOf(state, Number(docId)).heals += 1;
      break;
    }
  }

  const mafiaVotes: Record<number, number> = {};
  for (const [mafId, t] of Object.entries(state.nightActions.mafia)) {
    if (t !== null && !blocked.has(Number(mafId))) {
      mafiaVotes[t] = (mafiaVotes[t] || 0) + 1;
    }
  }
  let killed: number | null = null;
  let maxV = 0;
  for (const [tid, cnt] of Object.entries(mafiaVotes)) {
    if (cnt > maxV) { maxV = cnt; killed = Number(tid); }
  }
  // Цель альмастов до учёта спасения — нужна для достижений
  const killTarget = killed;

  let saved = false;
  if (killed !== null && healed === killed) {
    saved = true;
    if (healerId !== null) statOf(state, healerId).saves += 1;
    killed = null;
  }

  for (const [comId, t] of Object.entries(state.nightActions.commissar)) {
    if (t !== null && !blocked.has(Number(comId))) {
      const targetRole = state.assignments[t];
      const isMafia = ROLES[targetRole].team === 'mafia';
      const cid = Number(comId);
      if (!state.checkResults[cid]) state.checkResults[cid] = [];
      state.checkResults[cid].push({ targetId: t, isMafia, dayNumber: state.dayNumber });
      const st = statOf(state, cid);
      st.checks += 1;
      if (isMafia) st.correctChecks += 1;
    }
  }

  const newDeaths: Death[] = [];
  if (killed !== null) {
    const victim = playerById(state, killed);
    if (victim) {
      const d: Death = {
        userId: killed, nickname: victim.nickname,
        cause: 'mafia', dayNumber: state.dayNumber,
        role: state.assignments[killed],
        revealedAt: null, // проставится при «тёмном субтитре» утра
      };
      newDeaths.push(d);
      state.deaths.push(d);
      // Команда альмастов получает общую отметку об убийстве
      for (const uid of aliveIds(state)) {
        if (state.assignments[uid] === 'mafia') statOf(state, uid).kills += 1;
      }
    }
  }

  state.lastNight = { deaths: newDeaths, healed: saved, blocked: blocked.size > 0 };

  // История ночи — для достижений
  const rec = (entries: Record<number, number | null>): NightActionRec[] =>
    Object.entries(entries)
      .filter(([, t]) => t !== null && t !== undefined && !isNaN(Number(t)))
      .map(([id, t]) => ({ id: Number(id), target: Number(t), blocked: blocked.has(Number(id)) }));
  state.nightHistory.push({
    dayNumber: state.dayNumber,
    mafiaActions: rec(state.nightActions.mafia),
    doctorActions: rec(state.nightActions.doctor),
    mistressActions: rec(state.nightActions.mistress).map(a => ({ id: a.id, target: a.target })),
    commissarActions: rec(state.nightActions.commissar),
    killTarget,
    killed,
    saved,
  });

  // Запоминаем действия этой ночи — завтра повторить их нельзя
  for (const [docId, t] of Object.entries(state.nightActions.doctor)) {
    state.lastHeal[Number(docId)] = t;
  }
  for (const [mistId, t] of Object.entries(state.nightActions.mistress)) {
    state.lastBlock[Number(mistId)] = t;
  }

  events.push({
    type: 'night_resolved',
    data: {
      deaths: newDeaths.map(d => ({ userId: d.userId, nickname: d.nickname })),
      saved,
    },
  });
}

const NIGHT_STAGE_ROLES: RoleId[] = ['mafia', 'doctor', 'commissar', 'mistress'];

function stageMembers(state: AulState, role: RoleId): number[] {
  return aliveIds(state).filter(uid => state.assignments[uid] === role);
}

function advanceToNight(state: AulState, events: GameEvent[]) {
  state.phase = 'night';
  state.dayNumber += 1;
  state.nightActions = {
    mafia: emptyActions(state.players, 'mafia', state.assignments),
    doctor: emptyActions(state.players, 'doctor', state.assignments),
    commissar: emptyActions(state.players, 'commissar', state.assignments),
    mistress: emptyActions(state.players, 'mistress', state.assignments),
  };
  state.nightStageOrder = NIGHT_STAGE_ROLES.filter(r => {
    const enabled =
      r === 'mafia' ? state.settings.mafiaCount > 0
      : r === 'doctor' ? state.settings.doctorCount > 0
      : r === 'commissar' ? state.settings.commissarCount > 0
      : state.settings.mistressCount > 0;
    return enabled && stageMembers(state, r).length > 0;
  });
  state.nightStageIndex = -1;
  const phrase = state.nightStageOrder.length > 0
    ? setPhrase(state, 'night_fall')
    : setPhrase(state, 'night_silent');
  state.lastAction = { type: 'night_start', text: phrase };
  events.push({ type: 'phase_change', data: { phase: 'night', phrase, dayNumber: state.dayNumber } });
  startNextStage(state, events);
}

function startNextStage(state: AulState, events: GameEvent[]) {
  // ищем следующую роль с живыми участниками
  let next = -1;
  for (let j = state.nightStageIndex + 1; j < state.nightStageOrder.length; j++) {
    if (stageMembers(state, state.nightStageOrder[j]).length > 0) { next = j; break; }
  }
  if (next === -1) {
    // все стадии прошли — считаем ночь
    resolveNight(state, events);
    advanceToMorning(state, events);
    return;
  }
  state.nightStageIndex = next;
  const role = state.nightStageOrder[next];
  state.phaseEndsAt = Date.now() + state.settings.stageSeconds * 1000;
  const phrase = setPhrase(state, 'stage_' + role);
  state.lastAction = { type: 'night_stage', text: phrase };
  // В событии — только число отставших, без имён: имя выдаёт роль на ТВ
  const pendingCount = stageMembers(state, role)
    .filter(uid => !state.nightActions[role as keyof typeof state.nightActions][uid]).length;
  events.push({
    type: 'night_stage',
    data: {
      role, roleName: ROLES[role].name, emoji: ROLES[role].emoji, icon: ROLES[role].icon,
      stageNumber: next + 1, totalStages: state.nightStageOrder.length,
      pendingCount, phrase, dayNumber: state.dayNumber,
    },
  });
}

function advanceToMorning(state: AulState, events: GameEvent[]) {
  state.phase = 'morning';
  state.phaseEndsAt = Date.now() + state.settings.morningSeconds * 1000;
  const n = state.lastNight;
  if (!n || n.deaths.length === 0) {
    state.morningReveal = null;
    const phrase = n?.healed ? setPhrase(state, 'night_healed_only') : setPhrase(state, 'night_peaceful');
    state.lastAction = { type: 'morning', text: phrase };
    events.push({ type: 'phase_change', data: { phase: 'morning', phrase } });
    return;
  }

  // ===== Кинематографичное раскрытие =====
  // Сначала — «тёмный субтитр», который никто не может прочитать: имя скрыто.
  // Через morningRevealSeconds имя раскрывается ВСЕМ одновременно (серверный тик).
  const names = n.deaths.map(d => d.nickname);
  const revealDelay = Math.min(
    state.settings.morningRevealSeconds * 1000,
    Math.max(2500, state.settings.morningSeconds * 1000 * 0.5),
  );
  const revealAt = Date.now() + revealDelay;
  for (const d of n.deaths) {
    const real = state.deaths.find(x => x.userId === d.userId && x.dayNumber === d.dayNumber);
    if (real) real.revealedAt = revealAt;
  }
  state.morningReveal = { revealAt, names, dayNumber: state.dayNumber };
  const phrase = setPhrase(state, 'night_mystery');
  state.lastAction = { type: 'morning_mystery', text: phrase };
  events.push({
    type: 'phase_change',
    data: { phase: 'morning', phrase, morningReveal: { revealAt, count: names.length } },
  });
}

function revealMorningDeaths(state: AulState, events: GameEvent[]) {
  const mr = state.morningReveal;
  if (!mr) return;
  state.morningReveal = null;
  const phrase = setPhrase(state, 'night_death', { name: mr.names.join(' и ') });
  state.lastAction = { type: 'morning', text: phrase };
  events.push({
    type: 'morning_reveal',
    data: { dayNumber: mr.dayNumber, names: mr.names, phrase },
  });
}

function advanceToSpeeches(state: AulState, events: GameEvent[]) {
  const order = aliveIds(state);
  if (!state.settings.speechesEnabled || order.length <= 1) {
    advanceToDay(state, events);
    return;
  }
  state.phase = 'speeches';
  state.speechOrder = order;
  state.speechIndex = 0;
  state.phaseEndsAt = Date.now() + state.settings.speechSeconds * 1000;
  const speaker = playerById(state, order[0])!;
  const phrase = setPhrase(state, 'speeches_start', { name: speaker.nickname });
  state.lastAction = { type: 'speeches', text: phrase };
  events.push({
    type: 'speech_start',
    data: {
      userId: speaker.userId, nickname: speaker.nickname,
      index: 1, total: order.length, phrase, dayNumber: state.dayNumber,
    },
  });
}

function nextSpeech(state: AulState, events: GameEvent[]) {
  const idx = state.speechIndex + 1;
  if (idx >= state.speechOrder.length) {
    advanceToDay(state, events);
    return;
  }
  state.speechIndex = idx;
  state.phaseEndsAt = Date.now() + state.settings.speechSeconds * 1000;
  const speaker = playerById(state, state.speechOrder[idx])!;
  const prevId = state.speechOrder[idx - 1];
  const prev = prevId !== undefined ? (playerById(state, prevId)?.nickname || '') : '';
  const isLast = idx === state.speechOrder.length - 1;
  const phrase = setPhrase(state, isLast ? 'speech_last' : 'speech_next', { name: speaker.nickname, prev });
  state.lastAction = { type: 'speeches', text: phrase };
  events.push({
    type: 'speech_start',
    data: {
      userId: speaker.userId, nickname: speaker.nickname,
      index: idx + 1, total: state.speechOrder.length, phrase, dayNumber: state.dayNumber,
    },
  });
}

function advanceToDay(state: AulState, events: GameEvent[]) {
  state.phase = 'day';
  state.phaseEndsAt = Date.now() + state.settings.daySeconds * 1000;
  const phrase = setPhrase(state, 'day_start');
  state.lastAction = { type: 'day', text: phrase };
  events.push({ type: 'phase_change', data: { phase: 'day', phrase } });
}

function advanceToVoting(state: AulState, events: GameEvent[]) {
  state.phase = 'voting';
  state.phaseEndsAt = Date.now() + state.settings.votingSeconds * 1000;
  state.votes = {};
  const phrase = setPhrase(state, 'voting_start');
  state.lastAction = { type: 'voting', text: phrase };
  events.push({ type: 'phase_change', data: { phase: 'voting', phrase } });
}

// Живой подсчёт голосов (с учётом двойного голоса тхамады) — виден всем во время голосования
function liveVoteCounts(state: AulState): Record<number, number> {
  const counts: Record<number, number> = {};
  for (const [voterId, t] of Object.entries(state.votes)) {
    if (t !== null) {
      const weight = state.assignments[Number(voterId)] === 'tamada' ? TAMADA_VOTE_WEIGHT : 1;
      counts[t] = (counts[t] || 0) + weight;
    }
  }
  return counts;
}

function resolveVoting(state: AulState, events: GameEvent[]) {
  const counts: Record<number, number> = liveVoteCounts(state);
  for (const [voterId, t] of Object.entries(state.votes)) {
    if (t !== null) statOf(state, Number(voterId)).votes += 1;
  }
  const maxVotes = Math.max(0, ...Object.values(counts));
  const withMax = Object.entries(counts).filter(([, c]) => c === maxVotes);

  let eliminated: number | null = null;
  let tie = false;

  if (withMax.length === 1 && maxVotes > 0) {
    eliminated = Number(withMax[0][0]);
    const victim = playerById(state, eliminated);
    if (victim) {
      const role = state.assignments[eliminated];
      const d: Death = {
        userId: eliminated, nickname: victim.nickname,
        cause: 'vote', dayNumber: state.dayNumber,
        role,
        revealedAt: null, // итог голосования публичен сразу
      };
      state.deaths.push(d);
      events.push({
        type: 'vote_eliminated',
        data: {
          userId: eliminated, nickname: victim.nickname,
          role, roleName: ROLES[role].name,
          // роль раскрываем только если включён показ ролей выбывших
          isMafia: state.settings.showDeadRole ? ROLES[role].team === 'mafia' : null,
        },
      });
    }
  } else {
    tie = true;
    events.push({ type: 'vote_tie', data: { counts } });
  }
  state.lastVote = { eliminated, votesByTarget: counts, tie };

  // История голосования — для достижений. Единогласие: все живые (кроме
  // изгоняемого) проголосовали за одного и того же, воздержавшихся нет.
  const alive = aliveIds(state);
  const unanimous = eliminated !== null
    && alive.every(uid => uid === eliminated || state.votes[uid] === eliminated);
  state.voteHistory.push({
    dayNumber: state.dayNumber,
    cast: { ...state.votes },
    eliminated,
    unanimous,
  });
}

function advanceToVoteResult(state: AulState, events: GameEvent[]) {
  state.phase = 'vote_result';
  state.phaseEndsAt = Date.now() + state.settings.voteResultSeconds * 1000;
  const v = state.lastVote;
  let phrase: string;
  if (!v || v.eliminated === null) {
    const votesCast = Object.values(state.votes || {}).filter(x => x !== null).length;
    phrase = votesCast === 0
      ? setPhrase(state, 'vote_none')
      : setPhrase(state, 'vote_tie');
  } else if (state.settings.showDeadRole) {
    const victim = playerById(state, v.eliminated);
    const isMafia = ROLES[state.assignments[v.eliminated]].team === 'mafia';
    phrase = setPhrase(state, isMafia ? 'vote_eliminated_mafia' : 'vote_eliminated_town', {
      name: victim?.nickname || '?',
    });
  } else {
    // Роли выбывших скрыты — нейтральная фраза без раскрытия команды
    const victim = playerById(state, v.eliminated);
    phrase = setPhrase(state, 'vote_eliminated_neutral', {
      name: victim?.nickname || '?',
    });
  }
  state.lastAction = { type: 'vote_result', text: phrase };
  events.push({ type: 'phase_change', data: { phase: 'vote_result', phrase } });
}

function checkAndFinish(state: AulState, events: GameEvent[]): boolean {
  const winner = checkWinCondition(state);
  if (winner) {
    state.winner = winner;
    state.finished = true;
    state.phase = 'finished';
    state.phaseEndsAt = Date.now();
    state.morningReveal = null; // финал раскрывает все роли сам
    const phrase = setPhrase(state, winner === 'town' ? 'game_over_town' : 'game_over_mafia');
    state.lastAction = { type: 'game_over', text: phrase };
    events.push({
      type: 'game_over',
      data: {
        winner, phrase,
        roles: Object.entries(state.assignments).map(([uid, role]) => ({
          userId: Number(uid), role,
          roleName: ROLES[role].name,
          isMafia: ROLES[role].team === 'mafia',
        })),
      },
    });
    return true;
  }
  return false;
}

const game: GameModule = {
  id: 'mountain_aul',
  name: 'Тайна горного аула',
  version: '1.5.1',
  minPlayers: 3,
  maxPlayers: 50,
  settingsSchema: {
    revealSeconds: { type: 'number', default: 30, label: 'Ознакомление с ролями (сек)' },
    stageSeconds: { type: 'number', default: 20, label: 'Ход одной роли ночью (сек)' },
    morningSeconds: { type: 'number', default: 15, label: 'Утро (сек)' },
    speechesEnabled: { type: 'boolean', default: true, label: 'Поочерёдные выступления перед обсуждением' },
    speechSeconds: { type: 'number', default: 25, label: 'Выступление одного игрока (сек)' },
    daySeconds: { type: 'number', default: 120, label: 'День (сек)' },
    votingSeconds: { type: 'number', default: 30, label: 'Голосование (сек)' },
    voteResultSeconds: { type: 'number', default: 15, label: 'Итог голосования (сек)' },
    mafiaCount: { type: 'number', default: 1, label: 'Альмастов (1–10)' },
    doctorCount: { type: 'number', default: 1, label: 'Лекарей (0–3)' },
    commissarCount: { type: 'number', default: 1, label: 'Следопытов (0–3)' },
    mistressCount: { type: 'number', default: 1, label: 'Заговорщиков (0–2)' },
    tamadaCount: { type: 'number', default: 0, label: 'Тхамада (двойной голос, 0–2)' },
    voiceEnabled: { type: 'boolean', default: true, label: 'Озвучка на ТВ' },
    allowAbstain: { type: 'boolean', default: true, label: 'Разрешить воздерживаться в голосовании' },
    doctorSelfHeal: { type: 'boolean', default: true, label: 'Лекарь может лечить себя' },
    showDeadRole: { type: 'boolean', default: true, label: 'Показывать роль изгнанного голосованием' },
    morningRevealSeconds: { type: 'number', default: 6, label: 'Тёмный субтитр утра (сек до раскрытия)' },
    betsEnabled: { type: 'boolean', default: true, label: 'Ставки наблюдателей в этом лобби' },
    betsMinStake: { type: 'number', default: 10, label: 'Ставки: минимум жьгъэ' },
    betsMaxStake: { type: 'number', default: 200, label: 'Ставки: максимум жьгъэ' },
    betsPayoutPct: { type: 'number', default: 100, label: 'Ставки: базовый % выигрыша (падает с каждой ночью: 1-я ночь ×1.6 … 5-я ×0.85)' },
    voiceRate: { type: 'number', default: 0.9, label: 'Голос: скорость (0.5–1.5)' },
    voicePitch: { type: 'number', default: 0.8, label: 'Голос: тон (0.5–1.5)' },
    voiceVolume: { type: 'number', default: 1, label: 'Голос: громкость (0–1)' },
    voiceName: { type: 'string', default: '', label: 'Голос: имя голоса (пусто — авто)' },
  },

  createState(players: PlayerInfo[], options: Record<string, any>): AulState {
    const settings = mergeSettings(options);
    const slots: PlayerSlot[] = players.map(p => ({ userId: p.userId, nickname: p.nickname }));
    const assignments = assignRoles(slots, settings);
    const state: AulState = {
      players: slots,
      assignments,
      phase: 'reveal',
      speechOrder: [],
      speechIndex: 0,
      phaseEndsAt: Date.now() + settings.revealSeconds * 1000,
      dayNumber: 0,
      settings,
      deaths: [],
      acknowledged: [],
      nightStageOrder: [],
      nightStageIndex: -1,
      lastHeal: {},
      lastBlock: {},
      nightActions: {
        mafia: emptyActions(slots, 'mafia', assignments),
        doctor: emptyActions(slots, 'doctor', assignments),
        commissar: emptyActions(slots, 'commissar', assignments),
        mistress: emptyActions(slots, 'mistress', assignments),
      },
      checkResults: {},
      votes: {},
      lastNight: null,
      lastVote: null,
      nightHistory: [],
      voteHistory: [],
      winner: null,
      finished: false,
      usedPhrases: {},
      currentPhrase: '',
      currentPhraseCategory: 'reveal_start',
      phraseSeq: 0,
      lastCallKey: '',
      lastAction: null,
      stats: {},
      log: [],
      morningReveal: null,
    };
    const phrase = setPhrase(state, 'reveal_start');
    state.lastAction = { type: 'reveal', text: phrase };
    return state;
  },

  onAction(state: AulState, playerId: number, action: string, data: any): { state: AulState; events: GameEvent[] } {
    const events: GameEvent[] = [];
    if (state.finished) throw new Error('Игра уже завершена');
    if (!isAlive(state, playerId)) throw new Error('Вы мертвы и не можете действовать');

    if (state.phase === 'reveal') {
      if (action === 'acknowledge') {
        if (!state.acknowledged.includes(playerId)) state.acknowledged.push(playerId);
        events.push({
          type: 'ack_update',
          data: { count: state.acknowledged.length, total: state.players.length },
        });
        if (state.acknowledged.length >= state.players.length) {
          advanceToNight(state, events);
        }
        return { state, events };
      }
      throw new Error('Недопустимое действие при раздаче ролей');
    }

    if (state.phase === 'night') {
      if (action === 'night_action') {
        const stageRole = state.nightStageOrder[state.nightStageIndex];
        const role = state.assignments[playerId];
        if (!ROLES[role].nightAction) throw new Error('У вас нет ночного действия');
        if (!stageRole || role !== stageRole) throw new Error('Сейчас не твой ход — жди своей очереди');
        const targetId = Number(data?.targetId);
        if (!targetId || !isAlive(state, targetId)) throw new Error('Некорректная цель');
        if (targetId === playerId && role !== 'doctor') throw new Error('Нельзя выбрать себя');

        if (role === 'mafia') {
          if (targetId === playerId) throw new Error('Альмаст не может выбрать себя');
          state.nightActions.mafia[playerId] = targetId;
        }
        else if (role === 'doctor') {
          if (targetId === playerId && !state.settings.doctorSelfHeal) {
            throw new Error('В этой игре лекарь не может лечить себя');
          }
          if (state.lastHeal[playerId] === targetId) {
            throw new Error('Нельзя лечить того же игрока две ночи подряд');
          }
          state.nightActions.doctor[playerId] = targetId;
        }
        else if (role === 'commissar') {
          state.nightActions.commissar[playerId] = targetId;
          // Мгновенная проверка: следопыт видит результат СРАЗУ, не дожидаясь конца ночи.
          // (В официальный учёт результат идёт из resolveNight — тут только показ.)
          if (!state.nightCheckReveals) state.nightCheckReveals = {};
          if (!state.nightCheckReveals[state.dayNumber]) state.nightCheckReveals[state.dayNumber] = {};
          state.nightCheckReveals[state.dayNumber][playerId] = {
            targetId,
            isMafia: ROLES[state.assignments[targetId]].team === 'mafia',
          };
        }
        else if (role === 'mistress') {
          if (state.lastBlock[playerId] === targetId) {
            throw new Error('Нельзя блокировать того же игрока две ночи подряд');
          }
          state.nightActions.mistress[playerId] = targetId;
        }

        events.push({ type: 'night_action_submitted', data: { userId: playerId } });

        // Все живые участники стадии выбрали — сразу переходим к следующей стадии.
        // Исключение — альмасты: если их несколько, они приходят к СОВМЕСТНОМУ решению:
        // выбор можно менять до конца стадии, досрочно — только при полном согласии.
        const acts = state.nightActions[stageRole as keyof typeof state.nightActions];
        const members = stageMembers(state, stageRole);
        const allDone = members.every(uid => acts[uid] !== null && acts[uid] !== undefined);
        const isJointMafia = stageRole === 'mafia' && members.length > 1;
        const unanimous = isJointMafia && allDone
          && members.every(uid => acts[uid] === acts[members[0]]);
        if (allDone && (!isJointMafia || unanimous)) {
          if (unanimous) {
            const agreePhrase = setPhrase(state, 'stage_mafia_agree');
            state.lastAction = { type: 'night_stage_agree', text: agreePhrase };
            events.push({ type: 'night_stage_agree', data: { phrase: agreePhrase } });
          }
          startNextStage(state, events);
        }
        return { state, events };
      }
      throw new Error('Недопустимое действие ночью');
    }

    if (state.phase === 'speeches') {
      if (action === 'speech_done') {
        // Закончить выступление может только текущий говорящий
        const speakerId = state.speechOrder[state.speechIndex];
        if (speakerId !== playerId) {
          throw new Error('Сейчас говорит другой игрок');
        }
        nextSpeech(state, events);
        return { state, events };
      }
      throw new Error('Недопустимое действие во время выступлений');
    }

    if (state.phase === 'voting') {
      if (action === 'vote') {
        const targetId = data?.targetId;
        if (targetId === null || targetId === undefined || targetId === 0 || targetId === '') {
          if (!state.settings.allowAbstain) {
            throw new Error('В этой игре воздержаться нельзя — голосуй за игрока');
          }
          state.votes[playerId] = null;
        } else {
          const tid = Number(targetId);
          if (!tid || !isAlive(state, tid)) throw new Error('Некорректная цель');
          if (tid === playerId) throw new Error('Нельзя голосовать за себя');
          state.votes[playerId] = tid;
        }
        // Публичное событие: кто проголосовал (голосование открытое, имена можно).
        // ТВ использует его для «дождя» из иконок проголосовавшего игрока.
        const voter = playerById(state, playerId);
        events.push({
          type: 'vote_cast',
          data: { userId: playerId, nickname: voter?.nickname || '?', dayNumber: state.dayNumber },
        });
        const alive = aliveIds(state);
        const allVoted = alive.every(uid => uid in state.votes);
        if (allVoted) {
          resolveVoting(state, events);
          advanceToVoteResult(state, events);
        }
        return { state, events };
      }
      throw new Error('Недопустимое действие во время голосования');
    }

    throw new Error('Сейчас нельзя действовать');
  },

  onTick(state: AulState, now: number): { state: AulState; events: GameEvent[] } {
    if (state.finished) return { state, events: [] };

    // Ночное предупреждение за 5 секунд до конца хода, если есть отставшие
    if (state.phase === 'night' && now < state.phaseEndsAt) {
      const lcEvents: GameEvent[] = [];
      const lcRole = state.nightStageOrder[state.nightStageIndex];
      if (lcRole) {
        const lcActs = state.nightActions[lcRole as keyof typeof state.nightActions];
        const lcMembers = stageMembers(state, lcRole);
        const pending = lcMembers.filter(uid => lcActs[uid] === null || lcActs[uid] === undefined);
        const secLeft = Math.ceil((state.phaseEndsAt - now) / 1000);
        const key = `${state.dayNumber}|${state.nightStageIndex}|${lcRole}`;
        // Для чужаков: предупреждение также, когда все выбрали, но без единого решения
        const jointDisagree = lcRole === 'mafia' && lcMembers.length > 1
          && pending.length === 0
          && !lcMembers.every(uid => lcActs[uid] === lcActs[lcMembers[0]]);
        if ((pending.length > 0 || jointDisagree) && secLeft <= 5 && secLeft > 0 && state.lastCallKey !== key) {
          state.lastCallKey = key;
          // Обращаемся к РОЛИ, а не к именам: имя отставшего раскрыло бы его роль всем
          const who = lcRole === 'mafia' ? 'альмасты' : ROLES[lcRole].name;
          const phrase = jointDisagree
            ? setPhrase(state, 'night_joint_warn', { names: who })
            : setPhrase(state, 'night_last_call', { names: who });
          state.lastAction = { type: 'night_last_call', text: phrase };
          lcEvents.push({ type: 'night_last_call', data: { pending: pending.length, phrase } });
          return { state, events: lcEvents };
        }
      }
      return { state, events: [] };
    }

    const events: GameEvent[] = [];

    // Тёмный субтитр утра: раскрытие по серверному времени — ВСЕ узнают одновременно,
    // даже если фаза утра ещё не кончилась.
    if (state.phase === 'morning' && state.morningReveal && now >= state.morningReveal.revealAt) {
      revealMorningDeaths(state, events);
    }

    if (now < state.phaseEndsAt) return { state, events };

    switch (state.phase) {
      case 'reveal':
        // таймер вышел — стартуем даже без полного ознакомления
        advanceToNight(state, events);
        break;
      case 'night':
        // время стадии вышло — идём дальше, не дожидаясь отставших
        startNextStage(state, events);
        break;
      case 'morning':
        // (раскрытие тёмного субтитра уже обработано выше по серверному времени)
        if (checkAndFinish(state, events)) break;
        advanceToSpeeches(state, events);
        break;
      case 'speeches':
        // время выступления вышло — передаём слово следующему
        nextSpeech(state, events);
        break;
      case 'day':
        advanceToVoting(state, events);
        break;
      case 'voting':
        resolveVoting(state, events);
        advanceToVoteResult(state, events);
        break;
      case 'vote_result':
        if (checkAndFinish(state, events)) break;
        advanceToNight(state, events);
        break;
    }
    return { state, events };
  },

  getPublicView(state: AulState) {
    // Тёмный субтитр: ночные жертвы скрыты до момента одновременного раскрытия
    const nowMs = Date.now();
    const isRevealed = (d: Death): boolean => d.revealedAt === null || d.revealedAt <= nowMs;
    const visibleDeaths = state.deaths.filter(isRevealed);
    const visibleDeadIds = new Set(visibleDeaths.map(d => d.userId));

    // Живые счётчики голосов: показываем и во время голосования, и в итогах
    const showLiveVotes = state.phase === 'voting' || state.phase === 'vote_result';
    const liveCounts = showLiveVotes ? liveVoteCounts(state) : {};
    const alive = state.players
      .filter(p => !visibleDeadIds.has(p.userId))
      .map(p => {
        const votes = showLiveVotes ? (liveCounts[p.userId] || 0) : 0;
        return { userId: p.userId, nickname: p.nickname, votes };
      });
    const aliveCount = alive.length;
    const votedCount = state.phase === 'voting' ? Object.keys(state.votes).length : 0;

    // Индивидуальные голоса «кто за кого» — для стрелок на ТВ.
    // Голосование в мафии публично: и во время, и в итогах видно, кто как голосовал.
    const votesCast = (state.phase === 'voting' || state.phase === 'vote_result')
      ? state.players
          .filter(p => p.userId in state.votes)
          .map(p => ({
            voterId: p.userId,
            nickname: p.nickname,
            targetId: state.votes[p.userId],
            weight: state.assignments[p.userId] === 'tamada' ? TAMADA_VOTE_WEIGHT : 1,
          }))
      : null;

    // Раздача ролей: кто ознакомился / кто ещё нет
    const ack = state.phase === 'reveal' ? {
      ready: state.players
        .filter(p => state.acknowledged.includes(p.userId))
        .map(p => ({ userId: p.userId, nickname: p.nickname })),
      waiting: state.players
        .filter(p => !state.acknowledged.includes(p.userId))
        .map(p => ({ userId: p.userId, nickname: p.nickname })),
      readyCount: state.acknowledged.length,
      totalCount: state.players.length,
    } : null;

    // Ночь: текущая стадия (кто ходит) и кто ещё не выбрал
    const stageRole = state.phase === 'night' && state.nightStageIndex >= 0
      ? state.nightStageOrder[state.nightStageIndex]
      : null;
    // СКОЛЬКО участников стадии ещё не выбрали — БЕЗ ИМЁН.
    // Имя отставшего игрока сразу раскрывает его роль всем зрителям ТВ!
    let nightPendingCount = 0;
    if (stageRole) {
      const acts = state.nightActions[stageRole as keyof typeof state.nightActions];
      nightPendingCount = stageMembers(state, stageRole)
        .filter(uid => acts[uid] === null || acts[uid] === undefined).length;
    }

    let joint: any = null;
    if (stageRole) {
      const members = stageMembers(state, stageRole);
      if (stageRole === 'mafia' && members.length > 1) {
        // Совместное решение альмастов: показываем прогресс согласия (без имён целей)
        const acts = state.nightActions.mafia;
        const picks = members.map(uid => acts[uid] ?? null);
        const picked = picks.filter(t => t !== null).length;
        const counts: Record<number, number> = {};
        for (const t of picks) if (t !== null) counts[t] = (counts[t] || 0) + 1;
        const agreement = Object.values(counts).reduce((a, b) => Math.max(a, b), 0);
        joint = {
          total: members.length,
          picked,
          agreement,
          unanimous: picked === members.length && agreement === picked,
        };
      }
    }
    const nightStage = stageRole ? {
      role: stageRole,
      roleName: ROLES[stageRole].name,
      emoji: ROLES[stageRole].emoji,
      icon: ROLES[stageRole].icon,
      stageNumber: state.nightStageIndex + 1,
      totalStages: state.nightStageOrder.length,
      joint,
      // Только количество — никаких имён (имя = раскрытая роль)
      pendingCount: nightPendingCount,
    } : null;

    // Голосование: кто ещё не проголосовал (имена для озвучки)
    const pendingVoters = state.phase === 'voting'
      ? aliveIds(state)
          .filter(uid => !(uid in state.votes))
          .map(uid => playerById(state, uid)!.nickname)
      : [];

    // Выступления: кто говорит сейчас, кто дальше
    const speech = state.phase === 'speeches' && state.speechOrder.length > 0 ? (() => {
      const cur = playerById(state, state.speechOrder[state.speechIndex]);
      if (!cur) return null;
      const upcoming = state.speechOrder
        .slice(state.speechIndex + 1)
        .map(uid => playerById(state, uid)!)
        .filter(Boolean)
        .map(p => ({ userId: p.userId, nickname: p.nickname }));
      return {
        userId: cur.userId,
        nickname: cur.nickname,
        index: state.speechIndex + 1,
        total: state.speechOrder.length,
        upcoming,
      };
    })() : null;

    return {
      phase: state.phase,
      phaseEndsAt: state.phaseEndsAt,
      // Часы сервера в момент отправки: клиенты вычисляют смещение своих часов и
      // считают остаток на серверной сетке — ТВ и телефоны показывают одно число
      serverNow: Date.now(),
      // Серверные секунды: клиенты считают остаток по ним, а не по своим часам
      phaseSecondsLeft: phaseSecondsLeftFor(state),
      phaseTotalSeconds: phaseTotalFor(state),
      dayNumber: state.dayNumber,
      alive,
      aliveCount,
      votedCount,
      votesCast,
      ack,
      nightStage,
      pendingVoters,
      speech,
      // Тёмный субтитр утра (имя скрыто до revealAt — раскрывается всем одновременно)
      morningReveal: state.phase === 'morning' && state.morningReveal
        ? {
            revealAt: state.morningReveal.revealAt,
            count: state.morningReveal.names.length,
          }
        : null,
      dead: visibleDeaths.map(d => ({
        userId: d.userId, nickname: d.nickname, cause: d.cause, dayNumber: d.dayNumber,
        role: d.role,
        roleName: ROLES[d.role].name,
        roleEmoji: ROLES[d.role].emoji,
        roleIcon: ROLES[d.role].icon,
        isMafia: ROLES[d.role].team === 'mafia',
      })),
      winner: state.winner,
      phrase: state.currentPhrase,
      phraseCategory: state.currentPhraseCategory,
      phraseSeq: state.phraseSeq,
      lastAction: state.lastAction,
      lastVote: state.phase === 'vote_result' ? state.lastVote : null,
      log: state.log.slice(-12).reverse(),
      statsSummary: state.phase === 'finished' ? buildStatsSummary(state) : null,
      recap: state.phase === 'finished' ? buildMatchRecap(state) : null,
      settings: {
        voiceEnabled: state.settings.voiceEnabled,
        rolesPreview: computeRolesPreview(state.players.length, state.settings),
        allowAbstain: state.settings.allowAbstain,
        showDeadRole: state.settings.showDeadRole,
        speechesEnabled: state.settings.speechesEnabled,
        speechSeconds: state.settings.speechSeconds,
        // Ставки наблюдателей — проценты из лобби + ночной коэффициент
        bets: betsView(state),
        // Голос ведущего — ТВ берёт эти значения как базу (локальные настройки ТВ их перекрывают)
        voice: {
          rate: state.settings.voiceRate,
          pitch: state.settings.voicePitch,
          volume: state.settings.voiceVolume,
          name: state.settings.voiceName,
        },
        timers: {
          revealSeconds: state.settings.revealSeconds,
          stageSeconds: state.settings.stageSeconds,
          morningSeconds: state.settings.morningSeconds,
          speechSeconds: state.settings.speechSeconds,
          daySeconds: state.settings.daySeconds,
          votingSeconds: state.settings.votingSeconds,
          voteResultSeconds: state.settings.voteResultSeconds,
        },
      },
    };
  },

  getPrivateView(state: AulState, playerId: number) {
    const p = playerById(state, playerId);
    if (!p) return null;
    const role = state.assignments[playerId];
    const roleDef = ROLES[role];
    const alive = isAlive(state, playerId);
    const aliveList = aliveIds(state).map(uid => {
      const pl = playerById(state, uid)!;
      return { userId: uid, nickname: pl.nickname };
    });

    let myNightAction: { targetId: number | null; submitted: boolean; canChange: boolean } | null = null;
    const curStageRole = state.phase === 'night' && state.nightStageIndex >= 0
      ? state.nightStageOrder[state.nightStageIndex]
      : null;
    if (state.phase === 'night' && roleDef.nightAction) {
      const acts = state.nightActions[role as keyof typeof state.nightActions];
      const t = acts?.[playerId] ?? null;
      // Чужаки могут менять выбор всю свою стадию — совместное решение
      const canChange = curStageRole === role &&
        (role !== 'mafia' || stageMembers(state, 'mafia').length <= 1 ? t === null : true);
      myNightAction = { targetId: t, submitted: t !== null, canChange };
    }

    // Команда чужаков видит друг друга и — на своей стадии — выбор каждого
    const mafiaTeammates = role === 'mafia'
      ? aliveIds(state)
          .filter(uid => uid !== playerId && state.assignments[uid] === 'mafia')
          .map(uid => {
            const pl = playerById(state, uid)!;
            return { userId: uid, nickname: pl.nickname };
          })
      : [];
    let mafiaPicks: Array<{ userId: number; nickname: string; targetId: number | null }> | null = null;
    if (state.phase === 'night' && curStageRole === 'mafia' && role === 'mafia') {
      const me = playerById(state, playerId)!;
      const teammates = mafiaTeammates;
      mafiaPicks = [
        { userId: playerId, nickname: me.nickname, targetId: state.nightActions.mafia[playerId] ?? null },
        ...teammates.map(t => ({
          userId: t.userId, nickname: t.nickname,
          targetId: state.nightActions.mafia[t.userId] ?? null,
        })),
      ];
    }

    // Ограничения прошлой ночи и вес голоса
    const lastHealTarget = role === 'doctor' ? (state.lastHeal[playerId] ?? null) : null;
    const lastBlockTarget = role === 'mistress' ? (state.lastBlock[playerId] ?? null) : null;
    const voteWeight = role === 'tamada' ? TAMADA_VOTE_WEIGHT : 1;

    let myVote: number | null | undefined;
    if (state.phase === 'voting') {
      myVote = state.votes[playerId] === undefined ? null : state.votes[playerId];
    }

    // Текущая стадия ночи и — ход ли сейчас этого игрока
    const stageRole = state.phase === 'night' && state.nightStageIndex >= 0
      ? state.nightStageOrder[state.nightStageIndex]
      : null;
    const myTurn = state.phase === 'night'
      && stageRole === role
      && (state.nightActions[role as keyof typeof state.nightActions]?.[playerId] ?? null) === null;
    const stageRoleName = stageRole ? ROLES[stageRole].name : null;
    const stageNumber = state.phase === 'night' ? state.nightStageIndex + 1 : 0;
    const stageTotal = state.nightStageOrder.length;
    const ackSelf = state.acknowledged.includes(playerId);
    const ackCount = state.acknowledged.length;

    // Выступления: моя очередь / кто говорит
    const speechSpeakerId = state.phase === 'speeches'
      ? (state.speechOrder[state.speechIndex] ?? null)
      : null;
    const speechSpeaker = speechSpeakerId !== null
      ? (playerById(state, speechSpeakerId)?.nickname ?? null)
      : null;
    const speechUpcoming = state.phase === 'speeches'
      ? state.speechOrder
          .slice(state.speechIndex + (speechSpeakerId === playerId ? 1 : 0))
          .map(uid => playerById(state, uid)!)
          .filter(Boolean)
          .map(p => ({ userId: p.userId, nickname: p.nickname }))
      : [];

    return {
      phase: state.phase,
      phaseEndsAt: state.phaseEndsAt,
      serverNow: Date.now(),
      dayNumber: state.dayNumber,
      isAlive: alive,
      myRole: role,
      myRoleName: roleDef.name,
      myRoleDescription: roleDef.description,
      myRoleEmoji: roleDef.emoji,
      myRoleIcon: roleDef.icon,
      myTeam: roleDef.team,
      ackSelf,
      ackCount,
      ackTotal: state.players.length,
      stageRole,
      stageRoleName,
      stageNumber,
      stageTotal,
      myTurn,
      nightAction: myNightAction,
      mafiaTeammates,
      mafiaPicks,
      speech: {
        active: state.phase === 'speeches',
        isMyTurn: speechSpeakerId === playerId,
        speakerId: speechSpeakerId,
        speakerName: speechSpeaker,
        index: state.phase === 'speeches' ? state.speechIndex + 1 : 0,
        total: state.speechOrder.length,
        upcoming: speechUpcoming,
      },
      liveVotes: state.phase === 'voting' ? liveVoteCounts(state) : null,
      lastHealTarget,
      lastBlockTarget,
      voteWeight,
      allowAbstain: state.settings.allowAbstain,
      doctorSelfHeal: state.settings.doctorSelfHeal,
      showDeadRole: state.settings.showDeadRole,
      checkResults: state.checkResults[playerId] || [],
      // Мгновенная карточка проверки следопыта в текущую ночь (или последняя ночью)
      nightCheckResult: role === 'commissar'
        ? (state.nightCheckReveals?.[state.dayNumber]?.[playerId] ?? null)
        : null,
      // Серверные секунды: таймер считают по часам сервера, а не телефона
      phaseSecondsLeft: phaseSecondsLeftFor(state),
      phaseTotalSeconds: phaseTotalFor(state),
      myVote,
      phrase: state.currentPhrase,
      alivePlayers: aliveList,
      // Тёмный субтитр: чужую ночную смерть не показываем до общего раскрытия
      // (свою смерть игрок видит сразу — он и так мёртв)
      deadPlayers: state.deaths
        .filter(d => d.revealedAt === null || d.revealedAt <= Date.now() || d.userId === playerId)
        .map(d => ({
          userId: d.userId, nickname: d.nickname, cause: d.cause,
        })),
      winner: state.winner,
      allRoles: state.finished ? Object.entries(state.assignments).map(([uid, r]) => ({
        userId: Number(uid), role: r,
        roleName: ROLES[r].name,
        isMafia: ROLES[r].team === 'mafia',
      })) : undefined,
      allPlayers: state.players.map(pp => ({ userId: pp.userId, nickname: pp.nickname })),
      myStats: state.stats[playerId] || emptyStats(),
      // Настройки ставок лобби (для экрана мёртвого игрока): текущий процент зависит от ночи
      bets: betsView(state),
    };
  },

  isFinished(state: AulState) { return state.finished; },

  // Контекст матча для триггерных достижений (оценивается на сервере)
  getMatchContext(state: AulState) {
    return {
      gameModuleId: 'mountain_aul',
      playerCount: state.players.length,
      winner: state.winner,
      players: state.players.map(p => {
        const role = state.assignments[p.userId];
        const death = state.deaths.find(d => d.userId === p.userId);
        return {
          userId: p.userId,
          role,
          team: ROLES[role].team,
          survived: isAlive(state, p.userId),
          deathDay: death ? death.dayNumber : null,
          deathCause: death ? death.cause : null,
          exiledByVote: death ? death.cause === 'vote' : false,
        };
      }),
      nights: state.nightHistory,
      votes: state.voteHistory.map(v => {
        const er = v.eliminated !== null ? state.assignments[v.eliminated] : null;
        return {
          ...v,
          eliminatedRole: er,
          eliminatedTeam: er ? ROLES[er].team : null,
        };
      }),
      checks: state.checkResults,
    };
  },

  getResults(state: AulState): MatchResult[] {
    const winner = state.winner;
    const n = state.players.length;

    // Место: победители — 1-е; остальные: выжившие выше погибших,
    // погибшие — в порядке убывания даты смерти (дольше продержался — выше место)
    const sorted = [...state.players].sort((a, b) => {
      const winA = (winner === 'town' && ROLES[state.assignments[a.userId]].team === 'town')
        || (winner === 'mafia' && ROLES[state.assignments[a.userId]].team === 'mafia');
      const winB = (winner === 'town' && ROLES[state.assignments[b.userId]].team === 'town')
        || (winner === 'mafia' && ROLES[state.assignments[b.userId]].team === 'mafia');
      if (winA !== winB) return winA ? -1 : 1;
      if (winA) return 0; // победители равны
      const aliveA = isAlive(state, a.userId);
      const aliveB = isAlive(state, b.userId);
      if (aliveA !== aliveB) return aliveA ? -1 : 1;
      if (!aliveA) {
        const deathA = state.deaths.find(d => d.userId === a.userId)?.dayNumber ?? 0;
        const deathB = state.deaths.find(d => d.userId === b.userId)?.dayNumber ?? 0;
        if (deathA !== deathB) return deathB - deathA; // позже умер — выше
      }
      return 0;
    });

    return sorted.map((p, idx) => {
      const role = state.assignments[p.userId];
      const isWin = (winner === 'town' && ROLES[role].team === 'town')
        || (winner === 'mafia' && ROLES[role].team === 'mafia');
      const survived = isAlive(state, p.userId);
      const death = state.deaths.find(d => d.userId === p.userId);
      const st = state.stats[p.userId] || emptyStats();
      // Очки: победа 10, выживание +2, бонусы за активные роли
      const score = (isWin ? 10 : 0) + (survived ? 2 : 0)
        + Math.min(st.correctChecks, 3)
        + st.saves * 2
        + Math.min(st.kills, 5);
      return {
        userId: p.userId,
        place: isWin ? 1 : (winner === null ? n : idx + 1),
        score,
        stats: {
          role,
          isMafia: ROLES[role].team === 'mafia',
          survived,
          daysPlayed: state.dayNumber,
          causeOfDeath: death?.cause || null,
          deathDay: death?.dayNumber || null,
          won: isWin,
          kills: st.kills,
          heals: st.heals,
          saves: st.saves,
          checks: st.checks,
          correctChecks: st.correctChecks,
          blocks: st.blocks,
          votes: st.votes,
        },
      };
    });
  },
};

function buildStatsSummary(state: AulState) {
  return state.players.map(p => {
    const role = state.assignments[p.userId];
    const st = state.stats[p.userId] || emptyStats();
    return {
      userId: p.userId,
      nickname: p.nickname,
      role,
      roleName: ROLES[role].name,
      emoji: ROLES[role].emoji,
      icon: ROLES[role].icon,
      isMafia: ROLES[role].team === 'mafia',
      survived: isAlive(state, p.userId),
      ...st,
    };
  });
}

/** Разбор матча после финала: ночные шёпоты (кто кому что сделал),
 *  дневные голосования «кто за кого», состав и итоги.
 *  Показывается на ТВ после победителя — новички учатся, компания обсуждает. */
function buildMatchRecap(state: AulState) {
  const nameOf = (uid: number | null) => uid === null ? null : (playerById(state, uid)?.nickname ?? null);

  const nights = state.nightHistory.map(n => {
    const whispers: Array<{
      actorId: number; actorName: string; actorRole: RoleId; actorRoleName: string; actorEmoji: string;
      targetId: number; targetName: string;
      verb: string; blocked: boolean; checkIsMafia?: boolean; savedLife?: boolean;
    }> = [];
    const addWhispers = (recs: Array<{ id: number; target: number; blocked?: boolean }>, role: RoleId, verb: string) => {
      for (const r of recs) {
        const rd = ROLES[role];
        const w: any = {
          actorId: r.id, actorName: nameOf(r.id),
          actorRole: role, actorRoleName: rd.name, actorEmoji: rd.emoji,
          targetId: r.target, targetName: nameOf(r.target),
          verb, blocked: r.blocked === true,
        };
        if (role === 'commissar') {
          const res = (state.checkResults[r.id] || []).find(
            c => c.targetId === r.target && c.dayNumber === n.dayNumber);
          if (res) w.checkIsMafia = res.isMafia;
        }
        if (role === 'doctor' && n.saved && n.killTarget === r.target) w.savedLife = true;
        whispers.push(w);
      }
    };
    addWhispers(n.mafiaActions, 'mafia', 'шепнул: убрать');
    addWhispers(n.doctorActions, 'doctor', 'шепнул: лечить');
    addWhispers(n.commissarActions, 'commissar', 'шепнул: проверить');
    addWhispers(n.mistressActions, 'mistress', 'шепнула: запутать');
    return {
      dayNumber: n.dayNumber,
      whispers,
      killTarget: n.killTarget, killTargetName: nameOf(n.killTarget),
      killed: n.killed, killedName: nameOf(n.killed),
      saved: n.saved,
    };
  });

  const votes = state.voteHistory.map(v => ({
    dayNumber: v.dayNumber,
    cast: Object.entries(v.cast).map(([voterId, t]) => {
      const vid = Number(voterId);
      return {
        voterId: vid, voterName: nameOf(vid),
        targetId: t as number | null, targetName: nameOf(t as number | null),
        weight: state.assignments[vid] === 'tamada' ? TAMADA_VOTE_WEIGHT : 1,
      };
    }).sort((a, b) => String(a.voterName).localeCompare(String(b.voterName))),
    eliminated: v.eliminated, eliminatedName: nameOf(v.eliminated),
    eliminatedRoleName: v.eliminated !== null ? ROLES[state.assignments[v.eliminated]].name : null,
    eliminatedIsMafia: v.eliminated !== null ? ROLES[state.assignments[v.eliminated]].team === 'mafia' : null,
    unanimous: v.unanimous,
  }));

  const roster = state.players.map(p => {
    const role = state.assignments[p.userId];
    const d = state.deaths.find(x => x.userId === p.userId);
    return {
      userId: p.userId, nickname: p.nickname,
      role, roleName: ROLES[role].name, emoji: ROLES[role].emoji, icon: ROLES[role].icon,
      isMafia: ROLES[role].team === 'mafia',
      survived: !d, cause: d?.cause ?? null, deathDay: d?.dayNumber ?? null,
    };
  });

  return { winner: state.winner, days: state.dayNumber, nights, votes, roster };
}

export default game;
