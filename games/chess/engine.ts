/**
 * Движок правил шахмат (Законы ФИДЕ, ред. 01.01.2023) с поддержкой Chess960.
 * Чистые функции: без зависимостей, без I/O, аргументы не мутируются.
 *
 * Доска: массив из 64 клеток, индекс = rank*8 + file (a1 = 0, h1 = 7, a8 = 56, h8 = 63).
 * Фигуры: 'P N B R Q K' — белые, 'p n b r q k' — чёрные, null — пусто.
 * Права на рокировку (`castling`) — квадраты ладей, которые ещё не ходили
 * (стандартная партия: [7, 0, 63, 56] = h1, a1, h8, a8).
 *
 * Рокировка в обоих вариантах кодируется одинаково: from — клетка короля,
 * to — клетка, куда встаёт король (g/c на своей горизонтали), castle = 'K' | 'Q'.
 * В Chess960 клетка to может совпадать с клеткой своей ладьи («король берёт свою ладью»)
 * и даже с клеткой from (король уже стоит на c/g — тогда ходит только ладья).
 */

export type Color = 'w' | 'b';

export interface Position {
  board: (string | null)[];
  turn: Color;
  castling: number[];
  ep: number | null;
  halfmove: number;
  fullmove: number;
}

export interface Move {
  from: number;
  to: number;
  /** род фигуры строчной буквой: p n b r q k */
  piece: string;
  /** взятая фигура (строчная) или null; для взятия на проходе — 'p' */
  captured: string | null;
  promotion: string | null;
  castle: 'K' | 'Q' | null;
  ep: boolean;
}

// ─── Таблицы ходов (заполняются один раз при загрузке модуля) ────────────────

const KNIGHT_MOVES: number[][] = [];
const KING_MOVES: number[][] = [];
/** RAYS[клетка][направление] — клетки луча от клетки наружу; 0–3 — прямые, 4–7 — диагонали */
const RAYS: number[][][] = [];
/** клетки, с которых пешка данного цвета бьёт указанную клетку */
const PAWN_FROM_W: number[][] = [];
const PAWN_FROM_B: number[][] = [];

const DIRS: Array<[number, number]> = [
  [0, 1], [0, -1], [1, 0], [-1, 0], // прямые
  [1, 1], [1, -1], [-1, 1], [-1, -1], // диагонали
];
const KNIGHT_DELTAS: Array<[number, number]> = [
  [1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2],
];

for (let s = 0; s < 64; s++) {
  const f = s & 7;
  const r = s >> 3;

  const targets = (deltas: Array<[number, number]>): number[] => {
    const list: number[] = [];
    for (const [df, dr] of deltas) {
      const nf = f + df;
      const nr = r + dr;
      if (nf >= 0 && nf < 8 && nr >= 0 && nr < 8) list.push(nr * 8 + nf);
    }
    return list;
  };
  KNIGHT_MOVES.push(targets(KNIGHT_DELTAS));
  KING_MOVES.push(targets(DIRS));

  const rays: number[][] = [];
  for (const [df, dr] of DIRS) {
    const ray: number[] = [];
    let nf = f + df;
    let nr = r + dr;
    while (nf >= 0 && nf < 8 && nr >= 0 && nr < 8) {
      ray.push(nr * 8 + nf);
      nf += df;
      nr += dr;
    }
    rays.push(ray);
  }
  RAYS.push(rays);

  // Белая пешка с клетки p бьёт p+7 и p+9; значит клетку s бьёт белая пешка с s-7 (если s не на линии h) и с s-9 (если не на линии a)
  const pw: number[] = [];
  if (f < 7 && s - 7 >= 0) pw.push(s - 7);
  if (f > 0 && s - 9 >= 0) pw.push(s - 9);
  PAWN_FROM_W.push(pw);
  // Чёрная пешка с p бьёт p-7 и p-9; клетку s бьёт чёрная пешка с s+7 (если s не на линии a) и с s+9 (если не на линии h)
  const pb: number[] = [];
  if (f > 0 && s + 7 < 64) pb.push(s + 7);
  if (f < 7 && s + 9 < 64) pb.push(s + 9);
  PAWN_FROM_B.push(pb);
}

