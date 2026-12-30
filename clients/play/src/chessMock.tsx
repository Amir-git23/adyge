import { useCallback, useRef, useState, type CSSProperties } from 'react';
import { ChessLobbyCard, ChessPhone, type ChessColor, type ChessGameEvent, type ChessHistoryItem, type ChessPrivateView, type ChessPublicView } from './Chess';
import { ToastHost } from './components/Toast';
import { TournamentScreen } from './screens/TournamentScreen';

// ─── Дев-макет шахматной партии (только для #chess-mock в режиме DEV) ────────
// main.tsx подгружает этот файл динамически и только при location.hash === '#chess-mock',
// поэтому в обычный путь приложения он не попадает и не влияет на сборку.

type Board = (string | null)[];

/** Позиция восьмыми строками от 8-й горизонтали к 1-й («.» — пусто). Индекс a1 = 0, как в контракте. */
function parseBoard(rows: string[]): Board {
  const out: Board = [];
  for (const row of [...rows].reverse()) for (const ch of row) out.push(ch === '.' ? null : ch);
  if (out.length !== 64) throw new Error('mock board must have 64 squares');
  return out;
}

/** «e4» → 28. */
function sq(name: string): number {
  return (Number(name[1]) - 1) * 8 + 'abcdefgh'.indexOf(name[0]);
}

const now = () => Date.now();

// Итальянская партия: 1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5 4.c3 Nf6 5.d3 d6 6.O-O O-O 7.Re1 a6 8.a4 Ba7
const ITALIAN_ROWS = [
  'r.bq.rk.',
  'bpp..ppp',
  'p.np.n..',
  '....p...',
  'P.B.P...',
  '..PP.N..',
  '.P...PPP',
  'RNBQR.K.',
];
const ITALIAN_SAN = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'Nf6', 'd3', 'd6', 'O-O', 'O-O', 'Re1', 'a6', 'a4', 'Ba7'];
const ITALIAN_MOVES = [
  ['e2', 'e4'], ['e7', 'e5'], ['g1', 'f3'], ['b8', 'c6'], ['f1', 'c4'], ['f8', 'c5'], ['c2', 'c3'], ['g8', 'f6'],
  ['d2', 'd3'], ['d7', 'd6'], ['e1', 'g1'], ['e8', 'g8'], ['f1', 'e1'], ['a7', 'a6'], ['a2', 'a4'], ['c5', 'a7'],
];

// Итальянский гамбит: 1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5 4.c3 Nf6 5.d4 exd4 6.cxd4 Bb4+ — белые под шахом
const CHECK_ROWS = [
  'r.bqk..r',
  'pppp.ppp',
  '..n..n..',
  '........',
  '.b.PP...',
  '.....N..',
  'PP...PPP',
  'RNBQK..R',
];
const CHECK_SAN = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'Nf6', 'd4', 'exd4', 'cxd4', 'Bb4+'];
const CHECK_MOVES = [
  ['e2', 'e4'], ['e7', 'e5'], ['g1', 'f3'], ['b8', 'c6'], ['f1', 'c4'], ['f8', 'c5'], ['c2', 'c3'], ['g8', 'f6'],
  ['d2', 'd4'], ['e5', 'd4'], ['c3', 'd4'], ['c5', 'b4'],
];

// Опера Морфи: 1.e4 e5 2.Nf3 d6 3.d4 Bg4 4.dxe5 Bxf3 5.Qxf3 dxe5 6.Bc4 Nf6 7.Qb3 Qe7 8.Nc3 c6 9.Bg5 b5
// 10.Nxb5 cxb5 11.Bxb5+ Nbd7 12.O-O-O Rd8 13.Rxd7 Rxd7 14.Rd1 Qe6 15.Bxd7+ Nxd7 16.Qb8+ Nxb8 17.Rd8#
const OPERA_ROWS = [
  '.n.Rkb.r',
  'p....ppp',
  '....q...',
  '....p.B.',
  '....P...',
  '........',
  'PPP..PPP',
  '..K.....',
];
const OPERA_SAN = ['e4', 'e5', 'Nf3', 'd6', 'd4', 'Bg4', 'dxe5', 'Bxf3', 'Qxf3', 'dxe5', 'Bc4', 'Nf6', 'Qb3', 'Qe7',
  'Nc3', 'c6', 'Bg5', 'b5', 'Nxb5', 'cxb5', 'Bxb5+', 'Nbd7', 'O-O-O', 'Rd8', 'Rxd7', 'Rxd7', 'Rd1', 'Qe6',
  'Bxd7+', 'Nxd7', 'Qb8+', 'Nxb8', 'Rd8#'];

const ME = 1;
const OPP = 2;

