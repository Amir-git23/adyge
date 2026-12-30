/**
 * Модуль игры «Шашки» (русские шашки) для платформы «Адыгэ».
 * Правила — в engine.ts. Здесь: часы (Фишер), действия игроков, ничьи, Армагеддон,
 * публичные/приватные вьюхи и события. Форма данных повторяет шахматный контракт
 * (agent-ctx/3-chess-contract.md), чтобы телефон, ТВ, турниры и эфир работали с шашками
 * так же, как с шахматами: стороны w/b, board[64], clocks, history, result.
 * Контракт шашек — agent-ctx/5-checkers-contract.md.
 */
import crypto from 'node:crypto';
import type { GameModule, PlayerInfo, GameEvent, MatchResult } from '../../shared/src/index.ts';
import {
  type Color,
  type Piece,
  type Position,
  type Move,
  initialPosition,
  legalMoves,
  makeMove,
  moveNotation,
  positionKey,
  pieceCounts,
  parsePosition,
  colorOf,
  isKing,
  captureSequencesFrom,
  quietMoves,
} from './engine.ts';

export type GameStatus = 'playing' | 'finished';
export type CheckersReason =
  | 'captured_all' | 'blocked' | 'resign' | 'timeout'
  | 'threefold' | 'fivefold' | 'quiet15' | 'agreement' | 'armageddon';

export interface CheckersSettings {
  baseMinutes: number;
  incrementSeconds: number;
  whiteUserId: number | null;
  tiebreak: boolean;
  armageddon: { whiteMinutes: number; blackMinutes: number };
  tournamentId: number | null;
  roundNumber: number | null;
  tableNumber: number | null;
}

export const DEFAULT_SETTINGS: CheckersSettings = {
  baseMinutes: 10,
  incrementSeconds: 5,
  whiteUserId: null,
  tiebreak: false,
  armageddon: { whiteMinutes: 3, blackMinutes: 2 },
  tournamentId: null,
  roundNumber: null,
  tableNumber: null,
};

export interface CheckersResult {
  winner: 'w' | 'b' | 'draw';
  reason: string;
  reasonText: string;
}

export interface HistoryEntry {
  san: string;
  from: number;
  to: number;
  color: Color;
  clockAfter: number;
  timeSpent: number;
  /** число побитых шашек (0 — тихий ход) */
  captured: number;
  promotion: boolean;
}

/** 15 ходов каждой стороной одними дамками без взятия и движения простых = 30 полуходов */
export const QUIET_KING_PLIES_DRAW = 30;

export interface CheckersState {
  players: Array<{ userId: number; nickname: string; color: Color }>;
  whiteUserId: number | null;
  blackUserId: number | null;
  pos: Position;
  history: HistoryEntry[];
  keys: string[];
  quietPlies: number;
  clocks: { w: number; b: number } | null;
  turnStartedAt: number | null;
  baseMinutes: number;
  incrementSeconds: number;
  status: GameStatus;
  result: CheckersResult | null;
  drawOffer: { byColor: Color } | null;
  lastMove: { from: number; to: number; path: number[] } | null;
  /** сколько шашек побрала каждая сторона */
  captured: { w: number; b: number };
  tiebreak: boolean;
  armageddon: { whiteMinutes: number; blackMinutes: number } | null;
  tournament: { id: number; roundNumber: number; tableNumber: number } | null;
  createdAt: number;
  lastError: { message: string; at: number; userId: number } | null;
}

export interface CheckersPublicView {
  game: 'checkers';
  variant: 'russian';
  board: (Piece | null)[];
  turn: Color;
  players: Array<{ userId: number; nickname: string; color: Color }>;
  white: { userId: number; nickname: string } | null;
  black: { userId: number; nickname: string } | null;
  clocks: { w: number; b: number } | null;
  turnStartedAt: number | null;
  serverNow: number;
  timeControl: { baseMinutes: number; incrementSeconds: number } | null;
  status: GameStatus;
  result: CheckersResult | null;
  lastMove: { from: number; to: number; path: number[] } | null;
  /** у ходящей стороны есть только взятия (обязательное взятие) */
  mustCapture: boolean;
  history: HistoryEntry[];
  moveNumber: number;
  captured: { w: number; b: number };
  pieces: { w: number; b: number };
  drawOffer: { byColor: Color } | null;
  tiebreak: boolean;
  armageddon: { whiteMinutes: number; blackMinutes: number } | null;
  tournament: { id: number; roundNumber: number; tableNumber: number } | null;
  createdAt: number;
}