// Коды символов фигур (строчные): p=112 n=110 b=98 r=114 q=113 k=107.
// Белые буквы имеют коды < 90, чёрные — > 90.
const KIND_PAWN = 112, KIND_KNIGHT = 110, KIND_BISHOP = 98, KIND_ROOK = 114, KIND_QUEEN = 113, KIND_KING = 107;

/** 10 комбинаций двух коней из 5 свободных клеток (лексикографический порядок) — нумерация Chess960 */
const KNIGHT_PAIRS: Array<[number, number]> = [];
for (let a = 0; a < 5; a++) for (let b = a + 1; b < 5; b++) KNIGHT_PAIRS.push([a, b]);

const FILES = 'abcdefgh';

// ─── Вспомогательные функции ─────────────────────────────────────────────────

export function squareName(i: number): string {
  return FILES[i & 7] + ((i >> 3) + 1);
}

export function parseSquare(s: string): number {
  const str = String(s || '').toLowerCase();
  const f = FILES.indexOf(str[0]);
  const r = (str.charCodeAt(1) || 0) - 49;
  if (f < 0 || r < 0 || r > 7) return -1;
  return r * 8 + f;
}

function other(c: Color): Color {
  return c === 'w' ? 'b' : 'w';
}

function pieceColor(p: string): Color {
  return p.charCodeAt(0) < 90 ? 'w' : 'b';
}

function pieceKind(p: string): string {
  return String.fromCharCode(p.charCodeAt(0) | 32);
}

function findKing(board: (string | null)[], color: Color): number {
  return board.indexOf(color === 'w' ? 'K' : 'k');
}

/** Цвет стороны по горизонтали клетки (1-я — белые, 8-я — чёрные) */
function colorOfSquare(sq: number): Color {
  return sq < 8 ? 'w' : 'b';
}

/** Квадрат ладьи, участвующей в рокировке `side` цвета `color` (король стоит на `kingFrom`) */
function castlingRook(pos: Position, color: Color, side: 'K' | 'Q', kingFrom: number): number {
  const rank = color === 'w' ? 0 : 7;
  const kf = kingFrom & 7;
  for (const r of pos.castling) {
    if ((r >> 3) !== rank) continue;
    if (side === 'K' ? (r & 7) > kf : (r & 7) < kf) return r;
  }
  return -1;
}

/** Применяет ход к доске (мутация массива `board`; `rookFrom` — для рокировки) */
function applyToBoard(board: (string | null)[], m: Move, color: Color, rookFrom: number): void {
  const white = color === 'w';
  board[m.from] = null;
  if (m.ep) board[white ? m.to - 8 : m.to + 8] = null;
  // При рокировке ладья уходит одновременно с королём; если король встаёт на её клетку — её не очищаем
  if (m.castle && rookFrom !== m.to) board[rookFrom] = null;
  board[m.to] = white ? m.piece.toUpperCase() : m.piece;
  if (m.promotion) board[m.to] = white ? m.promotion.toUpperCase() : m.promotion;
  if (m.castle) board[(white ? 0 : 56) + (m.castle === 'K' ? 5 : 3)] = white ? 'R' : 'r';
}

// ─── Атака и шах ─────────────────────────────────────────────────────────────