const ROOM: any = {
  id: 1,
  joinCode: '482913',
  gameModuleId: 'chess',
  gameName: 'Шахматы',
  status: 'playing',
  settings: { baseMinutes: 10, incrementSeconds: 5, variant: 'standard', whiteUserId: null, tiebreak: false },
  players: [
    { userId: ME, nickname: 'Аслан', avatarEmoji: '🐺', avatarUrl: null, online: true, isModerator: false },
    { userId: OPP, nickname: 'Марина', avatarEmoji: null, avatarUrl: null, online: true, isModerator: false },
  ],
};

interface Move { from: number; to: number; promotions?: Array<'q' | 'r' | 'b' | 'n'>; capture?: boolean }

function historyOf(san: string[], moves: string[][]): ChessHistoryItem[] {
  let clock = { w: 600000, b: 600000 };
  return san.map((s, i) => {
    const color: ChessColor = i % 2 === 0 ? 'w' : 'b';
    const spent = 2000 + ((i * 7919) % 21000);
    clock = { ...clock, [color]: clock[color] - spent + 5000 };
    const [f, t] = moves[i];
    return { san: s, from: sq(f), to: sq(t), color, clockAfter: clock[color], timeSpent: spent };
  });
}

const WHITE_LEGAL: Move[] = [
  // конь f3: взятие пешки e5 и тихие поля
  { from: sq('f3'), to: sq('e5'), capture: true },
  { from: sq('f3'), to: sq('d4') }, { from: sq('f3'), to: sq('g5') }, { from: sq('f3'), to: sq('h4') }, { from: sq('f3'), to: sq('d2') },
  // слон c4: взятия и диагонали
  { from: sq('c4'), to: sq('f7'), capture: true }, { from: sq('c4'), to: sq('a6'), capture: true },
  { from: sq('c4'), to: sq('b5') }, { from: sq('c4'), to: sq('d5') }, { from: sq('c4'), to: sq('e6') }, { from: sq('c4'), to: sq('b3') }, { from: sq('c4'), to: sq('a2') },
  // пешки
  { from: sq('a4'), to: sq('a5') }, { from: sq('b2'), to: sq('b3') }, { from: sq('b2'), to: sq('b4') },
  { from: sq('d3'), to: sq('d4') }, { from: sq('g2'), to: sq('g3') }, { from: sq('g2'), to: sq('g4') },
  { from: sq('h2'), to: sq('h3') }, { from: sq('h2'), to: sq('h4') },
  // слон c1, конь b1, ладья e1, ферзь, король
  { from: sq('c1'), to: sq('d2') }, { from: sq('c1'), to: sq('e3') }, { from: sq('c1'), to: sq('f4') }, { from: sq('c1'), to: sq('g5') }, { from: sq('c1'), to: sq('h6') },
  { from: sq('b1'), to: sq('a3') }, { from: sq('b1'), to: sq('d2') },
  { from: sq('e1'), to: sq('e2') }, { from: sq('e1'), to: sq('f1') },
  { from: sq('d1'), to: sq('d2') }, { from: sq('d1'), to: sq('e2') }, { from: sq('d1'), to: sq('f1') },
  { from: sq('g1'), to: sq('h1') },
];

const BLACK_LEGAL: Move[] = [
  { from: sq('f6'), to: sq('e4'), capture: true }, { from: sq('f6'), to: sq('g4') }, { from: sq('f6'), to: sq('h5') },
  { from: sq('f6'), to: sq('d5') }, { from: sq('f6'), to: sq('e8') }, { from: sq('f6'), to: sq('d7') },
  { from: sq('c6'), to: sq('a5') }, { from: sq('c6'), to: sq('b4') }, { from: sq('c6'), to: sq('d4') }, { from: sq('c6'), to: sq('e7') }, { from: sq('c6'), to: sq('b8') },
  { from: sq('a7'), to: sq('b8') }, { from: sq('a7'), to: sq('b6') }, { from: sq('a7'), to: sq('c5') }, { from: sq('a7'), to: sq('d4') },
  { from: sq('a6'), to: sq('a5') }, { from: sq('b7'), to: sq('b6') }, { from: sq('b7'), to: sq('b5') }, { from: sq('d6'), to: sq('d5') },
  { from: sq('g7'), to: sq('g6') }, { from: sq('g7'), to: sq('g5') }, { from: sq('h7'), to: sq('h6') }, { from: sq('h7'), to: sq('h5') },
  { from: sq('d8'), to: sq('e7') }, { from: sq('d8'), to: sq('d7') }, { from: sq('d8'), to: sq('e8') },
  { from: sq('a8'), to: sq('b8') }, { from: sq('f8'), to: sq('e8') }, { from: sq('g8'), to: sq('h8') },
];

const CHECK_LEGAL: Move[] = [
  { from: sq('c1'), to: sq('d2') }, { from: sq('b1'), to: sq('d2') }, { from: sq('f3'), to: sq('d2') }, { from: sq('b1'), to: sq('c3') },
  { from: sq('d1'), to: sq('d2') }, { from: sq('d1'), to: sq('e2') }, { from: sq('e1'), to: sq('e2') }, { from: sq('e1'), to: sq('f1') },
];

