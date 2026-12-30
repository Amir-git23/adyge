/**
 * Движок русских шашек (8×8): чистые правила без зависимостей и без I/O.
 *
 * Правила (русские шашки):
 *  - 12 шашек у каждой стороны на тёмных полях трёх первых рядов; белые ходят первыми;
 *  - простая шашка ходит на одно поле вперёд по диагонали; бьёт через соседнюю шашку
 *    соперника вперёд И назад, перескакивая на пустое поле за ней;
 *  - дамка ходит на любое число полей по диагонали («летающая дамка») и бьёт шашку
 *    соперника на любом расстоянии, становясь на любое пустое поле за ней;
 *  - взятие обязательно; из нескольких вариантов нужно взять максимальное число шашек
 *    (правило большинства), при равенстве — любой вариант;
 *  - в течение одного хода нельзя бить одну и ту же шашку дважды (побитые остаются
 *    на доске до конца хода и мешают перепрыгнуть их снова);
 *  - простая шашка, попавшая на последний ряд в середине взятия, продолжает бой как
 *    простая и становится дамкой, только если закончила ход на последнем ряду;
 *  - партия выиграна, когда у соперника не осталось шашек или все его ходы закрыты;
 *  - ничья: по соглашению, троекратное повторение (по заявлению), пятикратное
 *    повторение и 15 ходов подряд одними дамками без взятия и движения простых (автоматически).
 *
 * Клетки: индекс rank*8 + file, a1 = 0, h1 = 7, a8 = 56, h8 = 63 (как в шахматах).
 * Игра идёт на тёмных полях: (file + rank) чётный, a1 — тёмное.
 * Шашки: 'w' — белая простая, 'W' — белая дамка, 'b' — чёрная простая, 'B' — чёрная дамка.
 */

export type Color = 'w' | 'b';
export type Piece = 'w' | 'W' | 'b' | 'B';
export type Board = Array<Piece | null>;

export interface Position {
  board: Board;
  turn: Color;
}

export interface Move {
  from: number;
  /** конечная клетка хода */
  to: number;
  /** клетки посадки по порядку (включая to), без from — для взятий и подсветки пути */
  path: number[];
  /** клетки побитых шашек соперника (по порядку взятия) */
  captured: number[];
  /** простая шашка закончила ход на последнем ряду и стала дамкой */
  promotes: boolean;
}

const FILES = 'abcdefgh';
export const sqName = (sq: number): string => FILES[sq & 7] + (Math.floor(sq / 8) + 1);
export const fileOf = (sq: number): number => sq & 7;
export const rankOf = (sq: number): number => sq >> 3;
const onBoard = (file: number, rank: number): boolean => file >= 0 && file < 8 && rank >= 0 && rank < 8;
const sq = (file: number, rank: number): number => rank * 8 + file;

export const DIRS: Array<[number, number]> = [[-1, -1], [1, -1], [-1, 1], [1, 1]];

export function colorOf(p: Piece | null | undefined): Color | null {
  if (p === 'w' || p === 'W') return 'w';
  if (p === 'b' || p === 'B') return 'b';
  return null;
}
export const isKing = (p: Piece | null | undefined): boolean => p === 'W' || p === 'B';
export const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');
const promotionRank = (c: Color): number => (c === 'w' ? 7 : 0);

/** Клетка — тёмное поле (на светлых шашек не бывает) */
export const isDarkSquare = (sq: number): boolean => (fileOf(sq) + rankOf(sq)) % 2 === 0;

export function initialPosition(): Position {
  const board: Board = Array(64).fill(null);
  for (let s = 0; s < 64; s++) {
    if (!isDarkSquare(s)) continue;
    const r = rankOf(s);
    if (r <= 2) board[s] = 'w';
    else if (r >= 5) board[s] = 'b';
  }
  return { board, turn: 'w' };
}

// ─── Генерация взятий ─────────────────────────────────────────────────────────