/** Бьёт ли сторона `by` клетку `sq` */
export function isAttacked(board: (string | null)[], sq: number, by: Color): boolean {
  const white = by === 'w';

  for (const t of white ? PAWN_FROM_W[sq] : PAWN_FROM_B[sq]) {
    if (board[t] === (white ? 'P' : 'p')) return true;
  }
  for (const t of KNIGHT_MOVES[sq]) {
    const p = board[t];
    if (p !== null && (p.charCodeAt(0) < 90) === white && (p.charCodeAt(0) | 32) === KIND_KNIGHT) return true;
  }
  for (const t of KING_MOVES[sq]) {
    const p = board[t];
    if (p !== null && (p.charCodeAt(0) < 90) === white && (p.charCodeAt(0) | 32) === KIND_KING) return true;
  }
  for (let d = 0; d < 8; d++) {
    const ray = RAYS[sq][d];
    const slider = d < 4 ? KIND_ROOK : KIND_BISHOP;
    for (let i = 0; i < ray.length; i++) {
      const p = board[ray[i]];
      if (p === null) continue;
      const c = p.charCodeAt(0);
      if ((c < 90) === white) {
        const k = c | 32;
        if (k === KIND_QUEEN || k === slider) return true;
      }
      break;
    }
  }
  return false;
}

/** Стоит ли король цвета `color` под шахом (по умолчанию — цвет, которому ходить) */
export function inCheck(pos: Position, color?: Color): boolean {
  const c = color ?? pos.turn;
  const k = findKing(pos.board, c);
  return k >= 0 && isAttacked(pos.board, k, other(c));
}

// ─── Генерация ходов ─────────────────────────────────────────────────────────

function pushPawnMove(out: Move[], from: number, to: number, captured: string | null, white: boolean): void {
  if ((to >> 3) === (white ? 7 : 0)) {
    for (const promotion of ['q', 'r', 'b', 'n']) {
      out.push({ from, to, piece: 'p', captured, promotion, castle: null, ep: false });
    }
  } else {
    out.push({ from, to, piece: 'p', captured, promotion: null, castle: null, ep: false });
  }
}

/**
 * Рокировки: условия ФИДЕ + правила Chess960.
 * — король и ладья не ходили (право есть в pos.castling, ладья стоит на месте);
 * — король не под шахом;
 * — пусты все клетки строго между королём и ладьёй, путь короля до клетки назначения (включая её)
 *   и клетка, куда встаёт ладья; собственные клетки короля и ладьи не в счёт — они освобождаются;
 * — ни одна клетка пути короля (от исходной до клетки назначения включительно) не бьётся.
 */
function genCastling(pos: Position, kingSq: number, out: Move[]): void {
  const { board } = pos;
  const us = pos.turn;
  const them = other(us);
  const white = us === 'w';
  const rank = white ? 0 : 7;
  if ((kingSq >> 3) !== rank) return;
  if (isAttacked(board, kingSq, them)) return;

  const base = white ? 0 : 56;
  const kf = kingSq & 7;
  for (const r of pos.castling) {
    if ((r >> 3) !== rank || r === kingSq) continue;
    if (board[r] !== (white ? 'R' : 'r')) continue;
    const rf = r & 7;
    const kingside = rf > kf;
    const kto = base + (kingside ? 6 : 2);
    const rto = base + (kingside ? 5 : 3);

    // Клетки, которые обязаны быть пустыми
    const mustBeEmpty = new Set<number>([kto, rto]);
    for (let f = Math.min(kf, rf) + 1; f < Math.max(kf, rf); f++) mustBeEmpty.add(base + f);
    for (let f = Math.min(kf, kto & 7) + 1; f < Math.max(kf, kto & 7); f++) mustBeEmpty.add(base + f);
    mustBeEmpty.delete(kingSq);
    mustBeEmpty.delete(r);

    let ok = true;
    for (const s of mustBeEmpty) {
      if (board[s] !== null) { ok = false; break; }
    }
    if (!ok) continue;

    // Путь короля: от исходной клетки до клетки назначения включительно — без боя
    for (let f = Math.min(kf, kto & 7); f <= Math.max(kf, kto & 7); f++) {
      if (isAttacked(board, base + f, them)) { ok = false; break; }
    }
    if (!ok) continue;

    out.push({ from: kingSq, to: kto, piece: 'k', captured: null, promotion: null, castle: kingside ? 'K' : 'Q', ep: false });
  }
}

