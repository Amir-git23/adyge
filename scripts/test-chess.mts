/**
 * Сценарные тесты модуля «Шахматы»: perft (исчерпывающая проверка генератора ходов),
 * правила ФИДЕ (рокировка, Chess960, взятие на проходе, превращение, все виды ничьих),
 * часы и добавка Фишера, Армагеддон, вьюхи, события и результаты.
 * Запуск: pnpm test:chess
 */
import assert from 'node:assert';
import * as chessMod from '../games/chess/index.ts';
import * as E from '../games/chess/engine.ts';

const game: any = (chessMod as any).default?.default ?? (chessMod as any).default ?? chessMod;

let passed = 0;
let failed = 0;
const failures: string[] = [];
const queue: Promise<void>[] = [];

function test(name: string, fn: () => void | Promise<void>) {
  const p = Promise.resolve()
    .then(fn)
    .then(() => { passed++; console.log('  ✓ ' + name); })
    .catch((e) => { failed++; failures.push(name + ': ' + e.message); console.log('  ✗ ' + name + ' → ' + e.message); });
  queue.push(p);
}

// ===== Помощники =====

const W = 1, B = 2; // userId белого и чёрного по умолчанию
const P = (userId: number) => ({ userId, nickname: 'Игрок' + userId });
const sq = E.parseSquare;

function newGame(options: Record<string, any> = {}, players = [P(W), P(B)]): any {
  return game.createState(players, options);
}

function act(state: any, userId: number, action: string, data?: any) {
  return game.onAction(state, userId, action, data);
}

function move(state: any, userId: number, from: string, to: string, promotion?: string) {
  return act(state, userId, 'move', { from: sq(from), to: sq(to), ...(promotion ? { promotion } : {}) });
}

/** Пройти последовательность ходов ('e2e4 e7e5 …'): первый — белым, второй — чёрным и т.д. */
function play(state: any, moves: string, white = W, black = B) {
  moves.split(/\s+/).filter(Boolean).forEach((m, i) => {
    const res = move(state, i % 2 === 0 ? white : black, m.slice(0, 2), m.slice(2, 4), m.length > 4 ? m[4] : undefined);
    const err = res.events.find((e: any) => e.type === 'error');
    assert.ok(!err, `ход ${m} не должен давать ошибку: ${err?.data?.message}`);
  });
}

/** «Прошло» ms с момента старта часов текущего хода */
function elapse(state: any, ms: number) {
  assert.notEqual(state.turnStartedAt, null, 'часы должны идти');
  state.turnStartedAt -= ms;
}

function types(res: any): string[] {
  return res.events.map((e: any) => e.type);
}

function errorMessage(res: any): string | undefined {
  return res.events.find((e: any) => e.type === 'error')?.data?.message;
}

function boardString(state: any): string {
  return state.pos.board.map((p: string | null) => p ?? '.').join('');
}

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

// ===== 1. Perft: генератор ходов =====

console.log('\n== Perft ==');
const PERFT: Array<[string, number, number]> = [
  [START, 1, 20],
  [START, 2, 400],
  [START, 3, 8902],
  [START, 4, 197281],
  [START, 5, 4865609],
  ['r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', 4, 4085603],
  ['8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', 5, 674624],
  ['r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', 4, 422333],
  ['rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', 4, 2103487],
  // Позиция 6 (С. Эдвардс): 3 894 594 — каноническая запись (слон на g5 — белый, на g4 — чёрный)
  ['r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10', 4, 3894594],
  // Тот же FEN с перепутанными цветами слонов g4/g5 (так был записан в задании): у него своё значение,
  // подтверждено независимой библиотекой chess.js
  ['r4rk1/1pp1qppp/p1np1n2/2b1p1b1/2B1P1B1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10', 4, 3812850],
];
for (const [fen, depth, expected] of PERFT) {
  test(`perft depth ${depth}: ${fen.slice(0, 28)}…`, () => {
    const t = Date.now();
    const n = E.perft(E.parseFen(fen), depth);
    console.log(`      ${n} узлов (${Date.now() - t} мс)`);
    assert.strictEqual(n, expected);
  });
}

// ===== 2. Движок =====

console.log('\n== Движок ==');

test('squareName / parseSquare', () => {
  assert.strictEqual(E.squareName(0), 'a1');
  assert.strictEqual(E.squareName(7), 'h1');
  assert.strictEqual(E.squareName(56), 'a8');
  assert.strictEqual(E.squareName(63), 'h8');
  assert.strictEqual(sq('a1'), 0);
  assert.strictEqual(sq('h8'), 63);
  assert.strictEqual(sq('e4'), 28);
  assert.strictEqual(E.parseSquare('zz'), -1);
});

test('toFen / parseFen: округление эталонных позиций', () => {
  for (const [fen] of PERFT) assert.strictEqual(E.toFen(E.parseFen(fen)), fen);
});

test('makeMove не мутирует исходную позицию', () => {
  const pos = E.initialPosition();
  const before = JSON.stringify(pos);
  const m = E.legalMoves(pos).find((x) => x.from === sq('e2') && x.to === sq('e4'))!;
  const next = E.makeMove(pos, m);
  assert.strictEqual(JSON.stringify(pos), before);
  assert.strictEqual(next.board[sq('e4')], 'P');
  assert.strictEqual(pos.board[sq('e2')], 'P');
  assert.strictEqual(pos.board[sq('e4')], null);
});