export interface PrivateLegalMove {
  from: number;
  to: number;
  path: number[];
  captured: number;
  capture: boolean;
  promotes: boolean;
}

export interface CheckersPrivateView {
  game: 'checkers';
  color: Color | null;
  isMyTurn: boolean;
  legalMoves: PrivateLegalMove[];
  mustCapture: boolean;
  drawOfferFromOpponent: boolean;
  canOfferDraw: boolean;
  canClaimThreefold: boolean;
  repetitionCount: number;
  myClock: number | null;
  oppClock: number | null;
  serverNow: number;
  lastError: { message: string; at: number } | null;
}

const REASON_TEXT: Record<string, string> = {
  captured_all: 'Все шашки соперника взяты',
  blocked: 'У соперника нет ходов',
  resign: 'Сдача партии',
  timeout: 'Истекло время',
  threefold: 'Троекратное повторение позиции',
  fivefold: 'Пятикратное повторение позиции',
  quiet15: '15 ходов дамками без взятия',
  agreement: 'Ничья по соглашению сторон',
  armageddon: 'Армагеддон: ничья — победа чёрных',
};

const ERR_NOT_YOUR_TURN = 'Не ваш ход';
const ERR_ILLEGAL_MOVE = 'Недопустимый ход';
const ERR_MUST_CAPTURE = 'Взятие обязательно — побейте шашку соперника';
const ERR_NOT_MAX = 'Нужно побить больше шашек — выберите взятие наибольшей длины';
const ERR_PATH = 'Уточните путь взятия';
const ERR_NO_OFFER = 'Соперник не предлагал ничью';
const ERR_OFFER_EXISTS = 'Соперник уже предлагает ничью — примите или отклоните';
const ERR_OFFER_REPEAT = 'Вы уже предложили ничью';
const ERR_NOT_ON_TURN = 'Заявить о ничьей может только тот, чей ход';
const ERR_NO_THREEFOLD = 'Позиция ещё не повторилась трижды';
const ERR_UNKNOWN = 'Неизвестное действие';

function numOr(v: unknown, def: number, min: number, max: number): number {
  const n = typeof v === 'number' ? v : parseInt(String(v), 10);
  if (!Number.isFinite(n)) return def;
  return Math.max(min, Math.min(max, n));
}

