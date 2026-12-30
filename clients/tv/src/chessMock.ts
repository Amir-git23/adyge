// ============================================================
//  МОК-ДАННЫЕ ТВ-ЭКРАНА «Шахматы» — для визуальной проверки без сервера.
//  Форма объектов повторяет контракт agent-ctx/3-chess-contract.md:
//  §1 — публичное состояние партии, §3 — payload «tournament:boards».
//  Используется ТОЛЬКО когда адрес страницы содержит «mock» (#chess-mock…).
//
//  Варианты (хэш страницы):
//    #chess-mock            — середина партии, шах, часы идут (по умолчанию)
//    #chess-mock-play       — проиграть сценарий по ходам (звуки, слайд-анимация, баннеры)
//    #chess-mock-mate       — мат: финальный оверлей «Победа чёрных» + конфетти
//    #chess-mock-whitewin   — победа белых (соперник сдался)
//    #chess-mock-draw       — ничья по соглашению сторон
//    #chess-mock-lowtime    — у белых 14 секунд: десятые и красная пульсация
//    #chess-mock-tiebreak   — Армагеддон-тай-брейк (3 мин против 2 мин)
//    #chess-mock-960        — Chess960: стартовая позиция
//    #chess-mock-overview   — сразу открыт обзор «Все доски турнира»
// ============================================================

export type ChessMockVariant =
  | 'static' | 'play' | 'mate' | 'whitewin' | 'draw' | 'lowtime' | 'tiebreak' | '960' | 'overview';

export function chessMockVariant(hash: string = window.location.hash): ChessMockVariant | null {
  if (!hash.includes('mock') || !hash.includes('chess')) return null;
  if (hash.includes('play')) return 'play';
  if (hash.includes('whitewin')) return 'whitewin';
  if (hash.includes('mate')) return 'mate';
  if (hash.includes('draw')) return 'draw';
  if (hash.includes('lowtime')) return 'lowtime';
  if (hash.includes('tiebreak')) return 'tiebreak';
  if (hash.includes('960')) return '960';
  if (hash.includes('overview')) return 'overview';
  return 'static';
}

// ─── Игроки ────────────────────────────────────────────────────────────────
export const MOCK_WHITE = { userId: 1, nickname: 'Аслан' };
export const MOCK_BLACK = { userId: 2, nickname: 'Мурат' };

/** Игроки комнаты в форме getRoomPublicState(): рейтинг, титул, аватар */
export const MOCK_ROOM_PLAYERS = [
  { userId: 1, nickname: 'Аслан', avatarUrl: null, avatarEmoji: null, titleText: 'Пщы', titleColor: '#fbbf24', rating: 1240, online: true, ready: true },
  { userId: 2, nickname: 'Мурат', avatarUrl: null, avatarEmoji: null, titleText: 'Горец', titleColor: '#22d3ee', rating: 1385, online: true, ready: true },
];

// Сценарий — «Ловушка Блэкберна»: 1.e4 e5 2.Nf3 Nc6 3.Bc4 Nd4?! 4.Nxe5?? Qg5!
// 5.Nxf7 Qxg2 6.Rf1 Qxe4+ 7.Be2 Nf3# — шах в середине и мат чёрными в конце.
// Клетки: индекс = rank*8 + file, a1 = 0, h8 = 63.
export interface MockMove { from: number; to: number; san: string; check?: boolean; mate?: boolean }
export const CHESS_MOCK_SCRIPT: MockMove[] = [
  { from: 12, to: 28, san: 'e4' }, { from: 52, to: 36, san: 'e5' },
  { from: 6, to: 21, san: 'Nf3' }, { from: 57, to: 42, san: 'Nc6' },
  { from: 5, to: 26, san: 'Bc4' }, { from: 42, to: 27, san: 'Nd4' },
  { from: 21, to: 36, san: 'Nxe5' }, { from: 59, to: 38, san: 'Qg5' },
  { from: 36, to: 53, san: 'Nxf7' }, { from: 38, to: 14, san: 'Qxg2' },
  { from: 7, to: 5, san: 'Rf1' }, { from: 14, to: 28, san: 'Qxe4+', check: true },
  { from: 26, to: 12, san: 'Be2' }, { from: 27, to: 21, san: 'Nf3#', check: true, mate: true },
];
/** Сколько секунд думал игрок перед каждым полуходом */
const SPENT_SEC = [6.4, 4.1, 9.2, 7.3, 8.5, 12.6, 5.2, 14.8, 6.9, 10.4, 7.1, 16.2, 9.3, 11.7];
const INC_MS = 5000;      // добавка Фишера 5 секунд
const BASE_MS = 600000;   // 10 минут