test('isAttacked / inCheck / boardStatus', () => {
  const pos = E.initialPosition();
  assert.strictEqual(E.isAttacked(pos.board, sq('d3'), 'w'), true, 'пешка c2/e2 бьёт d3');
  assert.strictEqual(E.isAttacked(pos.board, sq('e4'), 'w'), false);
  assert.strictEqual(E.isAttacked(pos.board, sq('e5'), 'b'), false);
  assert.strictEqual(E.inCheck(pos), false);
  assert.strictEqual(E.boardStatus(pos), 'playing');
  const mated = E.parseFen('rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3');
  assert.strictEqual(E.inCheck(mated, 'w'), true);
  assert.strictEqual(E.inCheck(mated, 'b'), false);
  assert.strictEqual(E.boardStatus(mated), 'checkmate');
  const stalemated = E.parseFen('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
  assert.strictEqual(E.boardStatus(stalemated), 'stalemate');
  assert.strictEqual(E.legalMoves(stalemated).length, 0);
});

test('san: взятия, превращение, рокировка, шах/мат, неоднозначность', () => {
  const find = (pos: E.Position, from: string, to: string, promotion: string | null = null) =>
    E.legalMoves(pos).find((m) => m.from === sq(from) && m.to === sq(to) && m.promotion === promotion)!;
  let pos = E.parseFen(START);
  assert.strictEqual(E.san(pos, find(pos, 'e2', 'e4')), 'e4');
  pos = E.makeMove(pos, find(pos, 'e2', 'e4'));
  pos = E.makeMove(pos, find(pos, 'd7', 'd5'));
  assert.strictEqual(E.san(pos, find(pos, 'e4', 'd5')), 'exd5');
  const promo = E.parseFen('7k/4P3/8/8/8/8/8/K7 w - - 0 1');
  assert.strictEqual(E.san(promo, find(promo, 'e7', 'e8', 'q')), 'e8=Q+');
  assert.strictEqual(E.san(promo, find(promo, 'e7', 'e8', 'n')), 'e8=N');
  const castle = E.parseFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
  assert.strictEqual(E.san(castle, find(castle, 'e1', 'g1')), 'O-O');
  assert.strictEqual(E.san(castle, find(castle, 'e1', 'c1')), 'O-O-O');
  const knights = E.parseFen('7k/8/8/8/8/8/8/KN3N2 w - - 0 1');
  assert.strictEqual(E.san(knights, find(knights, 'b1', 'd2')), 'Nbd2');
  assert.strictEqual(E.san(knights, find(knights, 'f1', 'd2')), 'Nfd2');
  const rooks = E.parseFen('7k/8/8/R7/8/8/8/R5K1 w - - 0 1');
  assert.strictEqual(E.san(rooks, find(rooks, 'a1', 'a3')), 'R1a3');
  assert.strictEqual(E.san(rooks, find(rooks, 'a5', 'a3')), 'R5a3');
  const mate = E.parseFen('r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4');
  assert.strictEqual(E.san(mate, find(mate, 'h5', 'f7')), 'Qxf7#');
});

test('positionKey: взятие на проходе влияет на ключ, только если оно легально', () => {
  const start = E.initialPosition();
  const after = E.makeMove(start, E.legalMoves(start).find((m) => m.from === sq('e2') && m.to === sq('e4'))!);
  assert.strictEqual(after.ep, sq('e3'));
  assert.strictEqual(E.positionKey(after), E.positionKey({ ...after, ep: null }), 'у чёрных нет пешки, способной взять');
  const withPawn = E.parseFen('k7/8/8/8/3p4/8/4P3/K7 w - - 0 1');
  const cap = E.makeMove(withPawn, E.legalMoves(withPawn).find((m) => m.from === sq('e2') && m.to === sq('e4'))!);
  assert.strictEqual(E.legalMoves(cap).some((m) => m.ep), true);
  assert.notStrictEqual(E.positionKey(cap), E.positionKey({ ...cap, ep: null }));
  // Права на рокировку — часть ключа
  const rights = E.parseFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
  assert.notStrictEqual(E.positionKey(rights), E.positionKey({ ...rights, castling: [] }));
});

test('hasInsufficientMaterial / canCheckmate', () => {
  const h = (fen: string) => E.hasInsufficientMaterial(E.parseFen(fen));
  assert.strictEqual(h('k7/8/8/8/8/8/8/K7 w - - 0 1'), true, 'K vs K');
  assert.strictEqual(h('k7/8/8/8/8/8/8/K6B w - - 0 1'), true, 'K+B vs K');
  assert.strictEqual(h('k7/8/8/8/8/8/8/K6N w - - 0 1'), true, 'K+N vs K');
  assert.strictEqual(h('k7/8/8/8/8/8/8/K6R w - - 0 1'), false, 'K+R vs K');
  assert.strictEqual(h('k7/8/8/8/8/8/8/K6P w - - 0 1'), false, 'K+P vs K');
  assert.strictEqual(h('k7/8/8/8/8/8/8/K1N1B3 w - - 0 1'), false, 'K+N+B vs K');
  assert.strictEqual(h('k7/8/5b2/8/8/2B5/8/K7 w - - 0 1'), true, 'слоны одного цвета полей');
  assert.strictEqual(h('k7/7b/8/8/8/2B5/8/K7 w - - 0 1'), false, 'слоны разных цветов');
  const c = (fen: string, color: E.Color) => E.canCheckmate(E.parseFen(fen).board, color);
  assert.strictEqual(c('k7/8/8/8/8/8/8/K7 w - - 0 1', 'w'), false);
  assert.strictEqual(c('k7/8/8/8/8/8/8/K6B w - - 0 1', 'w'), false);
  assert.strictEqual(c('k7/8/8/8/8/8/8/K6N w - - 0 1', 'w'), false);
  assert.strictEqual(c('k7/8/8/8/8/8/8/K6R w - - 0 1', 'w'), true);
  assert.strictEqual(c('k7/8/8/8/8/8/8/K6P w - - 0 1', 'w'), true);
  assert.strictEqual(c('k7/8/8/8/8/8/8/K1N1B3 w - - 0 1', 'w'), true);
});

test('startPosition960: 518 — классика; все 960 расстановок корректны', () => {
  assert.strictEqual(E.startPosition960(518).fen, START);
  assert.strictEqual(E.startPosition960(0).number, 0);
  assert.strictEqual(E.startPosition960(959).number, 959);
  const seen = new Set<string>();
  for (let n = 0; n < 960; n++) {
    const { pos, fen, number } = E.startPosition960(n);
    assert.strictEqual(number, n);
    assert.strictEqual(E.toFen(E.parseFen(fen)), fen, 'FEN округляется');
    const rank1 = pos.board.slice(0, 8) as string[];
    const filesOf = (piece: string) => rank1.map((p, f) => (p === piece ? f : -1)).filter((f) => f >= 0);
    assert.deepStrictEqual(filesOf('B').length, 2);
    assert.notStrictEqual((filesOf('B')[0] + filesOf('B')[1]) % 2, 0, 'слоны на полях разного цвета');
    assert.deepStrictEqual(filesOf('N').length, 2);
    assert.deepStrictEqual(filesOf('R').length, 2);
    const kf = rank1.indexOf('K');
    assert.ok(filesOf('R')[0] < kf && kf < filesOf('R')[1], 'король между ладьями');
    assert.deepStrictEqual([...pos.castling].sort((a, b) => a - b), [...filesOf('R'), ...filesOf('R').map((f) => 56 + f)].sort((a, b) => a - b));
    seen.add(fen.split(' ')[0]);
  }
  assert.strictEqual(seen.size, 960, 'все расстановки различны');
  const random = E.startPosition960();
  assert.ok(random.number >= 0 && random.number < 960);
});

/** Партия из заданной позиции: игрок W — белые, B — чёрные */
function fromFen(fen: string, extra: Record<string, any> = {}): any {
  return newGame({ whiteUserId: W, baseMinutes: 0, startFen: fen, ...extra });
}

const sameKeys = (obj: any, keys: string[]) => assert.deepStrictEqual(Object.keys(obj).sort(), [...keys].sort());

// ===== 3. Модуль: создание партии и вьюхи =====

console.log('\n== Модуль: создание и вьюхи ==');

test('createState: дефолтные настройки и состав состояния', () => {
  const st = newGame();
  assert.strictEqual(st.status, 'playing');
  assert.strictEqual(st.variant, 'standard');
  assert.strictEqual(st.startFen, null);
  assert.deepStrictEqual(st.clocks, { w: 600000, b: 600000 });
  assert.strictEqual(st.baseMinutes, 10);
  assert.strictEqual(st.incrementSeconds, 5);
  assert.strictEqual(st.history.length, 0);
  assert.strictEqual(st.keys.length, 1, 'ключ стартовой позиции');
  assert.strictEqual(typeof st.turnStartedAt, 'number');
  assert.strictEqual(st.tiebreak, false);
  assert.strictEqual(st.armageddon, null);
  assert.strictEqual(st.tournament, null);
  assert.strictEqual(st.result, null);
  assert.strictEqual(st.drawOffer, null);
  assert.strictEqual(st.lastError, null);
  assert.strictEqual(game.isFinished(st), false);
  assert.deepStrictEqual(game.getResults(st), [], 'до конца партии результатов нет');
  sameKeys(JSON.parse(JSON.stringify(st)), [
    'players', 'whiteUserId', 'blackUserId', 'variant', 'pos', 'startFen', 'history', 'keys', 'clocks',
    'turnStartedAt', 'baseMinutes', 'incrementSeconds', 'status', 'result', 'drawOffer', 'lastMove', 'captured',
    'tiebreak', 'armageddon', 'tournament', 'createdAt', 'lastError',
  ]);
});

test('настройки: mergeSettings ограничивает значения; контекст турнира попадает в состояние', () => {
  const st = newGame({ baseMinutes: 999, incrementSeconds: -4, variant: '960', tournamentId: 7, roundNumber: 3, tableNumber: 12 });
  assert.strictEqual(st.baseMinutes, 180);
  assert.strictEqual(st.incrementSeconds, 0);
  assert.strictEqual(st.variant, '960');
  assert.deepStrictEqual(st.tournament, { id: 7, roundNumber: 3, tableNumber: 12 });
  assert.deepStrictEqual(game.getPublicView(st).tournament, { id: 7, roundNumber: 3, tableNumber: 12 });
  assert.strictEqual(game.getPublicView(st).startFen, st.startFen);
  assert.notStrictEqual(st.startFen, null, 'для 960 стартовая позиция записана в FEN');
});

test('цвета: whiteUserId задаёт белого, иначе случайно', () => {
  const forced = newGame({ whiteUserId: B });
  assert.strictEqual(forced.players.find((p: any) => p.userId === B).color, 'w');
  assert.strictEqual(forced.players.find((p: any) => p.userId === W).color, 'b');
  assert.strictEqual(forced.whiteUserId, B);
  assert.strictEqual(forced.blackUserId, W);
  const forcedW = newGame({ whiteUserId: W });
  assert.strictEqual(forcedW.players.find((p: any) => p.userId === W).color, 'w');
  assert.strictEqual(game.getPublicView(forcedW).white.userId, W);
  assert.strictEqual(game.getPublicView(forcedW).black.userId, B);
  let sawWhite = false, sawBlack = false;
  for (let i = 0; i < 40; i++) {
    if (newGame().players[0].color === 'w') sawWhite = true; else sawBlack = true;
  }
  assert.ok(sawWhite && sawBlack, 'без whiteUserId цвета случайны');
});

test('публичная вьюха: набор полей по контракту', () => {
  const v = game.getPublicView(newGame({ whiteUserId: W }));
  sameKeys(v, [
    'game', 'variant', 'startFen', 'board', 'turn', 'players', 'white', 'black', 'clocks', 'turnStartedAt',
    'serverNow', 'timeControl', 'status', 'result', 'lastMove', 'check', 'checkSquare', 'history', 'moveNumber',
    'captured', 'material', 'drawOffer', 'tiebreak', 'armageddon', 'tournament', 'createdAt',
  ]);
  assert.strictEqual(v.game, 'chess');
  assert.deepStrictEqual(v.players, [
    { userId: W, nickname: 'Игрок1', color: 'w' }, { userId: B, nickname: 'Игрок2', color: 'b' },
  ]);
  assert.deepStrictEqual(v.white, { userId: W, nickname: 'Игрок1' });
  assert.deepStrictEqual(v.black, { userId: B, nickname: 'Игрок2' });
  assert.deepStrictEqual(v.clocks, { w: 600000, b: 600000 });
  assert.deepStrictEqual(v.timeControl, { baseMinutes: 10, incrementSeconds: 5 });
  assert.strictEqual(v.status, 'playing');
  assert.strictEqual(v.turn, 'w');
  assert.strictEqual(v.board.length, 64);
  assert.strictEqual(v.board[0], 'R');
  assert.strictEqual(v.board[63], 'r');
  assert.strictEqual(v.moveNumber, 1);
  assert.deepStrictEqual(v.material, { w: 39, b: 39 });
  assert.deepStrictEqual(v.captured, { w: [], b: [] });
  assert.strictEqual(v.tiebreak, false);
  assert.strictEqual(v.check, false);
  assert.strictEqual(v.checkSquare, null);
  assert.strictEqual(typeof v.serverNow, 'number');
  assert.strictEqual(typeof v.createdAt, 'number');
});

test('приватная вьюха: набор полей по контракту', () => {
  const st = newGame({ whiteUserId: W });
  const v = game.getPrivateView(st, W);
  sameKeys(v, [
    'game', 'color', 'isMyTurn', 'legalMoves', 'drawOfferFromOpponent', 'canOfferDraw', 'canClaimThreefold',
    'canClaimFifty', 'repetitionCount', 'myClock', 'oppClock', 'serverNow', 'lastError',
  ]);
  assert.strictEqual(v.game, 'chess');
  assert.strictEqual(v.color, 'w');
  assert.strictEqual(v.myClock, 600000);
  assert.strictEqual(v.oppClock, 600000);
  assert.strictEqual(v.repetitionCount, 1);
  assert.strictEqual(game.getPrivateView(st, B).color, 'b');
  assert.strictEqual(game.getPrivateView(st, 999).color, null, 'наблюдатель без цвета');
});

test('ход: событие move, история, lastMove, часы, material и captured', () => {
  const st = newGame({ whiteUserId: W, baseMinutes: 5, incrementSeconds: 3 });
  elapse(st, 1500);
  const res = move(st, W, 'e2', 'e4');
  assert.deepStrictEqual(types(res), ['move']);
  // Время хода считается по реальным часам процесса: между elapse() и move()
  // может пройти 1–2 мс, поэтому время проверяем с допуском, а не на точное равенство
  const ev = res.events[0].data;
  assert.deepStrictEqual({ ...ev, clockAfter: null }, {
    san: 'e4', color: 'w', from: sq('e2'), to: sq('e4'), piece: 'p', captured: null, promotion: null,
    castle: null, ep: false, check: false, clockAfter: null, moveNumber: 1,
  });
  assert.strictEqual(ev.clockAfter.b, 5 * 60000);
  assert.ok(Math.abs(ev.clockAfter.w - (5 * 60000 - 1500 + 3000)) <= 10, `clockAfter.w=${ev.clockAfter.w}`);
  const v = game.getPublicView(st);
  assert.deepStrictEqual(v.lastMove, { from: sq('e2'), to: sq('e4') });
  assert.strictEqual(v.history.length, 1);
  assert.deepStrictEqual({ san: v.history[0].san, from: v.history[0].from, to: v.history[0].to, color: v.history[0].color },
    { san: 'e4', from: sq('e2'), to: sq('e4'), color: 'w' });
  assert.ok(Math.abs(v.history[0].clockAfter - (5 * 60000 + 1500)) <= 10, `clockAfter=${v.history[0].clockAfter}`);
  assert.ok(Math.abs(v.history[0].timeSpent - 1500) <= 10, `timeSpent=${v.history[0].timeSpent}`);
  assert.strictEqual(v.moveNumber, 1, 'после хода белых будет 1-й ход чёрных');
  assert.strictEqual(v.turn, 'b');
  assert.strictEqual(game.getPrivateView(st, B).myClock, 5 * 60000);
  assert.strictEqual(errorMessage(move(st, B, 'd7', 'd5')), undefined);
  assert.strictEqual(errorMessage(move(st, W, 'e4', 'd5')), undefined);
  const v2 = game.getPublicView(st);
  assert.strictEqual(v2.history[2].san, 'exd5');
  assert.deepStrictEqual(v2.captured, { w: ['p'], b: [] });
  assert.deepStrictEqual(v2.material, { w: 39, b: 38 });
  assert.strictEqual(st.keys.length, 4);
  assert.strictEqual(v2.moveNumber, 2);
});

test('шах: событие check, поля check и checkSquare, у соперника только уход от шаха', () => {
  const st = newGame({ whiteUserId: W });
  play(st, 'e2e4 e7e5 d1h5 b8c6');
  const res = move(st, W, 'h5', 'f7');
  assert.deepStrictEqual(types(res), ['move', 'check']);
  assert.deepStrictEqual(res.events[0].data.san, 'Qxf7+');
  assert.strictEqual(res.events[0].data.captured, 'p');
  assert.deepStrictEqual(res.events[1].data, { color: 'b' });
  const v = game.getPublicView(st);
  assert.strictEqual(v.check, true);
  assert.strictEqual(v.checkSquare, sq('e8'));
  assert.deepStrictEqual(game.getPrivateView(st, B).legalMoves, [{ from: sq('e8'), to: sq('f7'), capture: true }]);
  assert.strictEqual(game.getPrivateView(st, W).legalMoves.length, 0);
});

test('ошибки: «не ваш ход» и недопустимый ход; текст видит только провинившийся, позиция не меняется', () => {
  const st = newGame({ whiteUserId: W });
  const before = boardString(st);
  const notTurn = move(st, B, 'e7', 'e5');
  assert.deepStrictEqual(types(notTurn), ['error']);
  assert.strictEqual(errorMessage(notTurn), 'Не ваш ход');
  assert.strictEqual(game.getPrivateView(st, B).lastError?.message, 'Не ваш ход', 'текст видит только провинившийся');
  assert.strictEqual(game.getPrivateView(st, W).lastError, null);
  const illegal = move(st, W, 'e2', 'e5');
  assert.strictEqual(errorMessage(illegal), 'Недопустимый ход');
  assert.strictEqual(errorMessage(act(st, W, 'dance')), 'Неизвестное действие');
  assert.strictEqual(errorMessage(move(st, W, 'e2', 'zz')), 'Недопустимый ход');
  assert.strictEqual(errorMessage(act(st, 999, 'move', { from: 12, to: 28 })), undefined, 'наблюдатель игнорируется');
  assert.strictEqual(boardString(st), before);
  assert.strictEqual(st.history.length, 0);
  assert.strictEqual(st.status, 'playing');
  assert.deepStrictEqual(game.getPrivateView(st, W).lastError, { message: 'Недопустимый ход', at: st.lastError.at });
  assert.strictEqual(game.getPrivateView(st, B).lastError, null, 'последняя ошибка — белых, чёрным она не видна');
  // Ключи ошибок уникальны даже в одну миллисекунду — клиент показывает каждую один раз
  const at1 = st.lastError.at;
  move(st, W, 'e2', 'e5');
  assert.strictEqual(st.lastError.at > at1, true);
});

test('приватная вьюха: legalMoves только на своём ходу и только своими фигурами', () => {
  const st = newGame({ whiteUserId: W });
  const white = game.getPrivateView(st, W);
  const black = game.getPrivateView(st, B);
  assert.strictEqual(white.isMyTurn, true);
  assert.strictEqual(black.isMyTurn, false);
  assert.strictEqual(white.legalMoves.length, 20);
  assert.deepStrictEqual(black.legalMoves, []);
  for (const m of white.legalMoves) {
    const piece: string = st.pos.board[m.from];
    assert.strictEqual(piece, piece.toUpperCase(), 'ход только белой фигурой');
    assert.ok(m.from >= 8 && m.from < 16 || [0, 1, 5, 6, 7].includes(m.from), 'только 1–2-я горизонтали');
    assert.strictEqual(m.capture, false);
    assert.strictEqual(m.promotions, undefined);
  }
  move(st, W, 'e2', 'e4');
  assert.deepStrictEqual(game.getPrivateView(st, W).legalMoves, []);
  const blackMoves = game.getPrivateView(st, B).legalMoves;
  assert.strictEqual(blackMoves.length, 20);
  for (const m of blackMoves) assert.ok(m.from >= 48, 'только 7–8-я горизонтали');
  assert.strictEqual(game.getPrivateView(st, B).isMyTurn, true);
  const stranger = game.getPrivateView(st, 999);
  assert.strictEqual(stranger.isMyTurn, false);
  assert.deepStrictEqual(stranger.legalMoves, []);
  assert.strictEqual(stranger.myClock, null);
  assert.strictEqual(stranger.oppClock, null);
});

test('приватная вьюха: флаги заявления ничьей и repetitionCount', () => {
  const st = newGame({ whiteUserId: W });
  play(st, 'g1f3 g8f6 f3g1 f6g8');
  let v = game.getPrivateView(st, W);
  assert.strictEqual(v.repetitionCount, 2);
  assert.strictEqual(v.canClaimThreefold, false);
  assert.strictEqual(v.canClaimFifty, false);
  assert.strictEqual(v.canOfferDraw, true);
  assert.strictEqual(v.drawOfferFromOpponent, false);
  assert.strictEqual(errorMessage(act(st, B, 'claim_draw', { type: 'threefold' })), 'Заявить о ничьей может только тот, чей ход');
  play(st, 'g1f3 g8f6 f3g1 f6g8');
  v = game.getPrivateView(st, W);
  assert.strictEqual(v.repetitionCount, 3);
  assert.strictEqual(v.canClaimThreefold, true);
  assert.strictEqual(game.getPrivateView(st, B).canClaimThreefold, false, 'ход белых — заявлять могут только они');
});

// ===== 4. Мат и пат =====

console.log('\n== Мат и пат ==');

test('детский мат: чёрные ставят мат в 2 хода', () => {
  const st = newGame({ whiteUserId: W });
  play(st, 'f2f3 e7e5 g2g4');
  const res = move(st, B, 'd8', 'h4');
  assert.deepStrictEqual(types(res), ['move', 'check', 'checkmate', 'finished']);
  assert.deepStrictEqual(res.events[2].data, { color: 'w' });
  assert.deepStrictEqual(res.events[3].data, { result: { winner: 'b', reason: 'checkmate', reasonText: 'Мат' } });
  assert.deepStrictEqual(st.result, { winner: 'b', reason: 'checkmate', reasonText: 'Мат' });
  assert.strictEqual(st.history[3].san, 'Qh4#');
  assert.strictEqual(game.isFinished(st), true);
  const after = boardString(st);
  assert.deepStrictEqual(types(move(st, W, 'a2', 'a3')), [], 'после конца партии ходы игнорируются');
  assert.strictEqual(boardString(st), after);
  assert.deepStrictEqual(types(act(st, W, 'resign')), []);
});

test('учёный мат в 4 хода: победа белых, событие checkmate, результат и статистика', () => {
  const st = newGame({ whiteUserId: W });
  play(st, 'e2e4 e7e5 f1c4 b8c6 d1h5 g8f6');
  const res = move(st, W, 'h5', 'f7');
  assert.deepStrictEqual(types(res), ['move', 'check', 'checkmate', 'finished']);
  assert.strictEqual(res.events[0].data.san, 'Qxf7#');
  assert.strictEqual(res.events[0].data.moveNumber, 4);
  const v = game.getPublicView(st);
  assert.strictEqual(v.status, 'finished');
  assert.deepStrictEqual(v.result, { winner: 'w', reason: 'checkmate', reasonText: 'Мат' });
  assert.strictEqual(v.check, true);
  assert.strictEqual(v.checkSquare, sq('e8'));
  assert.strictEqual(v.turnStartedAt, null);
  assert.strictEqual(v.moveNumber, 4);
  assert.deepStrictEqual(v.captured, { w: ['p'], b: [] });
  assert.deepStrictEqual(game.getResults(st), [
    { userId: W, place: 1, score: 1, stats: { color: 'w', result: 'win', reason: 'checkmate', moves: 4 } },
    { userId: B, place: 2, score: 0, stats: { color: 'b', result: 'loss', reason: 'checkmate', moves: 4 } },
  ]);
  assert.strictEqual(game.getResults(st)[0].draw, undefined, 'у победителя нет флага ничьей');
});

test('пат: ничья сразу после хода', () => {
  const st = fromFen('7k/8/6K1/8/5Q2/8/8/8 w - - 0 1');
  const res = move(st, W, 'f4', 'f7');
  assert.deepStrictEqual(types(res), ['move', 'draw', 'finished']);
  assert.deepStrictEqual(res.events[1].data, { reason: 'stalemate', reasonText: 'Пат' });
  assert.deepStrictEqual(st.result, { winner: 'draw', reason: 'stalemate', reasonText: 'Пат' });
  assert.deepStrictEqual(game.getResults(st), [
    { userId: W, place: 1, draw: true, score: 0.5, stats: { color: 'w', result: 'draw', reason: 'stalemate', moves: 1 } },
    { userId: B, place: 1, draw: true, score: 0.5, stats: { color: 'b', result: 'draw', reason: 'stalemate', moves: 1 } },
  ]);
});

test('мат важнее правила 75 ходов: мат на 150-м полуходе — победа', () => {
  const st = fromFen('7k/6R1/5K2/8/8/8/8/R7 w - - 149 80');
  const res = move(st, W, 'a1', 'a8');
  assert.strictEqual(st.pos.halfmove, 150);
  assert.deepStrictEqual(st.result, { winner: 'w', reason: 'checkmate', reasonText: 'Мат' });
  assert.deepStrictEqual(types(res), ['move', 'check', 'checkmate', 'finished']);
  assert.strictEqual(res.events[0].data.san, 'Ra8#');
});

// ===== 5. Рокировка =====

console.log('\n== Рокировка ==');
const CASTLE = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
const at = (st: any, sqs: string[]) => sqs.map((s) => st.pos.board[sq(s)]);

test('рокировка: оба фланга с обеих сторон, расстановка, SAN, события, потеря прав', () => {
  // Белые в короткую, чёрные в длинную
  const st = fromFen(CASTLE);
  let res = move(st, W, 'e1', 'g1');
  assert.deepStrictEqual(types(res), ['move']);
  assert.deepStrictEqual(res.events[0].data, {
    san: 'O-O', color: 'w', from: sq('e1'), to: sq('g1'), piece: 'k', captured: null, promotion: null,
    castle: 'K', ep: false, check: false, clockAfter: null, moveNumber: 1,
  });
  assert.deepStrictEqual(at(st, ['e1', 'f1', 'g1', 'h1', 'a1']), [null, 'R', 'K', null, 'R']);
  assert.deepStrictEqual(st.lastMove, { from: sq('e1'), to: sq('g1') });
  assert.deepStrictEqual(st.pos.castling, [63, 56], 'король ходил — белые потеряли оба права');
  res = move(st, B, 'e8', 'c8');
  assert.strictEqual(res.events[0].data.san, 'O-O-O');
  assert.strictEqual(res.events[0].data.castle, 'Q');
  assert.deepStrictEqual(at(st, ['a8', 'b8', 'c8', 'd8', 'e8']), [null, null, 'k', 'r', null]);
  assert.deepStrictEqual(st.pos.castling, [], 'оба короля походили — прав не осталось');
  // Белые в длинную
  const st2 = fromFen(CASTLE);
  res = move(st2, W, 'e1', 'c1');
  assert.strictEqual(res.events[0].data.san, 'O-O-O');
  assert.deepStrictEqual(at(st2, ['a1', 'b1', 'c1', 'd1', 'e1']), [null, null, 'K', 'R', null]);
  assert.deepStrictEqual(st2.pos.castling, [63, 56]);
  // Чёрные в короткую
  const st3 = fromFen('r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1');
  res = move(st3, B, 'e8', 'g8');
  assert.strictEqual(res.events[0].data.san, 'O-O');
  assert.deepStrictEqual(at(st3, ['e8', 'f8', 'g8', 'h8']), [null, 'r', 'k', null]);
  assert.deepStrictEqual(st3.pos.castling, [7, 0]);
});

test('рокировка в приватной вьюхе: castle и capture: false', () => {
  const moves = game.getPrivateView(fromFen(CASTLE), W).legalMoves.filter((m: any) => m.castle);
  assert.deepStrictEqual(moves, [
    { from: sq('e1'), to: sq('g1'), capture: false, castle: 'K' },
    { from: sq('e1'), to: sq('c1'), capture: false, castle: 'Q' },
  ]);
});

test('рокировка запрещена: через битое поле, под шахом, при занятых клетках', () => {
  // Чёрная ладья f8 бьёт f1 — короткая запрещена, длинная разрешена
  let st = fromFen('r3kr2/8/8/8/8/8/8/R3K2R w KQq - 0 1');
  assert.strictEqual(errorMessage(move(st, W, 'e1', 'g1')), 'Недопустимый ход');
  assert.strictEqual(errorMessage(move(st, W, 'e1', 'c1')), undefined);
  assert.deepStrictEqual(at(st, ['c1', 'd1']), ['K', 'R']);
  // Чёрный ферзь f3 бьёт f1 (путь короткой) и d1 (путь длинной) — запрещены обе
  st = fromFen('r3k2r/8/8/8/8/5q2/8/R3K2R w KQkq - 0 1');
  assert.strictEqual(game.getPublicView(st).check, false, 'сам король не под шахом');
  assert.strictEqual(errorMessage(move(st, W, 'e1', 'g1')), 'Недопустимый ход');
  assert.strictEqual(errorMessage(move(st, W, 'e1', 'c1')), 'Недопустимый ход');
  // Король под шахом — рокировки нет вовсе
  st = fromFen('r3k2r/8/8/8/8/4q3/8/R3K2R w KQkq - 0 1');
  assert.strictEqual(game.getPublicView(st).check, true);
  assert.strictEqual(errorMessage(move(st, W, 'e1', 'g1')), 'Недопустимый ход');
  assert.strictEqual(errorMessage(move(st, W, 'e1', 'c1')), 'Недопустимый ход');
  // Клетки между королём и ладьёй заняты
  st = fromFen('r3k2r/8/8/8/8/8/8/RN2K1NR w KQkq - 0 1');
  assert.strictEqual(errorMessage(move(st, W, 'e1', 'g1')), 'Недопустимый ход');
  assert.strictEqual(errorMessage(move(st, W, 'e1', 'c1')), 'Недопустимый ход');
  st = fromFen('r3k2r/8/8/8/8/8/8/R3K1NR w KQkq - 0 1');
  assert.strictEqual(errorMessage(move(st, W, 'e1', 'g1')), 'Недопустимый ход');
  assert.strictEqual(errorMessage(move(st, W, 'e1', 'c1')), undefined, 'длинная не требует пустых b1');
  // Ладья на b1 мешает длинной рокировке (ладья идёт через b1)…
  st = fromFen('r3k2r/8/8/8/8/8/8/RN2K2R w KQkq - 0 1');
  assert.strictEqual(errorMessage(move(st, W, 'e1', 'c1')), 'Недопустимый ход');
  assert.strictEqual(errorMessage(move(st, W, 'e1', 'g1')), undefined);
  // …а битое поле b1 — не мешает: король идёт только через e1, d1, c1
  st = fromFen('r3k2r/8/8/8/8/8/b7/R3K2R w KQkq - 0 1');
  assert.strictEqual(errorMessage(move(st, W, 'e1', 'c1')), undefined);
});

test('рокировка запрещена после хода короля или ладьи; взятие ладьи тоже снимает право', () => {
  // Король сходил и вернулся
  let st = fromFen(CASTLE);
  move(st, W, 'e1', 'e2');
  assert.deepStrictEqual(st.pos.castling, [63, 56], 'король ходил — оба права белых потеряны');
  move(st, B, 'a8', 'b8');
  move(st, W, 'e2', 'e1');
  move(st, B, 'b8', 'a8');
  assert.strictEqual(errorMessage(move(st, W, 'e1', 'g1')), 'Недопустимый ход');
  assert.strictEqual(errorMessage(move(st, W, 'e1', 'c1')), 'Недопустимый ход');
  assert.deepStrictEqual(st.pos.castling, [63], 'ладья a8 ходила — право чёрных на длинную тоже потеряно');
  // Ладья h1 сходила и вернулась: короткая запрещена, длинная разрешена
  st = fromFen(CASTLE);
  move(st, W, 'h1', 'h2');
  move(st, B, 'a8', 'b8');
  move(st, W, 'h2', 'h1');
  move(st, B, 'b8', 'a8');
  assert.strictEqual(errorMessage(move(st, W, 'e1', 'g1')), 'Недопустимый ход');
  assert.strictEqual(errorMessage(move(st, W, 'e1', 'c1')), undefined);
  // Чёрный конь берёт ладью h1 — право исчезает
  st = fromFen('r3k2r/8/8/8/8/6n1/8/R3K2R b KQkq - 0 1');
  assert.strictEqual(errorMessage(move(st, B, 'g3', 'h1')), undefined);
  assert.deepStrictEqual(st.pos.castling, [0, 63, 56]);
});

// ===== 6. Рокировка Chess960 =====

console.log('\n== Рокировка Chess960 ==');

test('960: король «берёт» свою ладью (K e1, R g1) — после рокировки Kg1/Rf1', () => {
  const st = fromFen('r3k2r/8/8/8/8/8/8/R3K1R1 w GQkq - 0 1');
  const castleMoves = game.getPrivateView(st, W).legalMoves.filter((m: any) => m.castle);
  assert.deepStrictEqual(castleMoves, [
    { from: sq('e1'), to: sq('g1'), capture: false, castle: 'K' },
    { from: sq('e1'), to: sq('c1'), capture: false, castle: 'Q' },
  ]);
  const res = move(st, W, 'e1', 'g1');
  assert.deepStrictEqual(types(res), ['move']);
  assert.strictEqual(res.events[0].data.castle, 'K');
  assert.strictEqual(res.events[0].data.san, 'O-O');
  assert.strictEqual(res.events[0].data.captured, null, 'своя ладья — не взятие');
  assert.deepStrictEqual(at(st, ['e1', 'f1', 'g1', 'a1']), [null, 'R', 'K', 'R']);
  assert.deepStrictEqual(st.pos.castling, [63, 56]);
  // Длинная: K c1 / R d1
  const st2 = fromFen('r3k2r/8/8/8/8/8/8/R3K1R1 w GQkq - 0 1');
  const res2 = move(st2, W, 'e1', 'c1');
  assert.strictEqual(res2.events[0].data.san, 'O-O-O');
  assert.deepStrictEqual(at(st2, ['a1', 'c1', 'd1', 'e1', 'g1']), [null, 'K', 'R', null, 'R']);
});

test('960: ладья остаётся на месте (K e1, R f1); король остаётся на месте (K c1, R a1)', () => {
  // Короткая с ладьёй f1: король e1 → g1, ладья уже стоит на f1
  const st = fromFen('r3k2r/8/8/8/8/8/8/R3KR2 w QFkq - 0 1');
  const res = move(st, W, 'e1', 'g1');
  assert.strictEqual(res.events[0].data.san, 'O-O');
  assert.deepStrictEqual(at(st, ['e1', 'f1', 'g1']), [null, 'R', 'K']);
  // Длинная с королём на c1: король не двигается, ладья a1 → d1
  const base = 'r3k2r/8/8/8/8/8/8/R1K4R w KQkq - 0 1';
  const st2 = fromFen(base);
  const res2 = move(st2, W, 'c1', 'c1');
  assert.strictEqual(res2.events[0].data.san, 'O-O-O');
  assert.strictEqual(res2.events[0].data.castle, 'Q');
  assert.deepStrictEqual(at(st2, ['a1', 'b1', 'c1', 'd1', 'h1']), [null, null, 'K', 'R', 'R']);
  // То же действие записью «король берёт ладью»: to = клетка ладьи
  const st3 = fromFen(base);
  const res3 = move(st3, W, 'c1', 'a1');
  assert.strictEqual(res3.events[0].data.san, 'O-O-O');
  assert.deepStrictEqual(at(st3, ['a1', 'c1', 'd1']), [null, 'K', 'R']);
  assert.deepStrictEqual(res3.events[0].data.from, sq('c1'), 'событие содержит каноническую запись хода');
  // Короткая с королём на c1: король идёт на g1 через четыре клетки, ладья h1 → f1
  const st4 = fromFen(base);
  const res4 = move(st4, W, 'c1', 'g1');
  assert.strictEqual(res4.events[0].data.san, 'O-O');
  assert.deepStrictEqual(at(st4, ['c1', 'f1', 'g1', 'h1']), [null, 'R', 'K', null]);
});

test('960: «король берёт ладью» — допустимая запись рокировки и в классической расстановке', () => {
  const st = fromFen(CASTLE);
  const res = move(st, W, 'e1', 'h1');
  assert.deepStrictEqual(types(res), ['move']);
  assert.strictEqual(res.events[0].data.san, 'O-O');
  assert.strictEqual(res.events[0].data.from, sq('e1'));
  assert.strictEqual(res.events[0].data.to, sq('g1'), 'в событии — клетка короля, а не ладьи');
  assert.deepStrictEqual(at(st, ['e1', 'f1', 'g1', 'h1']), [null, 'R', 'K', null]);
  const st2 = fromFen(CASTLE);
  assert.strictEqual(move(st2, W, 'e1', 'a1').events[0].data.san, 'O-O-O');
  // Запись через клетку чужой ладьи — не рокировка
  const st3 = fromFen(CASTLE);
  assert.strictEqual(errorMessage(move(st3, W, 'e1', 'a8')), 'Недопустимый ход');
});

test('960: путь ладьи заблокирован, король идёт через битое поле, клетка назначения занята', () => {
  // K e1 / R g1: конь на f1 стоит между королём и ладьёй — короткая запрещена, длинная разрешена
  let st = fromFen('r3k2r/8/8/8/8/8/8/R3KNR1 w GQkq - 0 1');
  assert.strictEqual(errorMessage(move(st, W, 'e1', 'g1')), 'Недопустимый ход');
  assert.strictEqual(errorMessage(move(st, W, 'e1', 'c1')), undefined);
  // Чёрная ладья f8 бьёт f1 — король проходит через битое поле
  st = fromFen('r3kr2/8/8/8/8/8/8/R3K1R1 w GQqf - 0 1');
  assert.strictEqual(errorMessage(move(st, W, 'e1', 'g1')), 'Недопустимый ход');
  assert.strictEqual(errorMessage(move(st, W, 'e1', 'c1')), undefined, 'длинная не проходит через f1');
  // K e1 / R f1, конь на g1: между королём и ладьёй пусто, но королю некуда встать
  st = fromFen('r3k2r/8/8/8/8/8/8/R3KRN1 w QFkq - 0 1');
  assert.strictEqual(errorMessage(move(st, W, 'e1', 'g1')), 'Недопустимый ход');
  // Король под шахом
  st = fromFen('r3k2r/8/8/8/8/4q3/8/R3K1R1 w GQkq - 0 1');
  assert.strictEqual(errorMessage(move(st, W, 'e1', 'g1')), 'Недопустимый ход');
  assert.strictEqual(errorMessage(move(st, W, 'e1', 'c1')), 'Недопустимый ход');
  // Прав нет в FEN — рокировки нет даже при свободных клетках
  st = fromFen('r3k2r/8/8/8/8/8/8/R3K2R w - - 0 1');
  assert.strictEqual(errorMessage(move(st, W, 'e1', 'g1')), 'Недопустимый ход');
});

test('960 в модуле: случайная расстановка, пешки на месте, FEN записан, права на рокировку', () => {
  const st = newGame({ variant: '960', whiteUserId: W });
  const v = game.getPublicView(st);
  assert.strictEqual(v.variant, '960');
  assert.strictEqual(typeof v.startFen, 'string');
  assert.strictEqual(E.toFen(E.parseFen(v.startFen)), v.startFen);
  assert.deepStrictEqual(v.board.slice(8, 16), new Array(8).fill('P'));
  assert.deepStrictEqual(v.board.slice(48, 56), new Array(8).fill('p'));
  assert.strictEqual(v.board.filter((p: string | null) => p === 'B').length, 2);
  assert.strictEqual(st.pos.castling.length, 4);
  const rank1 = v.board.slice(0, 8);
  const kingAt = rank1.indexOf('K');
  const rooks = rank1.map((p: string | null, f: number) => (p === 'R' ? f : -1)).filter((f: number) => f >= 0);
  assert.ok(rooks[0] < kingAt && kingAt < rooks[1]);
  const moves = game.getPrivateView(st, W).legalMoves;
  assert.strictEqual(moves.filter((m: any) => v.board[m.from] === 'P').length, 16, 'все 16 ходов пешками');
  // В части расстановок 960 король и ладья стоят рядом и рокировка легальна уже первым ходом (особенность ФИДЕ-960)
  assert.ok(moves.every((m: any) => ['P', 'N'].includes(v.board[m.from]) || m.castle),
    'ходят только пешки, кони и (если король рядом с ладьёй) рокировка');
});

// ===== 7. Взятие на проходе =====

console.log('\n== Взятие на проходе ==');

test('взятие на проходе: сразу следующим ходом', () => {
  const st = newGame({ whiteUserId: W });
  play(st, 'e2e4 a7a6 e4e5 d7d5');
  assert.strictEqual(st.pos.ep, sq('d6'));
  const res = move(st, W, 'e5', 'd6');
  assert.deepStrictEqual(types(res), ['move']);
  assert.strictEqual(res.events[0].data.ep, true);
  assert.strictEqual(res.events[0].data.captured, 'p');
  assert.strictEqual(res.events[0].data.san, 'exd6');
  assert.deepStrictEqual(at(st, ['d5', 'd6', 'e5']), [null, 'P', null], 'взятая пешка снята со своей клетки');
  assert.deepStrictEqual(game.getPublicView(st).captured, { w: ['p'], b: [] });
  assert.ok(game.getPrivateView(st, B).legalMoves.some((m: any) => m.to === sq('d6') && m.capture), 'чёрные могут побить пешку на d6');
});

test('взятие на проходе: только сразу — после следующего хода право пропадает', () => {
  const st = newGame({ whiteUserId: W });
  play(st, 'e2e4 a7a6 e4e5 d7d5 h2h3 b7b6');
  assert.strictEqual(st.pos.ep, null);
  const before = boardString(st);
  assert.strictEqual(errorMessage(move(st, W, 'e5', 'd6')), 'Недопустимый ход');
  assert.strictEqual(boardString(st), before);
});

test('взятие на проходе нельзя, если оно вскрывает короля (связка)', () => {
  // Чёрный король a4 и белая ладья h4 на одной горизонтали: exd3 уводит обе пешки с 4-й горизонтали
  const st = fromFen('8/8/8/8/k2Pp2R/8/8/4K3 b - d3 0 1');
  assert.strictEqual(E.legalMoves(st.pos).some((m) => m.ep), false);
  const before = boardString(st);
  assert.strictEqual(errorMessage(move(st, B, 'e4', 'd3')), 'Недопустимый ход');
  assert.strictEqual(boardString(st), before);
  // Без ладьи на горизонтали то же взятие легально
  const ok = fromFen('8/8/8/8/k2Pp3/8/8/4K3 b - d3 0 1');
  assert.strictEqual(E.legalMoves(ok.pos).some((m) => m.ep), true);
  assert.strictEqual(errorMessage(move(ok, B, 'e4', 'd3')), undefined);
  assert.deepStrictEqual(at(ok, ['d4', 'd3', 'e4']), [null, 'p', null]);
});

// ===== 8. Превращение =====

console.log('\n== Превращение ==');
const PROMO = '8/P6k/8/8/8/8/8/K7 w - - 0 1';

test('превращение: без указания фигуры ход отклонён, позиция не меняется', () => {
  const st = fromFen(PROMO);
  const before = boardString(st);
  const res = move(st, W, 'a7', 'a8');
  assert.deepStrictEqual(types(res), ['error']);
  assert.strictEqual(errorMessage(res), 'Выберите фигуру, в которую превращается пешка');
  assert.strictEqual(boardString(st), before);
  assert.strictEqual(st.history.length, 0);
  assert.strictEqual(st.status, 'playing');
  assert.strictEqual(game.getPrivateView(st, W).isMyTurn, true, 'ход остаётся за белыми');
  assert.deepStrictEqual(game.getPrivateView(st, W).legalMoves.filter((m: any) => m.from === sq('a7')), [
    { from: sq('a7'), to: sq('a8'), promotions: ['q', 'r', 'b', 'n'], capture: false },
  ]);
});

test('превращение: все четыре фигуры', () => {
  // У чёрных есть ладья — после любого превращения партия продолжается
  for (const [promo, piece, value] of [['q', 'Q', 9], ['r', 'R', 5], ['b', 'B', 3], ['n', 'N', 3]] as const) {
    const st = fromFen('1r6/P5k1/8/8/8/8/8/K7 w - - 0 1');
    const res = move(st, W, 'a7', 'a8', promo);
    assert.deepStrictEqual(types(res), ['move'], promo);
    assert.strictEqual(st.pos.board[sq('a8')], piece);
    assert.strictEqual(st.pos.board[sq('a7')], null);
    assert.strictEqual(st.history[0].san, 'a8=' + piece);
    assert.strictEqual(res.events[0].data.promotion, promo);
    assert.strictEqual(res.events[0].data.piece, 'p');
    assert.strictEqual(game.getPublicView(st).material.w, value, 'материал учитывает новую фигуру');
    assert.strictEqual(st.status, 'playing');
  }
  const st = fromFen(PROMO);
  assert.strictEqual(errorMessage(move(st, W, 'a7', 'a8', 'x')), 'Неверная фигура для превращения');
  assert.strictEqual(st.pos.board[sq('a8')], null);
});

test('превращение в слона или коня против одинокого короля — мёртвая позиция, авто-ничья', () => {
  for (const [promo, piece] of [['b', 'B'], ['n', 'N']] as const) {
    const st = fromFen(PROMO);
    const res = move(st, W, 'a7', 'a8', promo);
    assert.deepStrictEqual(types(res), ['move', 'draw', 'finished'], promo);
    assert.strictEqual(st.pos.board[sq('a8')], piece);
    assert.deepStrictEqual(st.result, { winner: 'draw', reason: 'insufficient', reasonText: 'Недостаточно материала для мата' });
    assert.strictEqual(game.getResults(st)[0].draw, true);
  }
});

test('превращение со взятием', () => {
  const st = fromFen('1r6/P6k/8/8/8/8/8/K7 w - - 0 1');
  const res = move(st, W, 'a7', 'b8', 'q');
  assert.strictEqual(res.events[0].data.san, 'axb8=Q');
  assert.strictEqual(st.pos.board[sq('b8')], 'Q');
  assert.deepStrictEqual(game.getPublicView(st).captured, { w: ['r'], b: [] });
});

// ===== 9. Ничьи по правилам =====

console.log('\n== Ничьи ==');

test('троекратное повторение: заявление отклонено до третьего повторения и принято после', () => {
  const st = newGame({ whiteUserId: W });
  play(st, 'g1f3 g8f6 f3g1 f6g8');
  assert.strictEqual(game.getPrivateView(st, W).repetitionCount, 2);
  // Второе вхождение — заявлять рано, партия продолжается
  assert.strictEqual(errorMessage(act(st, W, 'claim_draw', { type: 'threefold' })), 'Позиция ещё не повторилась трижды');
  assert.strictEqual(st.status, 'playing');
  play(st, 'g1f3 g8f6 f3g1 f6g8');
  assert.strictEqual(game.getPrivateView(st, W).repetitionCount, 3);
  const res = act(st, W, 'claim_draw', { type: 'threefold' });
  assert.deepStrictEqual(types(res), ['draw', 'finished']);
  assert.deepStrictEqual(res.events[0].data, { reason: 'threefold', reasonText: 'Троекратное повторение позиции' });
  assert.deepStrictEqual(st.result, { winner: 'draw', reason: 'threefold', reasonText: 'Троекратное повторение позиции' });
  assert.ok(game.getResults(st).every((r: any) => r.place === 1 && r.draw === true && r.score === 0.5));
  assert.strictEqual(errorMessage(act(st, W, 'claim_draw', { type: 'no_such' })), undefined, 'партия окончена — действия игнорируются');
});

test('пятикратное повторение: авто-ничья без заявления', () => {
  const st = newGame({ whiteUserId: W });
  play(st, 'g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1');
  assert.strictEqual(st.status, 'playing', 'четвёртое вхождение — партия ещё идёт');
  const res = move(st, B, 'f6', 'g8');
  assert.deepStrictEqual(types(res), ['move', 'draw', 'finished']);
  assert.deepStrictEqual(res.events[1].data, { reason: 'fivefold', reasonText: 'Пятикратное повторение позиции' });
  assert.deepStrictEqual(st.result, { winner: 'draw', reason: 'fivefold', reasonText: 'Пятикратное повторение позиции' });
  assert.strictEqual(game.getPrivateView(st, W).repetitionCount, 5);
});

test('правило 50 ходов: заявление отклонено при 99 и принято при 100 полуходах; ход пешки сбрасывает счётчик', () => {
  const st = fromFen('k7/8/8/8/8/8/6P1/K6R w - - 99 60', { baseMinutes: 5 });
  assert.strictEqual(game.getPrivateView(st, W).canClaimFifty, false);
  assert.strictEqual(errorMessage(act(st, W, 'claim_draw', { type: 'fifty' })), 'Ещё не сделано 50 ходов подряд без взятия и хода пешки');
  move(st, W, 'h1', 'h2'); // 100-й полуход подряд без взятия и хода пешки
  assert.strictEqual(st.pos.halfmove, 100);
  assert.strictEqual(game.getPrivateView(st, B).canClaimFifty, true);
  assert.strictEqual(game.getPrivateView(st, W).canClaimFifty, false, 'заявляет тот, чей ход');
  assert.strictEqual(errorMessage(act(st, W, 'claim_draw', { type: 'fifty' })), 'Заявить о ничьей может только тот, чей ход');
  const res = act(st, B, 'claim_draw', { type: 'fifty' });
  assert.deepStrictEqual(types(res), ['draw', 'finished']);
  assert.deepStrictEqual(res.events[0].data, { reason: 'fifty', reasonText: 'Правило 50 ходов' });
  assert.strictEqual(st.result?.reason, 'fifty');
  // Ход пешки или взятие обнуляет счётчик
  const st2 = fromFen('k7/8/8/8/8/8/6P1/K6R w - - 99 60');
  move(st2, W, 'g2', 'g3');
  assert.strictEqual(st2.pos.halfmove, 0);
  assert.strictEqual(game.getPrivateView(st2, B).canClaimFifty, false);
});

test('правило 75 ходов: авто-ничья на 150-м полуходе', () => {
  const st = fromFen('k7/8/8/8/8/8/8/K6R w - - 149 80');
  assert.strictEqual(st.status, 'playing', '149 полуходов — партия ещё идёт');
  const res = move(st, W, 'h1', 'h2');
  assert.deepStrictEqual(types(res), ['move', 'draw', 'finished']);
  assert.strictEqual(st.pos.halfmove, 150);
  assert.deepStrictEqual(st.result, { winner: 'draw', reason: 'seventyfive', reasonText: 'Правило 75 ходов' });
  assert.deepStrictEqual(res.events[1].data, { reason: 'seventyfive', reasonText: 'Правило 75 ходов' });
});

test('мёртвая позиция: авто-ничья после взятия последней фигуры соперника', () => {
  // Белые под шахом и берут слона b2: остаётся K+B против K
  const st = fromFen('k7/8/8/8/8/8/1b6/K1B5 w - - 0 1');
  assert.strictEqual(st.status, 'playing', 'пока у чёрных есть слон на другом цвете — материала достаточно');
  assert.deepStrictEqual(at(st, ['a1', 'b2', 'c1']), ['K', 'b', 'B']);
  const res = move(st, W, 'a1', 'b2');
  assert.deepStrictEqual(types(res), ['move', 'draw', 'finished']);
  assert.deepStrictEqual(res.events[1].data, { reason: 'insufficient', reasonText: 'Недостаточно материала для мата' });
  assert.deepStrictEqual(st.result, { winner: 'draw', reason: 'insufficient', reasonText: 'Недостаточно материала для мата' });
  assert.deepStrictEqual(game.getResults(st), [
    { userId: W, place: 1, draw: true, score: 0.5, stats: { color: 'w', result: 'draw', reason: 'insufficient', moves: 1 } },
    { userId: B, place: 1, draw: true, score: 0.5, stats: { color: 'b', result: 'draw', reason: 'insufficient', moves: 1 } },
  ]);
});

test('ничья по соглашению: предложение, ответ, события и приватные флаги', () => {
  const st = newGame({ whiteUserId: W });
  const offered = act(st, W, 'offer_draw', {});
  assert.deepStrictEqual(types(offered), ['draw_offered']);
  assert.deepStrictEqual(offered.events[0].data, { byColor: 'w', byUserId: W });
  assert.deepStrictEqual(game.getPublicView(st).drawOffer, { byColor: 'w' });
  assert.strictEqual(game.getPrivateView(st, B).drawOfferFromOpponent, true);
  assert.strictEqual(game.getPrivateView(st, B).canOfferDraw, false, 'пока предложение ждёт ответа, второе не принимается');
  assert.strictEqual(game.getPrivateView(st, W).drawOfferFromOpponent, false);
  assert.strictEqual(game.getPrivateView(st, W).canOfferDraw, false);
  // Принять или отклонить может только тот, кому предложили
  assert.strictEqual(errorMessage(act(st, W, 'accept_draw', {})), 'Соперник не предлагал ничью');
  assert.strictEqual(st.status, 'playing');
  const res = act(st, B, 'accept_draw', {});
  assert.deepStrictEqual(types(res), ['draw', 'finished']);
  assert.deepStrictEqual(res.events[0].data, { reason: 'agreement', reasonText: 'Ничья по соглашению сторон' });
  assert.deepStrictEqual(st.result, { winner: 'draw', reason: 'agreement', reasonText: 'Ничья по соглашению сторон' });
  assert.strictEqual(game.getPublicView(st).drawOffer, null);
});

test('повторные предложения не принимаются; явный отказ', () => {
  const st = newGame({ whiteUserId: W });
  act(st, W, 'offer_draw', {});
  assert.strictEqual(errorMessage(act(st, W, 'offer_draw', {})), 'Вы уже предложили ничью');
  assert.strictEqual(errorMessage(act(st, B, 'offer_draw', {})), 'Соперник уже предлагает ничью — примите или отклоните');
  assert.deepStrictEqual(game.getPublicView(st).drawOffer, { byColor: 'w' }, 'предложение не изменилось');
  const res = act(st, B, 'decline_draw', {});
  assert.deepStrictEqual(types(res), ['draw_declined']);
  assert.deepStrictEqual(res.events[0].data, { byColor: 'b' });
  assert.strictEqual(st.drawOffer, null);
  assert.strictEqual(st.status, 'playing');
  assert.strictEqual(game.getPrivateView(st, B).drawOfferFromOpponent, false);
  assert.strictEqual(errorMessage(act(st, B, 'decline_draw', {})), 'Соперник не предлагал ничью');
  // Теперь чёрные могут предложить сами
  assert.deepStrictEqual(types(act(st, B, 'offer_draw', {})), ['draw_offered']);
  assert.strictEqual(game.getPrivateView(st, W).drawOfferFromOpponent, true);
});

test('ход соперника — неявный отказ от предложения ничьей; ход предложившего его не отменяет', () => {
  const st = newGame({ whiteUserId: W });
  play(st, 'e2e4');
  assert.deepStrictEqual(types(act(st, W, 'offer_draw', {})), ['draw_offered']);
  const res = move(st, B, 'e7', 'e5');
  assert.deepStrictEqual(types(res), ['move', 'draw_declined']);
  assert.deepStrictEqual(res.events[1].data, { byColor: 'b' });
  assert.strictEqual(st.drawOffer, null);
  assert.strictEqual(game.getPrivateView(st, W).canOfferDraw, true);
  assert.strictEqual(game.getPrivateView(st, B).drawOfferFromOpponent, false);
  const st2 = newGame({ whiteUserId: W });
  act(st2, W, 'offer_draw', {});
  move(st2, W, 'e2', 'e4');
  assert.deepStrictEqual(st2.drawOffer, { byColor: 'w' });
  assert.strictEqual(game.getPrivateView(st2, B).drawOfferFromOpponent, true, 'ждёт хода чёрных');
});

test('сдача: победа соперника, события и результаты', () => {
  const st = newGame({ whiteUserId: W });
  play(st, 'e2e4 e7e5');
  const res = act(st, B, 'resign', {});
  assert.deepStrictEqual(types(res), ['resign', 'finished']);
  assert.deepStrictEqual(res.events[0].data, { byColor: 'b', byUserId: B });
  assert.deepStrictEqual(st.result, { winner: 'w', reason: 'resign', reasonText: 'Сдача партии' });
  assert.deepStrictEqual(game.getResults(st), [
    { userId: W, place: 1, score: 1, stats: { color: 'w', result: 'win', reason: 'resign', moves: 1 } },
    { userId: B, place: 2, score: 0, stats: { color: 'b', result: 'loss', reason: 'resign', moves: 1 } },
  ]);
  assert.strictEqual(game.getPrivateView(st, W).isMyTurn, false);
  const st2 = newGame({ whiteUserId: W });
  act(st2, W, 'resign', {});
  assert.deepStrictEqual(st2.result, { winner: 'b', reason: 'resign', reasonText: 'Сдача партии' });
  assert.strictEqual(errorMessage(act(st2, 999, 'resign')), undefined, 'наблюдатель не может сдать');
});

// ===== 10. Часы =====

console.log('\n== Часы ==');

test('флаг: onTick завершает партию поражением просрочившего; до флага — без изменений', () => {
  const st = newGame({ whiteUserId: W, baseMinutes: 1, incrementSeconds: 0 });
  assert.deepStrictEqual(st.clocks, { w: 60000, b: 60000 });
  const early = game.onTick(st, st.turnStartedAt + 59999);
  assert.strictEqual(early.state, st, 'тот же объект состояния');
  assert.deepStrictEqual(early.events, [], 'ничего не рассылается');
  assert.strictEqual(st.status, 'playing');
  const res = game.onTick(st, st.turnStartedAt + 60000);
  assert.strictEqual(res.state, st);
  assert.deepStrictEqual(types(res), ['timeout', 'finished']);
  assert.deepStrictEqual(res.events[0].data, { color: 'w', byUserId: W, draw: false });
  assert.deepStrictEqual(st.result, { winner: 'b', reason: 'timeout', reasonText: 'Истекло время' });
  assert.strictEqual(game.isFinished(st), true);
  assert.deepStrictEqual(game.getPublicView(st).clocks, { w: 0, b: 60000 });
  assert.strictEqual(game.getPublicView(st).turnStartedAt, null);
  assert.deepStrictEqual(game.onTick(st, Date.now() + 999999).events, [], 'по законченной партии тики молчат');
  // Чёрные просрочили в свой ход
  const st2 = newGame({ whiteUserId: W, baseMinutes: 1, incrementSeconds: 0 });
  move(st2, W, 'e2', 'e4');
  assert.strictEqual(game.onTick(st2, st2.turnStartedAt + 59999).events.length, 0);
  game.onTick(st2, st2.turnStartedAt + 60000);
  assert.deepStrictEqual(st2.result, { winner: 'w', reason: 'timeout', reasonText: 'Истекло время' });
});

test('флаг при одиноком короле у соперника — ничья (ФИДЕ 6.9); с лишней пешкой у соперника — поражение', () => {
  const st = fromFen('k7/8/8/8/8/8/8/K5QR w - - 0 1', { baseMinutes: 1 });
  const res = game.onTick(st, st.turnStartedAt + 60000);
  assert.deepStrictEqual(types(res), ['timeout', 'draw', 'finished']);
  assert.deepStrictEqual(res.events[0].data, { color: 'w', byUserId: W, draw: true });
  assert.deepStrictEqual(res.events[1].data, { reason: 'timeout', reasonText: 'Истекло время' });
  assert.deepStrictEqual(st.result, { winner: 'draw', reason: 'timeout', reasonText: 'Истекло время' });
  assert.strictEqual(game.getResults(st)[0].draw, true);
  assert.strictEqual(game.getResults(st)[0].score, 0.5);
  // У чёрных есть пешка — мат возможен, просрочившие белые проигрывают
  const st2 = fromFen('k7/7p/8/8/8/8/8/K6R w - - 0 1', { baseMinutes: 1 });
  game.onTick(st2, st2.turnStartedAt + 60000);
  assert.deepStrictEqual(st2.result, { winner: 'b', reason: 'timeout', reasonText: 'Истекло время' });
});

test('ход после падения флага игнорируется; флаг важнее любых действий', () => {
  const st = newGame({ whiteUserId: W, baseMinutes: 1, incrementSeconds: 5 });
  elapse(st, 60001);
  const before = boardString(st);
  const res = move(st, W, 'e2', 'e4');
  assert.deepStrictEqual(types(res), ['timeout', 'finished']);
  assert.strictEqual(boardString(st), before, 'позиция не изменилась');
  assert.strictEqual(st.history.length, 0);
  assert.deepStrictEqual(st.result, { winner: 'b', reason: 'timeout', reasonText: 'Истекло время' });
  // Флаг упал у чёрных, но белые успели нажать «сдаюсь»: партия уже закончилась по времени
  const st2 = newGame({ whiteUserId: W, baseMinutes: 1 });
  move(st2, W, 'e2', 'e4');
  elapse(st2, 60001);
  assert.deepStrictEqual(types(act(st2, W, 'resign')), ['timeout', 'finished']);
  assert.deepStrictEqual(st2.result, { winner: 'w', reason: 'timeout', reasonText: 'Истекло время' });
  const st3 = newGame({ whiteUserId: W, baseMinutes: 1 });
  elapse(st3, 60001);
  assert.deepStrictEqual(types(act(st3, W, 'offer_draw')), ['timeout', 'finished']);
  assert.strictEqual(st3.drawOffer, null);
});

test('добавка Фишера: начисляется после каждого завершённого хода; часы ходящего идут с момента хода', () => {
  const st = newGame({ whiteUserId: W, baseMinutes: 1, incrementSeconds: 10 });
  elapse(st, 2000);
  move(st, W, 'e2', 'e4');
  // Допуск ±10 мс: время хода идёт по реальным часам процесса
  const near = (a: number, b: number, what = String(a)) => assert.ok(Math.abs(a - b) <= 10, `${what} ≈ ${b}`);
  assert.strictEqual(st.clocks.b, 60000);
  near(st.clocks.w, 60000 - 2000 + 10000, 'clocks.w');
  assert.deepStrictEqual({ san: st.history[0].san, from: st.history[0].from, to: st.history[0].to, color: st.history[0].color },
    { san: 'e4', from: sq('e2'), to: sq('e4'), color: 'w' });
  near(st.history[0].clockAfter, 68000, 'history[0].clockAfter');
  near(st.history[0].timeSpent, 2000, 'history[0].timeSpent');
  assert.ok(Math.abs(st.turnStartedAt - Date.now()) < 1000, 'часы чёрных пошли с момента хода');
  elapse(st, 3000);
  move(st, B, 'e7', 'e5');
  assert.strictEqual(st.clocks.w, st.history[0].clockAfter, 'часы белых не тикают в ход чёрных');
  near(st.clocks.b, 60000 - 3000 + 10000, 'clocks.b');
  near(st.history[1].timeSpent, 3000, 'history[1].timeSpent');
  near(st.history[1].clockAfter, 67000, 'history[1].clockAfter');
  assert.strictEqual(game.getPrivateView(st, W).myClock, st.clocks.w);
  near(game.getPrivateView(st, W).oppClock, 67000, 'oppClock');
  near(game.getPrivateView(st, B).myClock, 67000, 'myClock');
});

test('без часов (baseMinutes = 0): clocks и timeControl равны null, ходы без времени', () => {
  const st = newGame({ whiteUserId: W, baseMinutes: 0, incrementSeconds: 30 });
  assert.strictEqual(st.clocks, null);
  assert.strictEqual(st.turnStartedAt, null);
  let v = game.getPublicView(st);
  assert.strictEqual(v.clocks, null);
  assert.strictEqual(v.timeControl, null);
  assert.strictEqual(v.turnStartedAt, null);
  const pv = game.getPrivateView(st, W);
  assert.strictEqual(pv.myClock, null);
  assert.strictEqual(pv.oppClock, null);
  const res = move(st, W, 'e2', 'e4');
  assert.strictEqual(res.events[0].data.clockAfter, null);
  assert.deepStrictEqual(game.getPublicView(st).history[0], { san: 'e4', from: sq('e2'), to: sq('e4'), color: 'w', clockAfter: 0, timeSpent: 0 });
  assert.strictEqual(st.turnStartedAt, null);
  // Тик по бесконечной партии ничего не делает и через год
  assert.deepStrictEqual(game.onTick(st, Date.now() + 365 * 86400000).events, []);
  assert.strictEqual(st.status, 'playing');
});

// ===== 11. Армагеддон =====

console.log('\n== Армагеддон ==');
const ARMAGEDDON_RESULT = { winner: 'b', reason: 'armageddon', reasonText: 'Армагеддон: ничья — победа чёрных' };

test('Армагеддон: часы без добавки, пат означает победу чёрных', () => {
  const st = fromFen('7k/8/6K1/8/5Q2/8/8/8 w - - 0 1', { tiebreak: true, armageddon: { whiteMinutes: 3, blackMinutes: 2 } });
  const v = game.getPublicView(st);
  assert.strictEqual(v.tiebreak, true);
  assert.deepStrictEqual(v.armageddon, { whiteMinutes: 3, blackMinutes: 2 });
  assert.deepStrictEqual(v.clocks, { w: 180000, b: 120000 });
  assert.deepStrictEqual(v.timeControl, { baseMinutes: 3, incrementSeconds: 0 });
  assert.strictEqual(st.incrementSeconds, 0);
  const res = move(st, W, 'f4', 'f7');
  assert.deepStrictEqual(types(res), ['move', 'finished'], 'события draw нет — партия не ничья');
  assert.deepStrictEqual(st.result, ARMAGEDDON_RESULT);
  assert.deepStrictEqual(res.events[1].data, { result: ARMAGEDDON_RESULT });
  assert.deepStrictEqual(game.getResults(st), [
    { userId: W, place: 2, score: 0, stats: { color: 'w', result: 'loss', reason: 'armageddon', moves: 1 } },
    { userId: B, place: 1, score: 1, stats: { color: 'b', result: 'win', reason: 'armageddon', moves: 1 } },
  ]);
  assert.strictEqual(game.getResults(st)[1].draw, undefined);
});

test('Армагеддон: мат приносит обычную победу; любая ничья (соглашение, время) — победа чёрных', () => {
  // Мат белыми — победа белых
  const st = newGame({ whiteUserId: W, tiebreak: true });
  play(st, 'e2e4 e7e5 f1c4 b8c6 d1h5 g8f6');
  move(st, W, 'h5', 'f7');
  assert.deepStrictEqual(st.result, { winner: 'w', reason: 'checkmate', reasonText: 'Мат' });
  // Ничья по соглашению
  const st2 = newGame({ whiteUserId: W, tiebreak: true });
  act(st2, W, 'offer_draw', {});
  assert.deepStrictEqual(types(act(st2, B, 'accept_draw', {})), ['finished']);
  assert.deepStrictEqual(st2.result, ARMAGEDDON_RESULT);
  // Флаг белых при одиноком чёрном короле: по ФИДЕ — ничья, в Армагеддоне — победа чёрных
  // (поэтому timeout.draw = false: событие описывает итог партии, а не гипотезу ФИДЕ)
  const st3 = fromFen('k7/8/8/8/8/8/8/K5QR w - - 0 1', { tiebreak: true });
  const res = game.onTick(st3, st3.turnStartedAt + 180000);
  assert.deepStrictEqual(types(res), ['timeout', 'finished']);
  assert.deepStrictEqual(res.events[0].data, { color: 'w', byUserId: W, draw: false });
  assert.deepStrictEqual(st3.result, ARMAGEDDON_RESULT);
  // Флаг чёрных при достаточном материале у белых — обычное поражение по времени
  const st4 = fromFen('k7/8/8/8/8/8/8/K6R b - - 0 1', { tiebreak: true });
  assert.deepStrictEqual(st4.clocks, { w: 180000, b: 120000 });
  game.onTick(st4, st4.turnStartedAt + 120000);
  assert.deepStrictEqual(st4.result, { winner: 'w', reason: 'timeout', reasonText: 'Истекло время' });
  // Поражение по времени у чёрных в Армагеддоне остаётся поражением
  const st5 = newGame({ whiteUserId: W, tiebreak: true });
  move(st5, W, 'e2', 'e4');
  game.onTick(st5, st5.turnStartedAt + 120000);
  assert.deepStrictEqual(st5.result, { winner: 'w', reason: 'timeout', reasonText: 'Истекло время' });
});

// ===== Итог =====

await Promise.all(queue);
console.log(`\nИтог: прошло ${passed}, не прошло ${failed}` + (failed ? '' : ' — всё в порядке'));
for (const f of failures) console.log('  ✗ ' + f);
process.exit(failed > 0 ? 1 : 0);