type ScenarioName = 'midgame' | 'black' | 'promotion' | 'check' | 'drawoffer' | 'armageddon' | 'noclocks' | 'finished';

interface Scenario { label: string; pub: ChessPublicView; priv: ChessPrivateView; myColor: ChessColor | null }

function base(board: Board, turn: ChessColor): ChessPublicView {
  const t = now();
  return {
    game: 'chess',
    variant: 'standard',
    startFen: null,
    board,
    turn,
    players: [{ userId: ME, nickname: 'Аслан', color: 'w' }, { userId: OPP, nickname: 'Марина', color: 'b' }],
    white: { userId: ME, nickname: 'Аслан' },
    black: { userId: OPP, nickname: 'Марина' },
    clocks: { w: 412000, b: 395000 },
    turnStartedAt: t - 8000,
    serverNow: t,
    timeControl: { baseMinutes: 10, incrementSeconds: 5 },
    status: 'playing',
    result: null,
    lastMove: null,
    check: false,
    checkSquare: null,
    history: [],
    moveNumber: 1,
    captured: { w: [], b: [] },
    material: { w: 39, b: 39 },
    drawOffer: null,
    tiebreak: false,
    armageddon: null,
    tournament: null,
    createdAt: t - 900000,
  };
}

function privOf(color: ChessColor, legal: Move[], extra: Partial<ChessPrivateView> = {}): ChessPrivateView {
  return {
    game: 'chess',
    color,
    isMyTurn: true,
    legalMoves: legal,
    drawOfferFromOpponent: false,
    canOfferDraw: true,
    canClaimThreefold: false,
    canClaimFifty: false,
    repetitionCount: 1,
    myClock: 400000,
    oppClock: 400000,
    serverNow: now(),
    lastError: null,
    ...extra,
  };
}

function withItalian(p: ChessPublicView): ChessPublicView {
  const h = historyOf(ITALIAN_SAN, ITALIAN_MOVES);
  const last = h[h.length - 1];
  return { ...p, history: h, moveNumber: 9, lastMove: { from: last.from, to: last.to } };
}

function blackToMove(p: ChessPublicView): ChessPublicView {
  const t = now();
  return { ...p, turn: 'b', turnStartedAt: t - 5000, serverNow: t, clocks: { w: 395000, b: 412000 } };
}

function swapColours(p: ChessPublicView, priv: ChessPrivateView): { pub: ChessPublicView; priv: ChessPrivateView } {
  return {
    pub: { ...p, players: [{ userId: ME, nickname: 'Аслан', color: 'b' }, { userId: OPP, nickname: 'Марина', color: 'w' }],
      white: { userId: OPP, nickname: 'Марина' }, black: { userId: ME, nickname: 'Аслан' } },
    priv,
  };
}