function pseudoMoves(pos: Position): Move[] {
  const { board, turn } = pos;
  const white = turn === 'w';
  const out: Move[] = [];

  const addStep = (from: number, to: number, kind: string): void => {
    const t = board[to];
    if (t === null) {
      out.push({ from, to, piece: kind, captured: null, promotion: null, castle: null, ep: false });
    } else if ((t.charCodeAt(0) < 90) !== white) {
      out.push({ from, to, piece: kind, captured: pieceKind(t), promotion: null, castle: null, ep: false });
    }
  };

  for (let from = 0; from < 64; from++) {
    const p = board[from];
    if (p === null) continue;
    const code = p.charCodeAt(0);
    if ((code < 90) !== white) continue;
    const kind = code | 32;

    if (kind === KIND_PAWN) {
      const rank = from >> 3;
      const file = from & 7;
      const dir = white ? 8 : -8;
      const one = from + dir;
      if (one >= 0 && one < 64 && board[one] === null) {
        pushPawnMove(out, from, one, null, white);
        if (rank === (white ? 1 : 6) && board[from + 2 * dir] === null) {
          out.push({ from, to: from + 2 * dir, piece: 'p', captured: null, promotion: null, castle: null, ep: false });
        }
      }
      for (const df of [-1, 1]) {
        const nf = file + df;
        if (nf < 0 || nf > 7) continue;
        const to = from + dir + df;
        if (to < 0 || to > 63) continue;
        const t = board[to];
        if (t !== null) {
          if ((t.charCodeAt(0) < 90) !== white) pushPawnMove(out, from, to, pieceKind(t), white);
        } else if (pos.ep === to && board[white ? to - 8 : to + 8] === (white ? 'p' : 'P')) {
          // взятие на проходе: только сразу следующим ходом
          out.push({ from, to, piece: 'p', captured: 'p', promotion: null, castle: null, ep: true });
        }
      }
      continue;
    }

    if (kind === KIND_KNIGHT) {
      for (const to of KNIGHT_MOVES[from]) addStep(from, to, 'n');
    } else if (kind === KIND_BISHOP) {
      for (let d = 4; d < 8; d++) for (const to of RAYS[from][d]) { addStep(from, to, 'b'); if (board[to] !== null) break; }
    } else if (kind === KIND_ROOK) {
      for (let d = 0; d < 4; d++) for (const to of RAYS[from][d]) { addStep(from, to, 'r'); if (board[to] !== null) break; }
    } else if (kind === KIND_QUEEN) {
      for (let d = 0; d < 8; d++) for (const to of RAYS[from][d]) { addStep(from, to, 'q'); if (board[to] !== null) break; }
    } else if (kind === KIND_KING) {
      for (const to of KING_MOVES[from]) addStep(from, to, 'k');
      genCastling(pos, from, out);
    }
  }
  return out;
}

/** Все легальные ходы стороны, которой ходить (псевдоходы минус оставляющие короля под боем) */
export function legalMoves(pos: Position): Move[] {
  const { board, turn } = pos;
  const them = other(turn);
  const kingSq = findKing(board, turn);
  const out: Move[] = [];
  for (const m of pseudoMoves(pos)) {
    const b = board.slice();
    applyToBoard(b, m, turn, m.castle ? castlingRook(pos, turn, m.castle, m.from) : -1);
    // Взятие на проходе: applyToBoard уже убрало взятую пешку с её клетки — «классическая» связка ловится корректно
    const ks = m.piece === 'k' ? m.to : kingSq;
    if (ks < 0 || !isAttacked(b, ks, them)) out.push(m);
  }
  return out;
}

