/**
 * Модуль игры «Шахматы» для платформы «Адыгэ».
 * Контракт данных: agent-ctx/3-chess-contract.md. Правила — в engine.ts (ФИДЕ + Chess960).
 * Здесь: часы (Фишер), действия игроков, ничьи, Армагеддон, публичные/приватные вьюхи и события.
 */
import crypto from 'node:crypto';
import type { GameModule, PlayerInfo, GameEvent, MatchResult } from '../../shared/src/index.ts';
import {
  type Color,
  type Position,
  type Move,
  initialPosition,
  startPosition960,
  legalMoves,
  makeMove,
  inCheck,
  san,
  positionKey,
  hasInsufficientMaterial,
  canCheckmate,
  boardStatus,
  parseFen,
} from './engine.ts';

export type Variant = 'standard' | '960';
export type GameStatus = 'playing' | 'finished';
export type ChessReason =
  | 'checkmate' | 'resign' | 'timeout'
  | 'stalemate' | 'threefold' | 'fivefold' | 'fifty' | 'seventyfive' | 'insufficient' | 'agreement'
  | 'armageddon';

export interface ChessSettings {
  baseMinutes: number;        // 0 — без часов
  incrementSeconds: number;   // добавка Фишера после каждого хода
  variant: Variant;
  whiteUserId: number | null; // null — случайно
  tiebreak: boolean;          // Армагеддон: ничья = победа чёрных
  armageddon: { whiteMinutes: number; blackMinutes: number };
  tournamentId: number | null;
  roundNumber: number | null;
  tableNumber: number | null;
}

export const DEFAULT_SETTINGS: ChessSettings = {
  baseMinutes: 10,
  incrementSeconds: 5,
  variant: 'standard',
  whiteUserId: null,
  tiebreak: false,
  armageddon: { whiteMinutes: 3, blackMinutes: 2 },
  tournamentId: null,
  roundNumber: null,
  tableNumber: null,
};

export interface ChessResult {
  winner: 'w' | 'b' | 'draw';
  reason: string;
  reasonText: string;
}

export interface HistoryEntry {
  san: string;
  from: number;
  to: number;
  color: Color;
  clockAfter: number; // мс, оставшееся время ходившего после хода (0 — без часов)
  timeSpent: number;  // мс на обдумывание (0 — без часов)
}

export interface ChessState {
  players: Array<{ userId: number; nickname: string; color: Color }>;
  whiteUserId: number | null;
  blackUserId: number | null;
  variant: Variant;
  pos: Position;
  startFen: string | null;
  history: HistoryEntry[];
  /** ключи позиций (включая стартовую) — для правила повтора */
  keys: string[];
  clocks: { w: number; b: number } | null;
  /** мс, серверное время старта часов стороны, которой ходить */
  turnStartedAt: number | null;
  baseMinutes: number;
  incrementSeconds: number;
  status: GameStatus;
  result: ChessResult | null;
  drawOffer: { byColor: Color } | null;
  lastMove: { from: number; to: number } | null;
  /** побитые фигуры по цветам взявших (род фигуры строчными) */
  captured: { w: string[]; b: string[] };
  tiebreak: boolean;
  armageddon: { whiteMinutes: number; blackMinutes: number } | null;
  tournament: { id: number; roundNumber: number; tableNumber: number } | null;
  createdAt: number;
  lastError: { message: string; at: number; userId: number } | null;
}

export interface ChessPublicView {
  game: 'chess';
  variant: Variant;
  startFen: string | null;
  board: (string | null)[];
  turn: Color;
  players: Array<{ userId: number; nickname: string; color: Color }>;
  white: { userId: number; nickname: string } | null;
  black: { userId: number; nickname: string } | null;
  clocks: { w: number; b: number } | null;
  turnStartedAt: number | null;
  serverNow: number;
  timeControl: { baseMinutes: number; incrementSeconds: number } | null;
  status: GameStatus;
  result: ChessResult | null;
  lastMove: { from: number; to: number } | null;
  check: boolean;
  checkSquare: number | null;
  history: HistoryEntry[];
  moveNumber: number;
  captured: { w: string[]; b: string[] };
  material: { w: number; b: number };
  drawOffer: { byColor: Color } | null;
  tiebreak: boolean;
  armageddon: { whiteMinutes: number; blackMinutes: number } | null;
  tournament: { id: number; roundNumber: number; tableNumber: number } | null;
  createdAt: number;
}