export interface Sequence { path: number[]; captured: number[] }

/** Взятия простой шашки (вперёд и назад), с продолжением после каждого прыжка */
function manCaptures(board: Board, from: number, color: Color, seq: Sequence, out: Sequence[]): void {
  const f = fileOf(from), r = rankOf(from);
  let extended = false;
  for (const [df, dr] of DIRS) {
    const af = f + df, ar = r + dr;
    const bf = f + 2 * df, br = r + 2 * dr;
    if (!onBoard(bf, br)) continue;
    const a = sq(af, ar), b = sq(bf, br);
    if (colorOf(board[a]) !== other(color)) continue; // бить можно только соперника
    if (seq.captured.includes(a)) continue;            // одну шашку нельзя бить дважды за ход
    if (board[b] !== null) continue;                   // за побитой должна быть пустая клетка
    const next: Sequence = { path: [...seq.path, b], captured: [...seq.captured, a] };
    // побитая шашка остаётся на доске до конца хода — она мешает перепрыгнуть её снова
    manCaptures(board, b, color, next, out);
    extended = true;
  }
  if (!extended) out.push(seq);
}

/** Взятия дамки: шашка соперника на любом расстоянии, посадка на любое пустое поле за ней */
function kingCaptures(board: Board, from: number, color: Color, seq: Sequence, out: Sequence[]): void {
  const f = fileOf(from), r = rankOf(from);
  let extended = false;
  for (const [df, dr] of DIRS) {
    let tf = f + df, tr = r + dr;
    while (onBoard(tf, tr) && board[sq(tf, tr)] === null) { tf += df; tr += dr; }
    if (!onBoard(tf, tr)) continue;
    const target = sq(tf, tr);
    if (colorOf(board[target]) !== other(color)) continue;
    // побитая шашка остаётся на доске до конца хода и мешает: перепрыгнуть её снова нельзя
    if (seq.captured.includes(target)) continue;
    // все пустые поля за жертвой — варианты посадки (до следующей шашки)
    let lf = tf + df, lr = tr + dr;
    while (onBoard(lf, lr) && board[sq(lf, lr)] === null) {
      const land = sq(lf, lr);
      const next: Sequence = { path: [...seq.path, land], captured: [...seq.captured, target] };
      kingCaptures(board, land, color, next, out);
      extended = true;
      lf += df; lr += dr;
    }
  }
  if (!extended) out.push(seq);
}

/** Все варианты взятия одной шашки без правила большинства (для подсказок и ошибок) */
export function captureSequencesFrom(board: Board, from: number): Sequence[] {
  const p = board[from];
  if (!p) return [];
  const color = colorOf(p)!;
  const out: Sequence[] = [];
  if (isKing(p)) kingCaptures(board, from, color, { path: [], captured: [] }, out);
  else manCaptures(board, from, color, { path: [], captured: [] }, out);
  return out;
}

/** Все взятия стороны, которой ходить, — только максимальные по числу побитых шашек */
function captureMoves(pos: Position): Move[] {
  const color = pos.turn;
  let best = 0;
  const all: Array<{ from: number; seq: Sequence }> = [];
  for (let s = 0; s < 64; s++) {
    if (colorOf(pos.board[s]) !== color) continue;
    for (const seq of captureSequencesFrom(pos.board, s)) {
      if (seq.captured.length === 0) continue;
      all.push({ from: s, seq });
      if (seq.captured.length > best) best = seq.captured.length;
    }
  }
  return all
    .filter(x => x.seq.captured.length === best)
    .map(x => moveFrom(x.from, x.seq, pos.board[x.from]!));
}