/** Применяет ход: возвращает НОВУЮ позицию, аргумент не изменяется */
export function makeMove(pos: Position, m: Move): Position {
  const us = pos.turn;
  const board = pos.board.slice();
  applyToBoard(board, m, us, m.castle ? castlingRook(pos, us, m.castle, m.from) : -1);

  // Права на рокировку: походил король — теряет все права своего цвета;
  // ушли с клетки ладьи или пришли на неё (взяли ладью) — теряет эта ладья.
  let castling = pos.castling;
  if (m.piece === 'k' || castling.includes(m.from) || castling.includes(m.to)) {
    castling = castling.filter(r => !(m.piece === 'k' && colorOfSquare(r) === us) && r !== m.from && r !== m.to);
  }

  const ep = m.piece === 'p' && Math.abs(m.to - m.from) === 16 ? (m.from + m.to) / 2 : null;
  const halfmove = m.piece === 'p' || m.captured !== null ? 0 : pos.halfmove + 1;
  const fullmove = pos.fullmove + (us === 'b' ? 1 : 0);
  return { board, turn: other(us), castling, ep, halfmove, fullmove };
}

// ─── Статусы и ключи позиций ─────────────────────────────────────────────────

export function boardStatus(pos: Position): 'playing' | 'checkmate' | 'stalemate' {
  if (legalMoves(pos).length > 0) return 'playing';
  return inCheck(pos) ? 'checkmate' : 'stalemate';
}

/** Права на рокировку, которые реально существуют: ладья на месте, король своего цвета на своей горизонтали */
function cleanCastling(pos: Position): number[] {
  return pos.castling.filter(r => {
    const rank = r >> 3;
    if (rank !== 0 && rank !== 7) return false;
    const color = colorOfSquare(r);
    if (pos.board[r] !== (color === 'w' ? 'R' : 'r')) return false;
    const k = findKing(pos.board, color);
    return k >= 0 && (k >> 3) === rank;
  });
}

/**
 * Ключ повтора позиции по ФИДЕ 9.2.3: одинаковые фигуры на одинаковых клетках,
 * тот же цвет хода, те же возможности рокировки (только реально существующие права),
 * взятие на проходе — только если оно действительно легально в этой позиции.
 */
export function positionKey(pos: Position): string {
  let s = '';
  for (const p of pos.board) s += p ?? '.';
  const rights = cleanCastling(pos).join(',');
  const epLegal = pos.ep !== null && legalMoves(pos).some(m => m.ep);
  return `${s}|${pos.turn}|${rights}|${epLegal ? pos.ep : '-'}`;
}

/** Мёртвая позиция: K vs K, K+B vs K, K+N vs K, K+B vs K+B (слоны одного цвета полей) */
export function hasInsufficientMaterial(pos: Position): boolean {
  const minors: Array<{ kind: string; color: Color; dark: boolean }> = [];
  for (let s = 0; s < 64; s++) {
    const p = pos.board[s];
    if (p === null) continue;
    const kind = pieceKind(p);
    if (kind === 'k') continue;
    if (kind === 'p' || kind === 'r' || kind === 'q') return false;
    // a1 — тёмная клетка: (горизонталь + линия) чётная
    minors.push({ kind, color: pieceColor(p), dark: (((s >> 3) + (s & 7)) & 1) === 0 });
  }
  if (minors.length <= 1) return true;
  if (minors.length === 2 && minors[0].kind === 'b' && minors[1].kind === 'b'
    && minors[0].color !== minors[1].color && minors[0].dark === minors[1].dark) return true;
  return false;
}

/** Может ли сторона `color` когда-либо поставить мат: false, если у неё только король (+ слон или конь) */
export function canCheckmate(board: (string | null)[], color: Color): boolean {
  let minors = 0;
  for (const p of board) {
    if (p === null || pieceColor(p) !== color) continue;
    const kind = pieceKind(p);
    if (kind === 'k') continue;
    if (kind === 'p' || kind === 'r' || kind === 'q') return true;
    minors++;
    if (minors > 1) return true;
  }
  return false;
}

// ─── Нотация и FEN ───────────────────────────────────────────────────────────