export interface PrivateLegalMove {
  from: number;
  to: number;
  promotions?: Array<'q' | 'r' | 'b' | 'n'>;
  capture: boolean;
  /** рокировка: король идёт на `to`, ладья встаёт на f/d своей горизонтали */
  castle?: 'K' | 'Q';
}

export interface ChessPrivateView {
  game: 'chess';
  color: Color | null;
  isMyTurn: boolean;
  legalMoves: PrivateLegalMove[];
  drawOfferFromOpponent: boolean;
  canOfferDraw: boolean;
  canClaimThreefold: boolean;
  canClaimFifty: boolean;
  repetitionCount: number;
  myClock: number | null;
  oppClock: number | null;
  serverNow: number;
  lastError: { message: string; at: number } | null;
}

const REASON_TEXT: Record<string, string> = {
  checkmate: 'Мат',
  resign: 'Сдача партии',
  timeout: 'Истекло время',
  stalemate: 'Пат',
  threefold: 'Троекратное повторение позиции',
  fivefold: 'Пятикратное повторение позиции',
  fifty: 'Правило 50 ходов',
  seventyfive: 'Правило 75 ходов',
  insufficient: 'Недостаточно материала для мата',
  agreement: 'Ничья по соглашению сторон',
  armageddon: 'Армагеддон: ничья — победа чёрных',
};

const PROMOTION_PIECES = ['q', 'r', 'b', 'n'];
const PIECE_VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

const ERR_NOT_YOUR_TURN = 'Не ваш ход';
const ERR_ILLEGAL_MOVE = 'Недопустимый ход';
const ERR_PROMOTION_REQUIRED = 'Выберите фигуру, в которую превращается пешка';
const ERR_BAD_PROMOTION = 'Неверная фигура для превращения';
const ERR_NO_OFFER = 'Соперник не предлагал ничью';
const ERR_OFFER_EXISTS = 'Соперник уже предлагает ничью — примите или отклоните';
const ERR_OFFER_REPEAT = 'Вы уже предложили ничью';
const ERR_NOT_ON_TURN = 'Заявить о ничьей может только тот, чей ход';
const ERR_NO_THREEFOLD = 'Позиция ещё не повторилась трижды';
const ERR_NO_FIFTY = 'Ещё не сделано 50 ходов подряд без взятия и хода пешки';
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