function optionalNum(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function mergeSettings(raw: Record<string, any> | null | undefined): CheckersSettings {
  const r = raw || {};
  const arm = r.armageddon && typeof r.armageddon === 'object' ? r.armageddon : {};
  return {
    baseMinutes: numOr(r.baseMinutes, DEFAULT_SETTINGS.baseMinutes, 0, 180),
    incrementSeconds: numOr(r.incrementSeconds, DEFAULT_SETTINGS.incrementSeconds, 0, 60),
    whiteUserId: optionalNum(r.whiteUserId),
    tiebreak: r.tiebreak === true,
    armageddon: {
      whiteMinutes: numOr(arm.whiteMinutes, DEFAULT_SETTINGS.armageddon.whiteMinutes, 1, 60),
      blackMinutes: numOr(arm.blackMinutes, DEFAULT_SETTINGS.armageddon.blackMinutes, 1, 60),
    },
    tournamentId: optionalNum(r.tournamentId),
    roundNumber: optionalNum(r.roundNumber),
    tableNumber: optionalNum(r.tableNumber),
  };
}

function otherColor(c: Color): Color {
  return c === 'w' ? 'b' : 'w';
}

function playerByColor(state: CheckersState, color: Color) {
  return state.players.find(p => p.color === color) ?? null;
}

function repetitionCount(state: CheckersState): number {
  const key = state.keys[state.keys.length - 1];
  let n = 0;
  for (const k of state.keys) if (k === key) n++;
  return n;
}

// ─── Завершение партии ───────────────────────────────────────────────────────

function finish(state: CheckersState, winner: 'w' | 'b' | 'draw', reason: string, events: GameEvent[]): void {
  state.status = 'finished';
  state.result = { winner, reason, reasonText: REASON_TEXT[reason] ?? reason };
  state.drawOffer = null;
  state.turnStartedAt = null;
  events.push({ type: 'finished', data: { result: state.result } });
}

/** Ничья по правилам; в Армагеддоне любая ничья — победа чёрных */
function finishDraw(state: CheckersState, reason: string, events: GameEvent[]): void {
  if (state.tiebreak) {
    finish(state, 'b', 'armageddon', events);
    return;
  }
  events.push({ type: 'draw', data: { reason, reasonText: REASON_TEXT[reason] ?? reason } });
  finish(state, 'draw', reason, events);
}

function finishByTimeout(state: CheckersState, events: GameEvent[]): void {
  const flagged = state.pos.turn;
  if (state.clocks) state.clocks[flagged] = 0;
  events.push({ type: 'timeout', data: { color: flagged, byUserId: playerByColor(state, flagged)?.userId ?? null, draw: false } });
  finish(state, otherColor(flagged), 'timeout', events);
}

/** Ошибка отправителю: событие `error` + lastError для приватной вьюхи (видит только провинившийся) */
function fail(state: CheckersState, userId: number, message: string, now: number, events: GameEvent[]): void {
  const at = state.lastError && state.lastError.at >= now ? state.lastError.at + 1 : now;
  state.lastError = { message, at, userId };
  events.push({ type: 'error', data: { message } });
}

// ─── Действия ────────────────────────────────────────────────────────────────

type Player = CheckersState['players'][number];

function doMove(state: CheckersState, me: Player, data: any, now: number, events: GameEvent[]): void {
  const pos = state.pos;
  if (me.color !== pos.turn) return fail(state, me.userId, ERR_NOT_YOUR_TURN, now, events);

  const from = Number(data?.from);
  const to = Number(data?.to);
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || from > 63 || to < 0 || to > 63) {
    return fail(state, me.userId, ERR_ILLEGAL_MOVE, now, events);
  }
  const colorOfPiece = colorOf(pos.board[from]);
  if (colorOfPiece !== me.color) return fail(state, me.userId, ERR_ILLEGAL_MOVE, now, events);

  const legal = legalMoves(pos);
  let candidates = legal.filter(m => m.from === from && m.to === to);
  if (candidates.length === 0) {
    // Объясняем причину: тихий ход при обязательном взятии; взято меньше шашек, чем можно; либо ход неверен
    const piece = pos.board[from];
    const quietOk = !!piece && quietMoves(pos).some(m => m.from === from && m.to === to);
    if (quietOk && legal.some(m => m.captured.length > 0)) {
      return fail(state, me.userId, ERR_MUST_CAPTURE, now, events);
    }
    if (captureSequencesFrom(pos.board, from).length > 0) {
      return fail(state, me.userId, ERR_NOT_MAX, now, events);
    }
    return fail(state, me.userId, ERR_ILLEGAL_MOVE, now, events);
  }
  // несколько маршрутов взятия с теми же началом и концом — клиент присылает путь целиком
  if (candidates.length > 1) {
    const rawPath = Array.isArray(data?.path) ? data.path.map(Number) : null;
    if (rawPath) {
      const exact = candidates.find(m => m.path.length === rawPath.length && m.path.every((s, i) => s === rawPath[i]));
      if (exact) candidates = [exact];
    }
    if (candidates.length > 1) return fail(state, me.userId, ERR_PATH, now, events);
  }
  const move = candidates[0];

  const color = pos.turn;
  const notation = moveNotation(move);
  let timeSpent = 0;
  if (state.clocks && state.turnStartedAt !== null) {
    timeSpent = Math.max(0, now - state.turnStartedAt);
    state.clocks[color] = Math.max(0, state.clocks[color] - timeSpent + state.incrementSeconds * 1000);
  }
  const clockAfter = state.clocks ? state.clocks[color] : 0;
  const wasKing = isKing(pos.board[move.from]);

  state.pos = makeMove(pos, move);
  if (move.captured.length) state.captured[color] += move.captured.length;
  state.history.push({ san: notation, from: move.from, to: move.to, color, clockAfter, timeSpent, captured: move.captured.length, promotion: move.promotes });
  state.lastMove = { from: move.from, to: move.to, path: [...move.path] };
  state.keys.push(positionKey(state.pos));
  // счётчик «тихих» полуходов дамками: взятие или ход простой сбрасывают его
  state.quietPlies = move.captured.length > 0 || !wasKing ? 0 : state.quietPlies + 1;

  events.push({
    type: 'move',
    data: {
      san: notation, color, from: move.from, to: move.to, path: [...move.path],
      captured: move.captured.length, promotion: move.promotes,
      clockAfter: state.clocks ? { ...state.clocks } : null,
      moveNumber: state.history.length,
    },
  });
  if (move.promotes) events.push({ type: 'promotion', data: { color, square: move.to } });

  // Ход соперника — неявный отказ от ожидавшего предложения ничьей
  if (state.drawOffer && state.drawOffer.byColor !== color) {
    state.drawOffer = null;
    events.push({ type: 'draw_declined', data: { byColor: color } });
  }

  // Конец партии: у соперника нет ни одного хода (все шашки взяты или закрыты)
  const opponent = otherColor(color);
  const oppMoves = legalMoves(state.pos);
  if (oppMoves.length === 0) {
    const counts = pieceCounts(state.pos.board);
    finish(state, color, counts[opponent] === 0 ? 'captured_all' : 'blocked', events);
    return;
  }
  // Автоматические ничьи
  const repeats = repetitionCount(state);
  if (repeats >= 5) {
    finishDraw(state, 'fivefold', events);
    return;
  }
  if (state.quietPlies >= QUIET_KING_PLIES_DRAW) {
    finishDraw(state, 'quiet15', events);
    return;
  }
  state.turnStartedAt = state.clocks ? now : null;
}