/** Стандартная алгебраическая нотация хода `m` из позиции `pos` (до хода): x, =Q, O-O, O-O-O, +, # */
export function san(pos: Position, m: Move): string {
  if (m.castle) return withSuffix(pos, m, m.castle === 'K' ? 'O-O' : 'O-O-O');

  let s = '';
  if (m.piece === 'p') {
    if (m.captured !== null) s += FILES[m.from & 7] + 'x';
    s += squareName(m.to);
    if (m.promotion) s += '=' + m.promotion.toUpperCase();
  } else {
    s += m.piece.toUpperCase();
    // Неоднозначность: другая фигура того же рода тоже может пойти на эту клетку
    const others = legalMoves(pos).filter(x => !x.castle && x.piece === m.piece && x.to === m.to && x.from !== m.from);
    if (others.length > 0) {
      const sameFile = others.some(x => (x.from & 7) === (m.from & 7));
      const sameRank = others.some(x => (x.from >> 3) === (m.from >> 3));
      if (!sameFile) s += FILES[m.from & 7];
      else if (!sameRank) s += String((m.from >> 3) + 1);
      else s += squareName(m.from);
    }
    if (m.captured !== null) s += 'x';
    s += squareName(m.to);
  }
  return withSuffix(pos, m, s);
}

function withSuffix(pos: Position, m: Move, base: string): string {
  const next = makeMove(pos, m);
  if (inCheck(next)) return base + (legalMoves(next).length === 0 ? '#' : '+');
  return base;
}

function castlingLetter(sq: number): string {
  const f = sq & 7;
  const white = (sq >> 3) === 0;
  if (f === 7) return white ? 'K' : 'k';
  if (f === 0) return white ? 'Q' : 'q';
  // Chess960 (X-FEN): ладья не на крайней линии — буква её линии
  return white ? FILES[f].toUpperCase() : FILES[f];
}

/** FEN позиции; для Chess960 права на рокировку — буквами линий ладей (X-FEN) */
export function toFen(pos: Position): string {
  let s = '';
  for (let r = 7; r >= 0; r--) {
    let empty = 0;
    for (let f = 0; f < 8; f++) {
      const p = pos.board[r * 8 + f];
      if (p === null) { empty++; continue; }
      if (empty) { s += empty; empty = 0; }
      s += p;
    }
    if (empty) s += empty;
    if (r > 0) s += '/';
  }
  s += ' ' + pos.turn + ' ';
  // Сначала белые, затем чёрные; внутри цвета — от королевского фланга (KQkq для классики)
  const sorted = [...pos.castling].sort((a, b) => {
    const ra = a >> 3, rb = b >> 3;
    if (ra !== rb) return ra - rb;
    return (b & 7) - (a & 7);
  });
  let rights = '';
  for (const r of sorted) rights += castlingLetter(r);
  s += rights || '-';
  s += ' ' + (pos.ep === null ? '-' : squareName(pos.ep));
  s += ' ' + pos.halfmove + ' ' + pos.fullmove;
  return s;
}

/** Разбор FEN (права на рокировку — KQkq или буквы линий ладей: X-FEN / Shredder-FEN для Chess960) */
export function parseFen(fen: string): Position {
  const parts = String(fen).trim().split(/\s+/);
  const rows = (parts[0] || '').split('/');
  if (rows.length !== 8) throw new Error('Некорректный FEN (нужно 8 горизонталей): ' + fen);
  const board: (string | null)[] = new Array(64).fill(null);
  for (let r = 0; r < 8; r++) {
    let f = 0;
    for (const ch of rows[r]) {
      if (ch >= '1' && ch <= '8') { f += Number(ch); continue; }
      if (!'PNBRQKpnbrqk'.includes(ch) || f > 7) throw new Error('Некорректный FEN (расстановка): ' + fen);
      board[(7 - r) * 8 + f] = ch;
      f++;
    }
    if (f !== 8) throw new Error('Некорректный FEN (горизонталь ' + (8 - r) + '): ' + fen);
  }
  const turn: Color = parts[1] === 'b' ? 'b' : 'w';
  const castling: number[] = [];
  const cast = parts[2] ?? '-';
  if (cast !== '-') {
    for (const ch of cast) {
      const lower = ch.toLowerCase();
      const file = lower.charCodeAt(0) - 97;
      if (lower === 'k') castling.push(ch === lower ? 63 : 7);
      else if (lower === 'q') castling.push(ch === lower ? 56 : 0);
      else if (file >= 0 && file <= 7) castling.push(ch === lower ? 56 + file : file);
      else throw new Error('Некорректный FEN (рокировка): ' + fen);
    }
  }
  const epPart = parts[3] ?? '-';
  const ep = epPart === '-' ? null : parseSquare(epPart);
  if (ep === -1) throw new Error('Некорректный FEN (взятие на проходе): ' + fen);
  const halfmove = Number(parts[4] ?? 0) || 0;
  const fullmove = Number(parts[5] ?? 1) || 1;
  return { board, turn, castling, ep, halfmove, fullmove };
}