function makeScenario(name: ScenarioName): Scenario {
  switch (name) {
    case 'midgame': {
      const pub = withItalian(base(parseBoard(ITALIAN_ROWS), 'w'));
      return { label: 'Середина партии', pub, priv: privOf('w', WHITE_LEGAL), myColor: 'w' };
    }
    case 'black': {
      const { pub, priv } = swapColours(blackToMove(withItalian(base(parseBoard(ITALIAN_ROWS), 'w'))), privOf('b', BLACK_LEGAL));
      return { label: 'Я играю чёрными', pub, priv, myColor: 'b' };
    }
    case 'promotion': {
      const board = parseBoard(ITALIAN_ROWS);
      board[sq('b2')] = null;
      board[sq('b7')] = 'P';
      const promo = ['q', 'r', 'b', 'n'] as Array<'q' | 'r' | 'b' | 'n'>;
      const pub = withItalian(base(board, 'w'));
      const legal: Move[] = [
        { from: sq('b7'), to: sq('b8'), promotions: promo },
        { from: sq('b7'), to: sq('a8'), promotions: promo, capture: true },
        { from: sq('b7'), to: sq('c8'), promotions: promo, capture: true },
        ...WHITE_LEGAL,
      ];
      return { label: 'Превращение пешки', pub, priv: privOf('w', legal), myColor: 'w' };
    }
    case 'check': {
      const board = parseBoard(CHECK_ROWS);
      const h = historyOf(CHECK_SAN, CHECK_MOVES);
      const last = h[h.length - 1];
      const pub: ChessPublicView = {
        ...base(board, 'w'), history: h, moveNumber: 7, lastMove: { from: last.from, to: last.to },
        check: true, checkSquare: sq('e1'), captured: { w: ['p'], b: ['p'] }, material: { w: 39, b: 39 },
        clocks: { w: 508000, b: 523000 },
      };
      return { label: 'Шах', pub, priv: privOf('w', CHECK_LEGAL), myColor: 'w' };
    }
    case 'drawoffer': {
      const pub: ChessPublicView = { ...withItalian(base(parseBoard(ITALIAN_ROWS), 'w')), drawOffer: { byColor: 'b' } };
      const priv = privOf('w', WHITE_LEGAL, { drawOfferFromOpponent: true, canOfferDraw: false });
      return { label: 'Соперник предлагает ничью', pub, priv, myColor: 'w' };
    }
    case 'armageddon': {
      const t = now();
      const p = blackToMove(withItalian(base(parseBoard(ITALIAN_ROWS), 'w')));
      const pub: ChessPublicView = {
        ...p, variant: '960', startFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
        tiebreak: true, armageddon: { whiteMinutes: 3, blackMinutes: 2 }, timeControl: null, tournament: { id: 7, roundNumber: 3, tableNumber: 2 },
        clocks: { w: 118000, b: 12400 }, turnStartedAt: t - 6000, serverNow: t,
        captured: { w: ['p', 'p'], b: ['p', 'n'] }, material: { w: 36, b: 36 },
      };
      const { pub: pub2, priv } = swapColours(pub, privOf('b', BLACK_LEGAL, { myClock: 6400, oppClock: 118000 }));
      return { label: 'Армагеддон · Chess960 · турнир', pub: pub2, priv, myColor: 'b' };
    }
    case 'noclocks': {
      const pub: ChessPublicView = { ...withItalian(base(parseBoard(ITALIAN_ROWS), 'w')), clocks: null, timeControl: null, turnStartedAt: null };
      const priv = privOf('w', WHITE_LEGAL, { myClock: null, oppClock: null, canClaimThreefold: true, canClaimFifty: true, repetitionCount: 3 });
      return { label: 'Без часов · заявить ничью', pub, priv, myColor: 'w' };
    }
    case 'finished': {
      const board = parseBoard(OPERA_ROWS);
      const h = historyOf(OPERA_SAN, OPERA_SAN.map(() => ['a1', 'a1']));
      const last = h[h.length - 1];
      last.from = sq('d1');
      last.to = sq('d8');
      const pub: ChessPublicView = {
        ...base(board, 'b'), status: 'finished',
        result: { winner: 'w', reason: 'checkmate', reasonText: 'Мат' },
        history: h, moveNumber: 18, lastMove: { from: sq('d1'), to: sq('d8') },
        check: true, checkSquare: sq('e8'),
        captured: { w: ['p', 'p', 'p', 'n', 'b', 'r'], b: ['p', 'p', 'n', 'r', 'q'] },
        material: { w: 15, b: 25 },
        clocks: { w: 318000, b: 245000 }, turnStartedAt: now() - 4000,
      };
      const priv = privOf('w', [], { isMyTurn: false, canOfferDraw: false });
      return { label: 'Партия окончена (мат)', pub, priv, myColor: 'w' };
    }
  }
}

/** Контрактные снимки «середины партии» (ход белый, доступно взятие на e5). */
export const CHESS_MOCK_PUBLIC: ChessPublicView = makeScenario('midgame').pub;
export const CHESS_MOCK_PRIVATE: ChessPrivateView = makeScenario('midgame').priv;

const SCENARIOS: Array<{ name: ScenarioName; label: string }> = [
  { name: 'midgame', label: 'Середина' },
  { name: 'black', label: 'Чёрные' },
  { name: 'promotion', label: 'Превращение' },
  { name: 'check', label: 'Шах' },
  { name: 'drawoffer', label: 'Ничья от соперника' },
  { name: 'armageddon', label: 'Армагеддон' },
  { name: 'noclocks', label: 'Без часов' },
  { name: 'finished', label: 'Окончена' },
];

const devBtn: CSSProperties = {
  minHeight: 32, padding: '4px 10px', borderRadius: 8, fontSize: 12, fontWeight: 700, cursor: 'pointer',
  background: '#1e293b', color: '#e2e8f0', border: '1px solid #475569',
};