const START_BOARD: (string | null)[] = [
  'R', 'N', 'B', 'Q', 'K', 'B', 'N', 'R',
  'P', 'P', 'P', 'P', 'P', 'P', 'P', 'P',
  null, null, null, null, null, null, null, null,
  null, null, null, null, null, null, null, null,
  null, null, null, null, null, null, null, null,
  null, null, null, null, null, null, null, null,
  'p', 'p', 'p', 'p', 'p', 'p', 'p', 'p',
  'r', 'n', 'b', 'q', 'k', 'b', 'n', 'r',
];
/** Стартовая позиция Chess960 (ТВ не разбирает FEN — важна только расстановка) */
const START_BOARD_960: (string | null)[] = [
  'N', 'B', 'B', 'Q', 'R', 'K', 'R', 'N',
  'P', 'P', 'P', 'P', 'P', 'P', 'P', 'P',
  ...Array(32).fill(null),
  'p', 'p', 'p', 'p', 'p', 'p', 'p', 'p',
  'n', 'b', 'b', 'q', 'r', 'k', 'r', 'n',
];

export const PIECE_VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, P: 1, N: 3, B: 3, R: 5, Q: 9 };
const CAPTURE_ORDER = 'qrbnp';

export function materialOf(list: string[] | undefined | null): number {
  return (list || []).reduce((s, p) => s + (PIECE_VALUE[p] || 0), 0);
}

/** Позиция после первых `step` полуходов сценария */
export function boardAfter(step: number, start: (string | null)[] = START_BOARD) {
  const board = [...start];
  const history: any[] = [];
  const captured = { w: [] as string[], b: [] as string[] };
  let w = BASE_MS, b = BASE_MS;
  const n = Math.max(0, Math.min(CHESS_MOCK_SCRIPT.length, step));
  for (let i = 0; i < n; i++) {
    const m = CHESS_MOCK_SCRIPT[i];
    const color = i % 2 === 0 ? 'w' : 'b';
    const piece = board[m.from];
    const victim = board[m.to];
    if (victim) (color === 'w' ? captured.w : captured.b).push(victim);
    board[m.to] = piece;
    board[m.from] = null;
    const spentMs = Math.round((SPENT_SEC[i] || 5) * 1000);
    if (color === 'w') w = w - spentMs + INC_MS; else b = b - spentMs + INC_MS;
    history.push({ san: m.san, from: m.from, to: m.to, color, clockAfter: color === 'w' ? w : b, timeSpent: spentMs });
  }
  const sortCaptured = (list: string[]) => [...list].sort((a, c) => CAPTURE_ORDER.indexOf(a) - CAPTURE_ORDER.indexOf(c));
  return {
    board, history,
    captured: { w: sortCaptured(captured.w), b: sortCaptured(captured.b) },
    lastMove: n ? { from: CHESS_MOCK_SCRIPT[n - 1].from, to: CHESS_MOCK_SCRIPT[n - 1].to } : null,
    w, b, n,
  };
}

export interface ChessMockResult { winner: 'w' | 'b' | 'draw'; reason: string; reasonText: string }
export const MOCK_RESULT_MATE: ChessMockResult = { winner: 'b', reason: 'checkmate', reasonText: 'Мат' };
export const MOCK_RESULT_WHITE_WIN: ChessMockResult = { winner: 'w', reason: 'resign', reasonText: 'Соперник сдался' };
export const MOCK_RESULT_DRAW: ChessMockResult = { winner: 'draw', reason: 'agreement', reasonText: 'По соглашению сторон' };