// ─── Начальные позиции ───────────────────────────────────────────────────────

export function initialPosition(): Position {
  return parseFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
}

/**
 * Начальная позиция Chess960 по номеру 0..959 (нумерация Шарнагля: 518 — классические шахматы).
 * Без аргумента — случайный номер (Math.random); для криптостойкости передайте seed из crypto.randomInt.
 */
export function startPosition960(seed?: number): { pos: Position; fen: string; number: number } {
  let n: number;
  if (typeof seed === 'number' && Number.isFinite(seed)) n = ((Math.floor(seed) % 960) + 960) % 960;
  else n = Math.floor(Math.random() * 960);

  // n = кони*96 + ферзь*16 + тёмный слон*4 + светлый слон
  const lightBishop = n % 4;                    // b, d, f, h
  const darkBishop = Math.floor(n / 4) % 4;     // a, c, e, g
  const queenIdx = Math.floor(n / 16) % 6;      // среди 6 свободных клеток
  const knightsIdx = Math.floor(n / 96);        // пара коней среди 5 оставшихся

  const pieceOfFile = new Array<string>(8).fill('');
  pieceOfFile[1 + 2 * lightBishop] = 'b';
  pieceOfFile[0 + 2 * darkBishop] = 'b';
  const free: number[] = [];
  for (let f = 0; f < 8; f++) if (pieceOfFile[f] === '') free.push(f);

  pieceOfFile[free[queenIdx]] = 'q';
  const rest = free.filter((_, i) => i !== queenIdx);
  const [k1, k2] = KNIGHT_PAIRS[knightsIdx];
  pieceOfFile[rest[k1]] = 'n';
  pieceOfFile[rest[k2]] = 'n';
  const left = rest.filter((_, i) => i !== k1 && i !== k2); // ровно 3 клетки: слева направо R K R
  pieceOfFile[left[0]] = 'r';
  pieceOfFile[left[1]] = 'k';
  pieceOfFile[left[2]] = 'r';

  const board: (string | null)[] = new Array(64).fill(null);
  for (let f = 0; f < 8; f++) {
    board[f] = pieceOfFile[f].toUpperCase();
    board[56 + f] = pieceOfFile[f];
    board[8 + f] = 'P';   // пешки в Chess960 всегда на 2-й и 7-й горизонталях
    board[48 + f] = 'p';
  }
  const castling = [left[2], left[0], 56 + left[2], 56 + left[0]]; // h1, a1, h8, a8 для классики
  const pos: Position = { board, turn: 'w', castling, ep: null, halfmove: 0, fullmove: 1 };
  return { pos, fen: toFen(pos), number: n };
}

/** Число листьев дерева ходов на глубине `depth` — исчерпывающая проверка генератора */
export function perft(pos: Position, depth: number): number {
  if (depth <= 0) return 1;
  const moves = legalMoves(pos);
  if (depth === 1) return moves.length;
  let nodes = 0;
  for (const m of moves) nodes += perft(makeMove(pos, m), depth - 1);
  return nodes;
}