export function ChessMockHarness() {
  const [name, setName] = useState<ScenarioName>('midgame');
  const [sc, setSc] = useState<Scenario>(() => makeScenario('midgame'));
  const [lastEvent, setLastEvent] = useState<ChessGameEvent | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const seqRef = useRef(0);
  const colorRef = useRef<ChessColor | null>(sc.myColor);
  colorRef.current = sc.myColor;

  const emit = useCallback((type: string, data: any) => {
    setLastEvent({ type, data, _seq: ++seqRef.current });
    setLog(l => [...l.slice(-4), `${type} ${data ? JSON.stringify(data) : ''}`]);
  }, []);

  const patch = useCallback((fn: (s: Scenario) => Scenario) => setSc(s => fn(s)), []);

  const finishWith = (color: ChessColor | null, winner: 'w' | 'b' | 'draw', reason: string, reasonText: string) => {
    patch(s => ({ ...s, pub: { ...s.pub, status: 'finished', result: { winner, reason, reasonText }, drawOffer: null }, priv: { ...s.priv, isMyTurn: false, legalMoves: [], drawOfferFromOpponent: false } }));
    void color;
    emit('finished', { result: { winner, reason, reasonText } });
  };

  // Считаем ход по текущему снимку (не внутри ленивого updater'а — иначе событие уйдёт раньше)
  const applyMove = (from: number, to: number, promotion?: string) => {
    const s = sc;
    const board = (s.pub.board as Board).slice();
    const piece = board[from];
    const capturedPiece = board[to];
    const color: ChessColor = s.pub.turn === 'b' ? 'b' : 'w';
    board[to] = promotion ? (color === 'w' ? promotion.toUpperCase() : promotion) : piece;
    board[from] = null;
    const next: ChessColor = color === 'w' ? 'b' : 'w';
    const t = now();
    const name2 = (i: number) => 'abcdefgh'[i & 7] + (Math.floor(i / 8) + 1);
    const san = `${piece ? (color === 'w' ? piece.toUpperCase() : piece.toUpperCase()) : ''}${capturedPiece ? 'x' : ''}${name2(to)}${promotion ? '=' + promotion.toUpperCase() : ''}`;
    const mine = color === s.myColor;
    setSc({
      ...s,
      pub: {
        ...s.pub, board, turn: next, lastMove: { from, to }, turnStartedAt: t, serverNow: t,
        history: [...(s.pub.history || []), { san, from, to, color, clockAfter: 0, timeSpent: 1500 }],
        moveNumber: (s.pub.moveNumber || 1) + (color === 'b' ? 1 : 0),
        clocks: s.pub.clocks ? { ...s.pub.clocks, [color]: s.pub.clocks[color] + 5000 } : null,
        drawOffer: null,
      },
      priv: mine
        ? { ...s.priv, isMyTurn: false, legalMoves: [], drawOfferFromOpponent: false }
        : { ...s.priv, isMyTurn: true, legalMoves: s.myColor === 'b' ? BLACK_LEGAL : WHITE_LEGAL },
    });
    emit('move', { san, color, from, to, piece, captured: capturedPiece, promotion: promotion ?? null, check: false, moveNumber: 1 });
  };

  const onAction = useCallback((action: string, data: any) => {
    const my = colorRef.current || 'w';
    switch (action) {
      case 'move':
        applyMove(Number(data?.from), Number(data?.to), data?.promotion);
        break;
      case 'offer_draw':
        patch(s => ({ ...s, pub: { ...s.pub, drawOffer: { byColor: my } }, priv: { ...s.priv, canOfferDraw: false } }));
        emit('draw_offered', { byColor: my, byUserId: ME });
        break;
      case 'accept_draw':
        finishWith(my, 'draw', 'agreement', 'По соглашению');
        break;
      case 'decline_draw':
        patch(s => ({ ...s, pub: { ...s.pub, drawOffer: null }, priv: { ...s.priv, drawOfferFromOpponent: false, canOfferDraw: true } }));
        emit('draw_declined', { byColor: my });
        break;
      case 'claim_draw':
        finishWith(my, 'draw', String(data?.type || 'threefold'), data?.type === 'fifty' ? 'Правило 50 ходов' : 'Троекратное повторение');
        break;
      case 'resign':
        finishWith(my, my === 'w' ? 'b' : 'w', 'resignation', 'Сдача');
        break;
      default:
        setLog(l => [...l.slice(-4), `${action} ${JSON.stringify(data)}`]);
    }
  }, [patch, emit]);

  const opponentReply = () => {
    // scripted black replies: first legal-looking option
    const candidates: Array<[string, string]> = [['c6', 'e5'], ['f6', 'e4'], ['a6', 'a5'], ['h7', 'h6'], ['a7', 'b8']];
    const board = sc.pub.board as Board;
    const pick = candidates.find(([f, t]) => {
      const pf = board[sq(f)];
      return pf && pf >= 'a' && pf <= 'z' && (!board[sq(t)] || (board[sq(t)] as string) >= 'A' && (board[sq(t)] as string) <= 'Z');
    });
    if (pick) applyMove(sq(pick[0]), sq(pick[1]));
  };

  // Снимки настоящего модуля games/chess (кладутся в window.__chessReal скриптом проверки)
  const real = () => {
    const r = (window as any).__chessReal;
    if (!r?.pub?.board) return null;
    return { label: 'Реальный модуль games/chess', pub: r.pub as ChessPublicView, priv: (r.privW ?? r.priv) as ChessPrivateView, myColor: 'w' as ChessColor };
  };
  const switchTo = (n: ScenarioName | 'real') => {
    const next = n === 'real' ? real() : makeScenario(n);
    if (!next) return;
    colorRef.current = next.myColor;
    setName(n === 'real' ? 'midgame' : n);
    setSc(next);
    setLastEvent(null);
    setLog([]);
  };

  const [panelOpen, setPanelOpen] = useState(true);

  return (
    <div style={{
      background: '#070912', minHeight: '100vh', color: '#e8ecf5',
      // Тема как в App (rootStyle), чтобы макет выглядел как в приложении
      ['--accent' as any]: '#22d3ee', ['--gradient' as any]: '#8b5cf6', ['--card-bg' as any]: '#12172e',
      ['--card-border' as any]: '#1f2544', ['--text' as any]: '#e8ecf5', ['--radius' as any]: '14px',
    }}>
      {/* Панель разработчика — только в макете; сворачивается, чтобы видеть реальную раскладку */}
      <div style={{ position: 'sticky', top: 0, zIndex: 50, background: '#0f172a', borderBottom: '1px solid #334155', padding: panelOpen ? '6px 8px' : '2px 8px', display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
        <span style={{ fontSize: 11, fontWeight: 800, color: '#94a3b8', letterSpacing: 1, marginRight: 4 }}>МОКЕТ</span>
        {panelOpen && SCENARIOS.map(s => (
          <button key={s.name} type="button" onClick={() => switchTo(s.name)} style={{ ...devBtn, background: name === s.name ? '#22d3ee' : '#1e293b', color: name === s.name ? '#0b0d12' : '#e2e8f0' }}>{s.label}</button>
        ))}
        <button type="button" onClick={() => switchTo('real')} style={{ ...devBtn, borderColor: (window as any).__chessReal ? '#4ade80' : '#475569' }}>Реальный модуль</button>
        {panelOpen && <button type="button" onClick={opponentReply} style={devBtn}>Ход соперника</button>}
        {panelOpen && <button type="button" onClick={() => emit('check', { color: 'b' })} style={devBtn}>Событие «Шах»</button>}
        {panelOpen && <button type="button" onClick={() => emit('error', { message: 'Недопустимый ход: ход не по правилам' })} style={devBtn}>Событие «Ошибка»</button>}
        {panelOpen && <button type="button" onClick={() => emit('draw_offered', { byColor: 'b', byUserId: OPP })} style={devBtn}>Событие «Ничья»</button>}
        {panelOpen && <button type="button" onClick={() => emit('finished', { result: { winner: 'w', reason: 'checkmate', reasonText: 'Мат' } })} style={devBtn}>Событие «Конец»</button>}
        {panelOpen && <button type="button" onClick={() => setLog([])} style={devBtn}>Очистить лог</button>}
        <button type="button" onClick={() => setPanelOpen(v => !v)} style={{ ...devBtn, marginLeft: 'auto' }}>{panelOpen ? 'Скрыть ▴' : 'Показать ▾'}</button>
        {panelOpen && (
          <div style={{ width: '100%', fontSize: 12, color: '#94a3b8', display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            <span>Сценарий: <b style={{ color: '#e2e8f0' }}>{sc.label}</b></span>
            <span>onAction:</span>
            {log.map((l, i) => <span key={i} style={{ color: '#7dd3fc' }}>{l}</span>)}
            {log.length === 0 && <span style={{ opacity: 0.6 }}>— пока пусто</span>}
          </div>
        )}
      </div>
      <ChessPhone room={ROOM} priv={sc.priv} pub={sc.pub} myUserId={ME} onAction={onAction} lastEvent={lastEvent} />
      <ToastHost />
    </div>
  );
}

// ─── Дев-макет экрана турниров (#tournament-mock): подменяем только /api/tournaments ────

const T_PLAYERS = [
  { userId: ME, nickname: 'Аслан' }, { userId: OPP, nickname: 'Марина' }, { userId: 3, nickname: 'Тимур' },
  { userId: 4, nickname: 'Динара' }, { userId: 5, nickname: 'Руслан' }, { userId: 6, nickname: 'Амина' },
  { userId: 7, nickname: 'Беслан' }, { userId: 8, nickname: 'Ляна' },
];
const nickOf = (id: number) => T_PLAYERS.find(p => p.userId === id)?.nickname || `Игрок ${id}`;

function swissTournament(): any {
  const pts = [2.5, 2, 2, 1.5, 1, 1, 0.5, 1];
  const participants = T_PLAYERS.map((p, i) => ({
    userId: p.userId, nickname: p.nickname, points: pts[i], wins: Math.floor(pts[i]), draws: pts[i] % 1 ? 1 : 0, losses: 3 - Math.ceil(pts[i]),
    totalScore: pts[i], rating: 1200 + i * 17, eliminated: false, outPlace: null, rank: i + 1,
    tiebreaks: { buchholz: 5.5 - i * 0.5, berger: 4.25 - i * 0.75 }, whiteCount: 2 - (i % 2), blackCount: 1 + (i % 2), byes: i === 7 ? 1 : 0,
  }));
  const table = (id: number, n: number, w: number, b: number, status: string, score: string | null, tiebreak = false, rematch = 0) => ({
    id, tableNumber: n, status, roomId: 100 + id, joinCode: status === 'playing' ? '482913' : null,
    tiebreak, rematchCount: rematch, whiteUserId: w, scoreText: score,
    players: [
      { userId: w, nickname: nickOf(w), side: 'w', place: score === '½–½' || !score ? (score ? 1 : null) : score === '1–0' ? 1 : 2, points: score === '1–0' ? 1 : score === '½–½' ? 0.5 : score ? 0 : null, draw: score === '½–½' },
      { userId: b, nickname: nickOf(b), side: 'b', place: score === '½–½' || !score ? (score ? 1 : null) : score === '0–1' ? 1 : 2, points: score === '0–1' ? 1 : score === '½–½' ? 0.5 : score ? 0 : null, draw: score === '½–½' },
    ],
  });
  return {
    id: 7, name: 'Шахматный вечер', status: 'active', gameModuleId: 'chess', gameName: 'Шахматы',
    format: 'swiss', formatLabel: 'Швейцарка', lives: null, roundsPlanned: 5, currentRound: 4, settings: {}, autoAdvance: true,
    createdAt: Date.now() - 86400000, participants,
    rounds: [
      { roundNumber: 1, status: 'finished', tables: [table(1, 1, 1, 8, 'finished', '1–0'), table(2, 2, 4, 5, 'finished', '½–½', false, 1), table(3, 3, 3, 6, 'finished', '0–1'), table(4, 4, 7, 2, 'finished', '1–0')] },
      { roundNumber: 2, status: 'finished', tables: [table(5, 1, 2, 1, 'finished', '½–½', true), table(6, 2, 6, 4, 'finished', '0–1'), table(7, 3, 5, 3, 'finished', '1–0'), table(8, 4, 8, 7, 'finished', '0–1')] },
      { roundNumber: 3, status: 'finished', tables: [table(9, 1, 1, 3, 'finished', '1–0'), table(10, 2, 4, 2, 'finished', '½–½'), table(11, 3, 7, 6, 'finished', '1–0'), table(12, 4, 5, 8, 'finished', '1–0')] },
      { roundNumber: 4, status: 'playing', tables: [table(13, 1, 1, 2, 'playing', null), table(14, 2, 3, 4, 'playing', null), table(15, 3, 6, 5, 'playing', null), table(16, 4, 8, 7, 'finished', '½–½')] },
    ],
    myMatch: { roundNumber: 4, tableNumber: 1, joinCode: '482913', roomId: 113, status: 'playing', tiebreak: false, whiteUserId: ME, players: [
      { userId: ME, nickname: 'Аслан', side: 'w' }, { userId: OPP, nickname: 'Марина', side: 'b' },
    ] },
    bracket: null,
  };
}

function bracketTournament(): any {
  const seeds = T_PLAYERS.map((p, i) => ({ userId: p.userId, seed: i + 1 }));
  const m = (roundNumber: number, tableNumber: number, tableId: number, players: [number | null, number | null], winnerUserId: number | null, scoreText: string | null) =>
    ({ roundNumber, tableNumber, tableId, players, winnerUserId, scoreText });
  const matches = [
    m(1, 1, 1, [1, 8], 1, '1–0'), m(1, 2, 2, [4, 5], 5, '½–½'),
    m(1, 3, 3, [2, 7], 2, '0–1'), m(1, 4, 4, [3, null], 3, null),
    m(2, 1, 5, [1, 5], 1, '1–0'), m(2, 2, 6, [2, 3], null, null),
    m(3, 1, 7, [1, null], null, null),
  ];
  const tableById: Record<number, any> = {};
  for (const x of matches) {
    tableById[x.tableId] = {
      id: x.tableId, tableNumber: x.tableNumber, status: x.winnerUserId ? 'finished' : x.players.includes(null) ? 'pending' : 'playing',
      roomId: null, joinCode: null, tiebreak: x.scoreText === '½–½', rematchCount: x.scoreText === '½–½' ? 1 : 0, whiteUserId: x.players[0], scoreText: x.scoreText,
      players: x.players.filter((p): p is number => p != null).map(p => ({ userId: p, nickname: nickOf(p), side: x.players[0] === p ? 'w' : 'b', place: x.winnerUserId === p ? 1 : x.winnerUserId ? 2 : null, points: x.winnerUserId === p ? 1 : x.winnerUserId ? 0 : null, draw: false })),
    };
  }
  const rounds = [1, 2, 3].map(rn => ({ roundNumber: rn, status: rn < 3 ? 'finished' : 'pending', tables: matches.filter(x => x.roundNumber === rn).map(x => tableById[x.tableId]) }));
  return {
    ...swissTournament(), id: 8, name: 'Кубок аула · на вылет', format: 'single_elim', formatLabel: 'Олимпийская', currentRound: 2, roundsPlanned: 3,
    participants: T_PLAYERS.map((p, i) => ({
      userId: p.userId, nickname: p.nickname, points: [2, 1, 1, 0, 0.5, 0, 0, 0][i], wins: [2, 1, 1, 0, 0, 0, 0, 0][i], draws: i === 4 ? 1 : 0, losses: [0, 0, 0, 1, 0, 1, 1, 1][i],
      totalScore: 0, rating: null, eliminated: [false, false, false, true, true, true, true, true][i], outPlace: [null, null, null, 5, 5, 5, 5, 5][i],
      rank: [1, 2, 2, null, null, null, null, null][i], tiebreaks: { buchholz: 0, berger: 0 }, whiteCount: 0, blackCount: 0, byes: 0,
    })),
    rounds, myMatch: null,
    bracket: { size: 8, seeds, matches },
  };
}

let fetchStubInstalled = false;
/** Подменяем только /api/tournaments; ставится синхронно до первого рендера (эффекты детей раньше родителей). */
function installTournamentFetchStub() {
  if (fetchStubInstalled) return;
  fetchStubInstalled = true;
  const real = window.fetch.bind(window);
  (window as any).fetch = async (input: any, init?: any) => {
    const url = String(typeof input === 'string' ? input : input?.url);
    if (!url.includes('/api/tournaments')) return real(input, init);
    const m = url.match(/\/api\/tournaments\/(\d+)/);
    const body = m
      ? { tournament: Number(m[1]) === 8 ? bracketTournament() : swissTournament() }
      : { tournaments: [
        { id: 7, name: 'Шахматный вечер', status: 'active', currentRound: 4, roundsPlanned: 5, participantsCount: 8, formatLabel: 'Швейцарка' },
        { id: 8, name: 'Кубок аула · на вылет', status: 'active', currentRound: 2, roundsPlanned: 3, participantsCount: 8, formatLabel: 'Олимпийская' },
      ] };
    await new Promise(r => setTimeout(r, 60));
    return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
}

export function TournamentMockHarness() {
  const [which, setWhich] = useState<'swiss' | 'bracket'>('swiss');
  const [log, setLog] = useState<string[]>([]);
  installTournamentFetchStub();
  const id = which === 'swiss' ? 7 : 8;
  return (
    <div style={{
      background: '#070912', minHeight: '100vh', color: '#e8ecf5', paddingBottom: 40,
      ['--accent' as any]: '#22d3ee', ['--gradient' as any]: '#8b5cf6', ['--card-bg' as any]: '#12172e',
      ['--card-border' as any]: '#1f2544', ['--text' as any]: '#e8ecf5', ['--radius' as any]: '14px',
    }}>
      <div style={{ position: 'sticky', top: 0, zIndex: 50, display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', background: '#0f172a', borderBottom: '1px solid #334155', padding: 6 }}>
        <span style={{ fontSize: 12, fontWeight: 800, color: '#94a3b8', letterSpacing: 1, marginRight: 4 }}>МОКЕТ</span>
        <button type="button" onClick={() => setWhich('swiss')} style={{ ...devBtn, background: which === 'swiss' ? '#22d3ee' : '#1e293b', color: which === 'swiss' ? '#0b0d12' : '#e2e8f0' }}>Швейцарка</button>
        <button type="button" onClick={() => setWhich('bracket')} style={{ ...devBtn, background: which === 'bracket' ? '#22d3ee' : '#1e293b', color: which === 'bracket' ? '#0b0d12' : '#e2e8f0' }}>Сетка</button>
        <span style={{ fontSize: 12, color: '#7dd3fc' }}>{log.join(' · ') || 'onJoinRoom: —'}</span>
      </div>
      <TournamentScreen key={id} initialSelected={id} onBack={() => {}} myUserId={ME} currentRoomId={null}
        onJoinRoom={async (code: string) => { setLog(l => [...l.slice(-2), `room:join ${code}`]); return true; }}
        onOpenPlayer={(uid: number) => setLog(l => [...l.slice(-2), `профиль ${uid}`])} />
      <ToastHost />
    </div>
  );
}

/** Дев-макет карточки шахмат в лобби (#lobby-mock). */
export function LobbyMockHarness() {
  const [fixed, setFixed] = useState(false);
  return (
    <div style={{
      background: '#070912', minHeight: '100vh', color: '#e8ecf5', padding: 16,
      ['--accent' as any]: '#22d3ee', ['--gradient' as any]: '#8b5cf6', ['--card-bg' as any]: '#12172e',
      ['--card-border' as any]: '#1f2544', ['--text' as any]: '#e8ecf5', ['--radius' as any]: '14px',
    }}>
      <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
        <button type="button" onClick={() => setFixed(v => !v)} style={devBtn}>{fixed ? 'Цвета известны' : 'Цвета случайно'} — переключить</button>
      </div>
      <div style={{ fontSize: 22, fontWeight: 800, marginBottom: 12 }}>Лобби · Комната 482913</div>
      <ChessLobbyCard room={{ ...ROOM, settings: { ...ROOM.settings, whiteUserId: fixed ? ME : null, variant: fixed ? '960' : 'standard' } }} />
    </div>
  );
}