function doOfferDraw(state: CheckersState, me: Player, now: number, events: GameEvent[]): void {
  if (state.drawOffer) {
    return fail(state, me.userId, state.drawOffer.byColor === me.color ? ERR_OFFER_REPEAT : ERR_OFFER_EXISTS, now, events);
  }
  state.drawOffer = { byColor: me.color };
  events.push({ type: 'draw_offered', data: { byColor: me.color, byUserId: me.userId } });
}

function doAcceptDraw(state: CheckersState, me: Player, now: number, events: GameEvent[]): void {
  if (!state.drawOffer || state.drawOffer.byColor === me.color) return fail(state, me.userId, ERR_NO_OFFER, now, events);
  state.drawOffer = null;
  finishDraw(state, 'agreement', events);
}

function doDeclineDraw(state: CheckersState, me: Player, now: number, events: GameEvent[]): void {
  if (!state.drawOffer || state.drawOffer.byColor === me.color) return fail(state, me.userId, ERR_NO_OFFER, now, events);
  state.drawOffer = null;
  events.push({ type: 'draw_declined', data: { byColor: me.color } });
}

function doClaimDraw(state: CheckersState, me: Player, data: any, now: number, events: GameEvent[]): void {
  if (me.color !== state.pos.turn) return fail(state, me.userId, ERR_NOT_ON_TURN, now, events);
  const type = data?.type;
  if (type === 'threefold') {
    if (repetitionCount(state) < 3) return fail(state, me.userId, ERR_NO_THREEFOLD, now, events);
    finishDraw(state, 'threefold', events);
    return;
  }
  fail(state, me.userId, 'Неизвестный тип заявления о ничьей', now, events);
}

function doResign(state: CheckersState, me: Player, events: GameEvent[]): void {
  events.push({ type: 'resign', data: { byColor: me.color, byUserId: me.userId } });
  finish(state, otherColor(me.color), 'resign', events);
}