export function mergeSettings(raw: Record<string, any> | null | undefined): ChessSettings {
  const r = raw || {};
  const arm = r.armageddon && typeof r.armageddon === 'object' ? r.armageddon : {};
  return {
    baseMinutes: numOr(r.baseMinutes, DEFAULT_SETTINGS.baseMinutes, 0, 180),
    incrementSeconds: numOr(r.incrementSeconds, DEFAULT_SETTINGS.incrementSeconds, 0, 60),
    variant: r.variant === '960' ? '960' : 'standard',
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

function other(c: Color): Color {
  return c === 'w' ? 'b' : 'w';
}

function playerByColor(state: ChessState, color: Color) {
  return state.players.find(p => p.color === color) ?? null;
}

/** Сколько раз текущая позиция встречалась в партии (включая текущее вхождение) */
function repetitionCount(state: ChessState): number {
  const key = state.keys[state.keys.length - 1];
  let n = 0;
  for (const k of state.keys) if (k === key) n++;
  return n;
}

function materialOf(board: (string | null)[], color: Color): number {
  let total = 0;
  for (const p of board) {
    if (p === null) continue;
    if ((p.charCodeAt(0) < 90) !== (color === 'w')) continue;
    total += PIECE_VALUE[String.fromCharCode(p.charCodeAt(0) | 32)] || 0;
  }
  return total;
}

function findKing(board: (string | null)[], color: Color): number {
  return board.indexOf(color === 'w' ? 'K' : 'k');
}

/** Клетка ладьи, участвующей в рокировке `side` (король стоит на `kingFrom`) */
function castlingRookSquare(pos: Position, color: Color, side: 'K' | 'Q', kingFrom: number): number {
  const rank = color === 'w' ? 0 : 7;
  const kf = kingFrom & 7;
  for (const r of pos.castling) {
    if ((r >> 3) !== rank) continue;
    if (side === 'K' ? (r & 7) > kf : (r & 7) < kf) return r;
  }
  return -1;
}

// ─── Завершение партии ───────────────────────────────────────────────────────

function finish(state: ChessState, winner: 'w' | 'b' | 'draw', reason: string, events: GameEvent[]): void {
  state.status = 'finished';
  state.result = { winner, reason, reasonText: REASON_TEXT[reason] ?? reason };
  state.drawOffer = null;
  state.turnStartedAt = null;
  events.push({ type: 'finished', data: { result: state.result } });
}

/** Ничья по правилам; в Армагеддоне любая ничья — победа чёрных */
function finishDraw(state: ChessState, reason: string, events: GameEvent[]): void {
  if (state.tiebreak) {
    finish(state, 'b', 'armageddon', events);
    return;
  }
  events.push({ type: 'draw', data: { reason, reasonText: REASON_TEXT[reason] ?? reason } });
  finish(state, 'draw', reason, events);
}

/**
 * Флаг упал у стороны, которой ходить: поражение, либо ничья, если сопернику нечем поставить мат (ФИДЕ 6.9).
 * В Армагеддоне такая «ничья» — победа чёрных, поэтому draw: false (флаг говорит об исходе партии).
 */
function finishByTimeout(state: ChessState, events: GameEvent[]): void {
  const flagged = state.pos.turn;
  const opponent = other(flagged);
  const draw = !canCheckmate(state.pos.board, opponent);
  if (state.clocks) state.clocks[flagged] = 0;
  events.push({
    type: 'timeout',
    data: { color: flagged, byUserId: playerByColor(state, flagged)?.userId ?? null, draw: draw && !state.tiebreak },
  });
  if (draw) finishDraw(state, 'timeout', events);
  else finish(state, opponent, 'timeout', events);
}

/** Ошибка отправителю: событие `error` + lastError для приватной вьюхи (видит только провинившийся) */
function fail(state: ChessState, userId: number, message: string, now: number, events: GameEvent[]): void {
  // `at` — ключ показа ошибки один раз; гарантируем уникальность даже в пределах одной миллисекунды
  const at = state.lastError && state.lastError.at >= now ? state.lastError.at + 1 : now;
  state.lastError = { message, at, userId };
  events.push({ type: 'error', data: { message } });
}

// ─── Действия ────────────────────────────────────────────────────────────────

type Player = ChessState['players'][number];

function doMove(state: ChessState, me: Player, data: any, now: number, events: GameEvent[]): void {
  const pos = state.pos;
  if (me.color !== pos.turn) return fail(state, me.userId, ERR_NOT_YOUR_TURN, now, events);

  const from = Number(data?.from);
  const to = Number(data?.to);
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || from > 63 || to < 0 || to > 63) {
    return fail(state, me.userId, ERR_ILLEGAL_MOVE, now, events);
  }
  let promotion: string | null = null;
  const rawPromo = data?.promotion;
  if (rawPromo !== undefined && rawPromo !== null && rawPromo !== '') {
    promotion = String(rawPromo).toLowerCase();
    if (!PROMOTION_PIECES.includes(promotion)) return fail(state, me.userId, ERR_BAD_PROMOTION, now, events);
  }

  const legal = legalMoves(pos);
  let candidates = legal.filter(m => m.from === from && m.to === to);

  // Chess960: клиент может прислать рокировку как «король берёт свою ладью» (to = клетка ладьи)
  if (candidates.length === 0) {
    const alias = legal.find(m => m.castle && m.from === from && castlingRookSquare(pos, pos.turn, m.castle, m.from) === to);
    if (alias) candidates = [alias];
  }
  if (candidates.length === 0) return fail(state, me.userId, ERR_ILLEGAL_MOVE, now, events);

  // Превращение обязательно: без выбора фигуры ход не принимается, позиция не меняется
  let move: Move = candidates[0];
  if (move.promotion !== null) {
    if (promotion === null) return fail(state, me.userId, ERR_PROMOTION_REQUIRED, now, events);
    const chosen = candidates.find(m => m.promotion === promotion);
    if (!chosen) return fail(state, me.userId, ERR_BAD_PROMOTION, now, events);
    move = chosen;
  }

  const color = pos.turn;
  const notation = san(pos, move);
  let timeSpent = 0;
  if (state.clocks && state.turnStartedAt !== null) {
    timeSpent = Math.max(0, now - state.turnStartedAt);
    // Списываем время на обдумывание и сразу добавляем добавку Фишера за завершённый ход
    state.clocks[color] = Math.max(0, state.clocks[color] - timeSpent + state.incrementSeconds * 1000);
  }
  const clockAfter = state.clocks ? state.clocks[color] : 0;

  state.pos = makeMove(pos, move);
  if (move.captured) state.captured[color].push(move.captured);
  state.history.push({ san: notation, from: move.from, to: move.to, color, clockAfter, timeSpent });
  state.lastMove = { from: move.from, to: move.to };
  state.keys.push(positionKey(state.pos));

  const check = inCheck(state.pos);
  events.push({
    type: 'move',
    data: {
      san: notation, color, from: move.from, to: move.to, piece: move.piece, captured: move.captured,
      promotion: move.promotion, castle: move.castle, ep: move.ep, check,
      clockAfter: state.clocks ? { ...state.clocks } : null,
      moveNumber: pos.fullmove,
    },
  });

  // Ход соперника — неявный отказ от ожидавшего предложения ничьей
  if (state.drawOffer && state.drawOffer.byColor !== color) {
    state.drawOffer = null;
    events.push({ type: 'draw_declined', data: { byColor: color } });
  }

  // Автоматические окончания; мат важнее правила 75 ходов (ФИДЕ 9.6.2)
  const status = boardStatus(state.pos);
  if (status === 'checkmate') {
    events.push({ type: 'check', data: { color: state.pos.turn } });
    events.push({ type: 'checkmate', data: { color: state.pos.turn } });
    finish(state, color, 'checkmate', events);
  } else if (status === 'stalemate') {
    finishDraw(state, 'stalemate', events);
  } else if (hasInsufficientMaterial(state.pos)) {
    finishDraw(state, 'insufficient', events);
  } else if (repetitionCount(state) >= 5) {
    finishDraw(state, 'fivefold', events);
  } else if (state.pos.halfmove >= 150) {
    finishDraw(state, 'seventyfive', events);
  } else {
    if (check) events.push({ type: 'check', data: { color: state.pos.turn } });
    state.turnStartedAt = state.clocks ? now : null;
  }
}

function doOfferDraw(state: ChessState, me: Player, now: number, events: GameEvent[]): void {
  if (state.drawOffer) {
    return fail(state, me.userId, state.drawOffer.byColor === me.color ? ERR_OFFER_REPEAT : ERR_OFFER_EXISTS, now, events);
  }
  state.drawOffer = { byColor: me.color };
  events.push({ type: 'draw_offered', data: { byColor: me.color, byUserId: me.userId } });
}

function doAcceptDraw(state: ChessState, me: Player, now: number, events: GameEvent[]): void {
  if (!state.drawOffer || state.drawOffer.byColor === me.color) return fail(state, me.userId, ERR_NO_OFFER, now, events);
  state.drawOffer = null;
  finishDraw(state, 'agreement', events);
}

function doDeclineDraw(state: ChessState, me: Player, now: number, events: GameEvent[]): void {
  if (!state.drawOffer || state.drawOffer.byColor === me.color) return fail(state, me.userId, ERR_NO_OFFER, now, events);
  state.drawOffer = null;
  events.push({ type: 'draw_declined', data: { byColor: me.color } });
}

function doClaimDraw(state: ChessState, me: Player, data: any, now: number, events: GameEvent[]): void {
  if (me.color !== state.pos.turn) return fail(state, me.userId, ERR_NOT_ON_TURN, now, events);
  const type = data?.type;
  if (type === 'threefold') {
    if (repetitionCount(state) < 3) return fail(state, me.userId, ERR_NO_THREEFOLD, now, events);
    finishDraw(state, 'threefold', events);
    return;
  }
  if (type === 'fifty') {
    if (state.pos.halfmove < 100) return fail(state, me.userId, ERR_NO_FIFTY, now, events);
    finishDraw(state, 'fifty', events);
    return;
  }
  fail(state, me.userId, 'Неизвестный тип заявления о ничьей', now, events);
}

function doResign(state: ChessState, me: Player, events: GameEvent[]): void {
  events.push({ type: 'resign', data: { byColor: me.color, byUserId: me.userId } });
  finish(state, other(me.color), 'resign', events);
}

const game: GameModule = {
  id: 'chess',
  name: 'Шахматы',
  version: '1.0.0',
  minPlayers: 2,
  maxPlayers: 2,

  settingsSchema: {
    baseMinutes: { type: 'number', default: 10, label: 'Время на партию (мин; 0 — без часов)' },
    incrementSeconds: { type: 'number', default: 5, label: 'Добавка на ход (сек)' },
    variant: { type: 'string', default: 'standard', label: 'Вариант: standard или 960' },
    whiteUserId: { type: 'number', default: null, label: 'Белые (userId; пусто — случайно)' },
    tiebreak: { type: 'boolean', default: false, label: 'Армагеддон: ничья = победа чёрных' },
  },

  tournament: { winPoints: 1, drawPoints: 0.5, lossPoints: 0, tiebreakRematch: true, sides: true },

  createState(players: PlayerInfo[], options: Record<string, any>): ChessState {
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

    // Стартовая позиция: Chess960 — случайная расстановка (номер 0..959), иначе классическая
    let pos: Position;
    let startFen: string | null = null;
    if (typeof options?.startFen === 'string' && options.startFen.trim()) {
      pos = parseFen(options.startFen); // служебная опция для тестов
    } else if (settings.variant === '960') {
      const start = startPosition960(crypto.randomInt(960));
      pos = start.pos;
      startFen = start.fen;
    } else {
      pos = initialPosition();
    }

    // Часы: Армагеддон — без добавки, с разным временем; 0 минут — без часов
    let clocks: { w: number; b: number } | null = null;
    let armageddon: ChessState['armageddon'] = null;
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
      variant: settings.variant,
      pos,
      startFen,
      history: [],
      keys: [positionKey(pos)],
      clocks,
      turnStartedAt: clocks ? now : null,
      baseMinutes,
      incrementSeconds,
      status: 'playing',
      result: null,
      drawOffer: null,
      lastMove: null,
      captured: { w: [], b: [] },
      tiebreak: settings.tiebreak,
      armageddon,
      tournament: settings.tournamentId !== null
        ? { id: settings.tournamentId, roundNumber: settings.roundNumber ?? 0, tableNumber: settings.tableNumber ?? 0 }
        : null,
      createdAt: now,
      lastError: null,
    };
  },

  onAction(state: ChessState, playerId: number, action: string, data: any): { state: ChessState; events: GameEvent[] } {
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

  onTick(state: ChessState, now: number): { state: ChessState; events: GameEvent[] } {
    if (state.status === 'finished' || !state.clocks || state.turnStartedAt === null) return { state, events: [] };
    if (now < state.turnStartedAt + state.clocks[state.pos.turn]) return { state, events: [] };
    const events: GameEvent[] = [];
    finishByTimeout(state, events);
    return { state, events };
  },

  getPublicView(state: ChessState): ChessPublicView {
    const turn = state.pos.turn;
    const check = inCheck(state.pos);
    const white = playerByColor(state, 'w');
    const black = playerByColor(state, 'b');
    return {
      game: 'chess',
      variant: state.variant,
      startFen: state.startFen,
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
      check,
      checkSquare: check ? findKing(state.pos.board, turn) : null,
      history: state.history,
      moveNumber: state.pos.fullmove,
      captured: { w: [...state.captured.w], b: [...state.captured.b] },
      material: { w: materialOf(state.pos.board, 'w'), b: materialOf(state.pos.board, 'b') },
      drawOffer: state.drawOffer,
      tiebreak: state.tiebreak,
      armageddon: state.armageddon,
      tournament: state.tournament,
      createdAt: state.createdAt,
    };
  },

  getPrivateView(state: ChessState, playerId: number): ChessPrivateView {
    const me = state.players.find(p => p.userId === playerId) ?? null;
    const myTurn = state.status === 'playing' && me !== null && me.color === state.pos.turn;

    // Легальные ходы — только тому, чей ход, и только его фигурами; превращения сгруппированы по клеткам
    const moves: PrivateLegalMove[] = [];
    if (myTurn) {
      const grouped = new Map<number, PrivateLegalMove>();
      for (const m of legalMoves(state.pos)) {
        const key = m.from * 64 + m.to;
        const existing = grouped.get(key);
        if (existing) {
          if (m.promotion) existing.promotions!.push(m.promotion as 'q');
          continue;
        }
        const item: PrivateLegalMove = { from: m.from, to: m.to, capture: m.captured !== null };
        if (m.promotion) item.promotions = [m.promotion as 'q'];
        if (m.castle) item.castle = m.castle;
        grouped.set(key, item);
      }
      moves.push(...grouped.values());
    }

    const repeats = repetitionCount(state);
    const playing = state.status === 'playing';
    const lastError = state.lastError && me && state.lastError.userId === me.userId
      ? { message: state.lastError.message, at: state.lastError.at }
      : null;
    return {
      game: 'chess',
      color: me?.color ?? null,
      isMyTurn: myTurn,
      legalMoves: moves,
      drawOfferFromOpponent: playing && !!me && !!state.drawOffer && state.drawOffer.byColor !== me.color,
      canOfferDraw: playing && !state.drawOffer,
      canClaimThreefold: myTurn && repeats >= 3,
      canClaimFifty: myTurn && state.pos.halfmove >= 100,
      repetitionCount: repeats,
      myClock: me && state.clocks ? state.clocks[me.color] : null,
      oppClock: me && state.clocks ? state.clocks[other(me.color)] : null,
      serverNow: Date.now(),
      lastError,
    };
  },

  isFinished(state: ChessState) {
    return state.status === 'finished';
  },

  getResults(state: ChessState): MatchResult[] {
    const result = state.result;
    if (state.status !== 'finished' || !result) return [];
    // «Ходы» — число полных ходов (пара ходов белых и чёрных)
    const moves = Math.ceil(state.history.length / 2);
    return state.players.map((p): MatchResult => {
      if (result.winner === 'draw') {
        return { userId: p.userId, place: 1, draw: true, score: 0.5, stats: { color: p.color, result: 'draw', reason: result.reason, moves } };
      }
      const won = p.color === result.winner;
      return {
        userId: p.userId,
        place: won ? 1 : 2,
        score: won ? 1 : 0,
        stats: { color: p.color, result: won ? 'win' : 'loss', reason: result.reason, moves },
      };
    });
  },

  // Контекст матча для триггерных достижений
  getMatchContext(state: ChessState) {
    return {
      gameModuleId: 'chess',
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