export interface ChessMockOptions {
  /** номер полухода сценария, после которого остановиться (0–14) */
  step?: number;
  /** есть результат → партия завершена */
  result?: ChessMockResult | null;
  tiebreak?: boolean;
  variant960?: boolean;
  /** сколько мс уже думает сторона, чей ход */
  thinkingMs?: number;
  /** заменить остаток часов (мс) */
  clocks?: { w: number; b: number };
  turn?: 'w' | 'b';
  drawOffer?: 'w' | 'b' | null;
  players?: { white: { userId: number; nickname: string }; black: { userId: number; nickname: string } };
  tournament?: { id: number; roundNumber: number; tableNumber: number } | null;
}

/** Публичное состояние партии — контракт §1 */
export function chessMockGame(opts: ChessMockOptions = {}): any {
  const step = opts.step ?? 12;
  const variant960 = !!opts.variant960;
  const pos = boardAfter(step, variant960 ? START_BOARD_960 : START_BOARD);
  const white = opts.players?.white || MOCK_WHITE;
  const black = opts.players?.black || MOCK_BLACK;
  const result = opts.result ?? null;
  const finished = !!result;
  const turn: 'w' | 'b' = opts.turn ?? (step % 2 === 0 ? 'w' : 'b');
  const serverNow = Date.now();
  const tiebreak = !!opts.tiebreak;
  // Шах: после 12…Qxe4+ король белых на e1 под шахом; после мата — тоже
  const inCheck = !variant960 && step >= 12;

  return {
    game: 'chess',
    variant: variant960 ? '960' : 'standard',
    startFen: variant960 ? 'nbbqrkrn/pppppppp/8/8/8/8/PPPPPPPP/NBBQRKRN w KQkq - 0 1' : null,
    board: pos.board,
    turn,
    players: [
      { userId: white.userId, nickname: white.nickname, color: 'w' },
      { userId: black.userId, nickname: black.nickname, color: 'b' },
    ],
    white,
    black,
    // у стороны, чей ход — значение на момент turnStartedAt
    clocks: opts.clocks ?? { w: pos.w, b: pos.b },
    turnStartedAt: finished ? null : serverNow - (opts.thinkingMs ?? 6400),
    serverNow,
    timeControl: tiebreak ? { baseMinutes: 3, incrementSeconds: 0 } : { baseMinutes: 10, incrementSeconds: 5 },
    status: finished ? 'finished' : 'playing',
    result,
    lastMove: pos.lastMove,
    check: inCheck,
    checkSquare: inCheck ? 4 : null, // e1
    history: pos.history,
    moveNumber: Math.floor(step / 2) + 1,
    captured: pos.captured,
    material: { w: materialOf(pos.captured.w), b: materialOf(pos.captured.b) },
    drawOffer: opts.drawOffer ?? null,
    tiebreak,
    armageddon: tiebreak ? { whiteMinutes: 3, blackMinutes: 2 } : null,
    tournament: opts.tournament === undefined ? { id: 7, roundNumber: 3, tableNumber: 2 } : opts.tournament,
    createdAt: serverNow - 1000 * 60 * 9,
  };
}

/** Комната в форме getRoomPublicState() для мок-партии */
export function chessMockRoom(game: any, patch: any = {}): any {
  const s = game?.tournament;
  return {
    id: 311,
    joinCode: 'CH7K2',
    gameModuleId: 'chess',
    gameName: 'Шахматы',
    status: game?.status === 'finished' ? 'finished' : 'playing',
    isActive: true,
    settings: {
      baseMinutes: game?.timeControl?.baseMinutes ?? 10,
      incrementSeconds: game?.timeControl?.incrementSeconds ?? 5,
      variant: game?.variant ?? 'standard',
      whiteUserId: game?.white?.userId ?? null,
      tiebreak: !!game?.tiebreak,
      armageddon: game?.armageddon ?? { whiteMinutes: 3, blackMinutes: 2 },
      ...(s ? { tournamentId: s.id, roundNumber: s.roundNumber, tableNumber: s.tableNumber } : {}),
      voiceEnabled: true,
    },
    players: MOCK_ROOM_PLAYERS,
    createdAt: Date.now() - 1000 * 60 * 12,
    ...patch,
  };
}