const game: GameModule = {
  id: 'checkers',
  name: 'Шашки',
  version: '1.0.0',
  minPlayers: 2,
  maxPlayers: 2,

  settingsSchema: {
    baseMinutes: { type: 'number', default: 10, label: 'Время на партию (мин; 0 — без часов)' },
    incrementSeconds: { type: 'number', default: 5, label: 'Добавка на ход (сек)' },
    whiteUserId: { type: 'number', default: null, label: 'Белые (userId; пусто — случайно)' },
    tiebreak: { type: 'boolean', default: false, label: 'Армагеддон: ничья = победа чёрных' },
  },

  tournament: { winPoints: 1, drawPoints: 0.5, lossPoints: 0, tiebreakRematch: true, sides: true },

  createState(players: PlayerInfo[], options: Record<string, any>): CheckersState {
    const settings = mergeSettings(options);
    const now = Date.now();

    // Цвета: whiteUserId — принудительно, иначе случайно
    const forcedIdx = players.findIndex(p => p.userId === settings.whiteUserId);
    const firstIsWhite = forcedIdx >= 0 ? forcedIdx === 0 : crypto.randomInt(2) === 0;
    const slots = players.map((p, i) => ({
      userId: p.userId,
      nickname: p.nickname,
      color: ((i === 0) === firstIsWhite ? 'w' : 'b') as Color,
    }));

    const pos: Position = typeof options?.position === 'string' && options.position.trim()
      ? parsePosition(String(options.position).trim().split(/\s+/), (options.turn === 'b' ? 'b' : 'w'))
      : initialPosition();

    // Часы: Армагеддон — без добавки, с разным временем; 0 минут — без часов
    let clocks: { w: number; b: number } | null = null;
    let armageddon: CheckersState['armageddon'] = null;
    let baseMinutes = settings.baseMinutes;
    let incrementSeconds = settings.incrementSeconds;
    if (settings.tiebreak) {
      armageddon = { ...settings.armageddon };
      baseMinutes = armageddon.whiteMinutes;
      incrementSeconds = 0;
      clocks = { w: armageddon.whiteMinutes * 60000, b: armageddon.blackMinutes * 60000 };
    } else if (settings.baseMinutes > 0) {
      clocks = { w: settings.baseMinutes * 60000, b: settings.baseMinutes * 60000 };
    }

    return {
      players: slots,
      whiteUserId: slots.find(p => p.color === 'w')?.userId ?? null,
      blackUserId: slots.find(p => p.color === 'b')?.userId ?? null,
      pos,
      history: [],
      keys: [positionKey(pos)],
      quietPlies: 0,
      clocks,
      turnStartedAt: clocks ? now : null,
      baseMinutes,
      incrementSeconds,
      status: 'playing',
      result: null,
      drawOffer: null,
      lastMove: null,
      captured: { w: 0, b: 0 },
      tiebreak: settings.tiebreak,
      armageddon,
      tournament: settings.tournamentId !== null
        ? { id: settings.tournamentId, roundNumber: settings.roundNumber ?? 0, tableNumber: settings.tableNumber ?? 0 }
        : null,
      createdAt: now,
      lastError: null,
    };
  },

  onAction(state: CheckersState, playerId: number, action: string, data: any): { state: CheckersState; events: GameEvent[] } {
    const events: GameEvent[] = [];
    if (state.status === 'finished') return { state, events: [] };
    const me = state.players.find(p => p.userId === playerId);
    if (!me) return { state, events: [] };

    // Сначала флаг: если время стороны, которой ходить, истекло — любое действие игнорируется
    const now = Date.now();
    if (state.clocks && state.turnStartedAt !== null && now >= state.turnStartedAt + state.clocks[state.pos.turn]) {
      finishByTimeout(state, events);
      return { state, events };
    }

    switch (action) {
      case 'move': doMove(state, me, data, now, events); break;
      case 'offer_draw': doOfferDraw(state, me, now, events); break;
      case 'accept_draw': doAcceptDraw(state, me, now, events); break;
      case 'decline_draw': doDeclineDraw(state, me, now, events); break;
      case 'claim_draw': doClaimDraw(state, me, data, now, events); break;
      case 'resign': doResign(state, me, events); break;
      default: fail(state, me.userId, ERR_UNKNOWN, now, events);
    }
    return { state, events };
  },

  onTick(state: CheckersState, now: number): { state: CheckersState; events: GameEvent[] } {
    if (state.status === 'finished' || !state.clocks || state.turnStartedAt === null) return { state, events: [] };
    if (now < state.turnStartedAt + state.clocks[state.pos.turn]) return { state, events: [] };
    const events: GameEvent[] = [];
    finishByTimeout(state, events);
    return { state, events };
  },

  getPublicView(state: CheckersState): CheckersPublicView {
    const turn = state.pos.turn;
    const white = playerByColor(state, 'w');
    const black = playerByColor(state, 'b');
    const counts = pieceCounts(state.pos.board);
    const playing = state.status === 'playing';
    const moves = playing ? legalMoves(state.pos) : [];
    return {
      game: 'checkers',
      variant: 'russian',
      board: state.pos.board,
      turn,
      players: state.players.map(p => ({ userId: p.userId, nickname: p.nickname, color: p.color })),
      white: white ? { userId: white.userId, nickname: white.nickname } : null,
      black: black ? { userId: black.userId, nickname: black.nickname } : null,
      clocks: state.clocks ? { ...state.clocks } : null,
      turnStartedAt: state.turnStartedAt,
      serverNow: Date.now(),
      timeControl: state.clocks ? { baseMinutes: state.baseMinutes, incrementSeconds: state.incrementSeconds } : null,
      status: state.status,
      result: state.result,
      lastMove: state.lastMove,
      mustCapture: moves.length > 0 && moves[0].captured.length > 0,
      history: state.history,
      moveNumber: state.history.length + 1,
      captured: { w: state.captured.w, b: state.captured.b },
      pieces: counts,
      drawOffer: state.drawOffer,
      tiebreak: state.tiebreak,
      armageddon: state.armageddon,
      tournament: state.tournament,
      createdAt: state.createdAt,
    };
  },

  getPrivateView(state: CheckersState, playerId: number): CheckersPrivateView {
    const me = state.players.find(p => p.userId === playerId) ?? null;
    const myTurn = state.status === 'playing' && me !== null && me.color === state.pos.turn;

    const moves: PrivateLegalMove[] = [];
    if (myTurn) {
      for (const m of legalMoves(state.pos)) {
        moves.push({ from: m.from, to: m.to, path: [...m.path], captured: m.captured.length, capture: m.captured.length > 0, promotes: m.promotes });
      }
    }

    const repeats = repetitionCount(state);
    const playing = state.status === 'playing';
    const lastError = state.lastError && me && state.lastError.userId === me.userId
      ? { message: state.lastError.message, at: state.lastError.at }
      : null;
    return {
      game: 'checkers',
      color: me?.color ?? null,
      isMyTurn: myTurn,
      legalMoves: moves,
      mustCapture: myTurn && moves.length > 0 && moves[0].capture,
      drawOfferFromOpponent: playing && !!me && !!state.drawOffer && state.drawOffer.byColor !== me.color,
      canOfferDraw: playing && !state.drawOffer,
      canClaimThreefold: myTurn && repeats >= 3,
      repetitionCount: repeats,
      myClock: me && state.clocks ? state.clocks[me.color] : null,
      oppClock: me && state.clocks ? state.clocks[otherColor(me.color)] : null,
      serverNow: Date.now(),
      lastError,
    };
  },

  isFinished(state: CheckersState) {
    return state.status === 'finished';
  },

  getResults(state: CheckersState): MatchResult[] {
    const result = state.result;
    if (state.status !== 'finished' || !result) return [];
    const moves = Math.ceil(state.history.length / 2);
    return state.players.map((p): MatchResult => {
      if (result.winner === 'draw') {
        return { userId: p.userId, place: 1, draw: true, score: 0.5, stats: { color: p.color, result: 'draw', reason: result.reason, reasonText: result.reasonText, moves, captured: state.captured[p.color] } };
      }
      const won = p.color === result.winner;
      return {
        userId: p.userId,
        place: won ? 1 : 2,
        score: won ? 1 : 0,
        stats: { color: p.color, result: won ? 'win' : 'loss', reason: result.reason, reasonText: result.reasonText, moves, captured: state.captured[p.color] },
      };
    });
  },

  // Контекст матча для триггерных достижений
  getMatchContext(state: CheckersState) {
    return {
      gameModuleId: 'checkers',
      winner: state.result?.winner ?? null,
      reason: state.result?.reason ?? null,
      moves: state.history.length,
      tiebreak: state.tiebreak,
      players: state.players.map(p => ({
        userId: p.userId,
        color: p.color,
        result: state.result ? (state.result.winner === 'draw' ? 'draw' : state.result.winner === p.color ? 'win' : 'loss') : null,
      })),
    };
  },
};

export default game;