/** Тихие ходы (когда взятий нет) */
export function quietMoves(pos: Position): Move[] {
  const out: Move[] = [];
  const color = pos.turn;
  for (let s = 0; s < 64; s++) {
    const p = pos.board[s];
    if (colorOf(p) !== color) continue;
    const f = fileOf(s), r = rankOf(s);
    if (isKing(p)) {
      for (const [df, dr] of DIRS) {
        let tf = f + df, tr = r + dr;
        while (onBoard(tf, tr) && pos.board[sq(tf, tr)] === null) {
          out.push({ from: s, to: sq(tf, tr), path: [sq(tf, tr)], captured: [], promotes: false });
          tf += df; tr += dr;
        }
      }
    } else {
      const forward = color === 'w' ? 1 : -1;
      for (const df of [-1, 1]) {
        const tf = f + df, tr = r + forward;
        if (onBoard(tf, tr) && pos.board[sq(tf, tr)] === null) {
          const to = sq(tf, tr);
          out.push({ from: s, to, path: [to], captured: [], promotes: tr === promotionRank(color) });
        }
      }
    }
  }
  return out;
}

function moveFrom(from: number, seq: Sequence, piece: Piece): Move {
  const to = seq.path[seq.path.length - 1];
  const color = colorOf(piece)!;
  // простая становится дамкой, только если ЗАКОНЧИЛА ход на последнем ряду
  const promotes = !isKing(piece) && rankOf(to) === promotionRank(color);
  return { from, to, path: [...seq.path], captured: [...seq.captured], promotes };
}

/** Все легальные ходы: если есть взятия — только максимальные из них, иначе тихие */
export function legalMoves(pos: Position): Move[] {
  const captures = captureMoves(pos);
  if (captures.length > 0) return captures;
  return quietMoves(pos);
}

/** Легальные ходы одной шашки (для подсветки на телефоне) */
export function legalMovesFrom(pos: Position, from: number): Move[] {
  return legalMoves(pos).filter(m => m.from === from);
}

export function makeMove(pos: Position, move: Move): Position {
  const board = pos.board.slice();
  const piece = board[move.from]!;
  for (const c of move.captured) board[c] = null;
  board[move.from] = null;
  board[move.to] = move.promotes ? (colorOf(piece) === 'w' ? 'W' : 'B') : piece;
  return { board, turn: other(pos.turn) };
}

/** Ключ позиции (для правила повтора): расстановка + право хода */
export function positionKey(pos: Position): string {
  return pos.board.map(p => p || '.').join('') + pos.turn;
}

/** Запись хода: тихий — «c3-d4», взятие — «f4:d6:b4» (клетки через двоеточие) */
export function moveNotation(move: Move): string {
  if (move.captured.length === 0) return `${sqName(move.from)}-${sqName(move.to)}`;
  return [move.from, ...move.path].map(sqName).join(':');
}

/** Число шашек стороны (для счётчика материала) */
export function pieceCounts(board: Board): { w: number; b: number } {
  let w = 0, b = 0;
  for (const p of board) {
    if (colorOf(p) === 'w') w++;
    else if (colorOf(p) === 'b') b++;
  }
  return { w, b };
}

/**
 * Позиция из текстовой записи для тестов: 8 строк по 8 символов
 * ('w', 'W', 'b', 'B' или '.'), сверху вниз от 8-й горизонтали до 1-й; затем ход.
 */
export function parsePosition(rows: string[], turn: Color = 'w'): Position {
  if (rows.length !== 8) throw new Error('parsePosition: нужно 8 строк');
  const board: Board = Array(64).fill(null);
  for (let r = 0; r < 8; r++) {
    const line = rows[r];
    if (line.length !== 8) throw new Error('parsePosition: строка ' + (r + 1) + ' не из 8 символов');
    for (let f = 0; f < 8; f++) {
      const ch = line[f];
      board[sq(f, 7 - r)] = ch === '.' ? null : (ch as Piece);
    }
  }
  return { board, turn };
}

export function toRows(pos: Position): string[] {
  const rows: string[] = [];
  for (let r = 7; r >= 0; r--) {
    let line = '';
    for (let f = 0; f < 8; f++) line += pos.board[sq(f, r)] || '.';
    rows.push(line);
  }
  return rows;
}