/** Стартовое состояние для варианта из хэша */
export function chessMockState(variant: ChessMockVariant): { room: any; game: any } {
  let game: any;
  switch (variant) {
    case 'mate':
      game = chessMockGame({ step: 14, result: MOCK_RESULT_MATE });
      break;
    case 'whitewin':
      game = chessMockGame({ step: 14, result: MOCK_RESULT_WHITE_WIN });
      break;
    case 'draw':
      game = chessMockGame({ step: 14, result: MOCK_RESULT_DRAW });
      break;
    case 'lowtime':
      game = chessMockGame({ step: 12, clocks: { w: 15200, b: 301000 }, turn: 'w', thinkingMs: 1000 });
      break;
    case 'tiebreak':
      game = chessMockGame({
        step: 8, tiebreak: true, turn: 'b', thinkingMs: 4200,
        clocks: { w: 112000, b: 80000 }, tournament: { id: 7, roundNumber: 3, tableNumber: 2 },
      });
      break;
    case '960':
      game = chessMockGame({ step: 0, variant960: true, turn: 'w', thinkingMs: 2500 });
      break;
    case 'play':
      game = chessMockGame({ step: 0, turn: 'w', thinkingMs: 2500 });
      break;
    default:
      game = chessMockGame({ step: 12 });
  }
  return { room: chessMockRoom(game), game };
}

/** События, которые сервер прислал бы после полухода `step` (1–14) */
export function chessMockEvents(step: number): any[] {
  const m = CHESS_MOCK_SCRIPT[step - 1];
  const before = boardAfter(step - 1);
  const after = boardAfter(step);
  const color = step % 2 === 1 ? 'w' : 'b';
  const out: any[] = [{
    type: 'move',
    data: {
      san: m.san, color, from: m.from, to: m.to,
      piece: after.board[m.to], captured: before.board[m.to] || null,
      promotion: null, castle: false, ep: false,
      check: !!m.check,
      clockAfter: { w: after.w, b: after.b },
      moveNumber: Math.floor((step - 1) / 2) + 1,
    },
  }];
  if (m.check && !m.mate) out.push({ type: 'check', data: { color: color === 'w' ? 'b' : 'w' } });
  if (m.mate) out.push({ type: 'finished', data: { result: MOCK_RESULT_MATE } });
  return out;
}

/** Payload «tournament:boards» (контракт §3): 4 доски текущего тура */
export const MOCK_TOURNAMENT_BOARDS = {
  tournamentId: 7,
  roundNumber: 3,
  boards: [
    {
      roomId: 311, tableNumber: 1, status: 'playing', tiebreak: false,
      white: MOCK_WHITE, black: MOCK_BLACK,
      public: chessMockGame({ step: 12, tournament: { id: 7, roundNumber: 3, tableNumber: 1 } }),
    },
    {
      roomId: 312, tableNumber: 2, status: 'playing', tiebreak: true,
      white: { userId: 3, nickname: 'Люда' }, black: { userId: 4, nickname: 'Амин' },
      public: chessMockGame({
        step: 8, tiebreak: true, turn: 'b', thinkingMs: 3800, clocks: { w: 96000, b: 64000 },
        players: { white: { userId: 3, nickname: 'Люда' }, black: { userId: 4, nickname: 'Амин' } },
        tournament: { id: 7, roundNumber: 3, tableNumber: 2 },
      }),
    },
    {
      roomId: 313, tableNumber: 3, status: 'finished', tiebreak: false,
      white: { userId: 5, nickname: 'Беслан' }, black: { userId: 6, nickname: 'Дина' },
      public: chessMockGame({
        step: 14, result: MOCK_RESULT_MATE,
        players: { white: { userId: 5, nickname: 'Беслан' }, black: { userId: 6, nickname: 'Дина' } },
        tournament: { id: 7, roundNumber: 3, tableNumber: 3 },
      }),
    },
    // Стол ждёт игроков: public = null — интерфейс должен это переживать
    {
      roomId: 314, tableNumber: 4, status: 'waiting', tiebreak: false,
      white: { userId: 7, nickname: 'Заур' }, black: null,
      public: null,
    },
  ],
};
