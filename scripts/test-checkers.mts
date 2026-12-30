/**
 * Сценарные тесты модуля «Шашки» (русские шашки): движок (обязательное взятие, правило
 * большинства, дамка, превращение в середине взятия, блокировка), часы и добавка Фишера,
 * ничьи (повторение, 15 ходов дамками, соглашение), Армагеддон, вьюхи, события и результаты.
 * Запуск: pnpm test:checkers
 */
import assert from 'node:assert';
import * as checkersMod from '../games/checkers/index.ts';
import * as E from '../games/checkers/engine.ts';

const game: any = (checkersMod as any).default?.default ?? (checkersMod as any).default ?? checkersMod;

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
function section(name: string) { console.log('\n== ' + name + ' =='); }

// ===== Помощники =====

const W = 1, B = 2;
const P = (userId: number) => ({ userId, nickname: 'Игрок' + userId });
const sq = (name: string): number => (Number(name[1]) - 1) * 8 + (name.charCodeAt(0) - 97);
const name = (s: number) => E.sqName(s);
const ROWS = (s: string) => s.trim().split(/\s+/);

/** Позиция из списка «клетка: шашка» — так тесты читаются без пересчёта рядов */
function posFrom(pieces: Record<string, string>, turn: 'w' | 'b' = 'w'): E.Position {
  const board: E.Board = Array(64).fill(null);
  for (const [sqName, piece] of Object.entries(pieces)) {
    assert.ok(E.isDarkSquare(sq(sqName)), 'шашка на светлом поле ' + sqName);
    board[sq(sqName)] = piece as E.Piece;
  }
  return { board, turn };
}
const pos = posFrom;
const posRows = (rows: string, turn: 'w' | 'b' = 'w') => E.parsePosition(ROWS(rows), turn);
/** Строка позиции для createState из списка «клетка: шашка» */
const rowsFrom = (pieces: Record<string, string>) => E.toRows(posFrom(pieces)).join(' ');
/** Ходы в записи «c3-d4», «c3:e5:g7» (взятия) — для сравнения множеств */
const notations = (p: E.Position) => E.legalMoves(p).map(E.moveNotation).sort();
/** По умолчанию игрок W играет белыми — тесты рассчитаны на это */
function newGame(options: Record<string, any> = {}, players = [P(W), P(B)]): any {
  return game.createState(players, { whiteUserId: W, ...options });
}
function act(state: any, userId: number, action: string, data?: any) {
  return game.onAction(state, userId, action, data);
}
/** Ход из строки записи: тихий «c3-d4» или взятие «c3:e5:g7» */
function play(state: any, userId: number, notation: string) {
  const capture = notation.includes(':');
  const parts = notation.split(capture ? ':' : '-').map(sq);
  const from = parts[0], to = parts[parts.length - 1];
  const path = capture ? parts.slice(1) : undefined;
  const res = act(state, userId, 'move', { from, to, ...(path ? { path } : {}) });
  return res;
}
const ok = (res: any) => res.events.filter((e: any) => e.type === 'error').length === 0;
const errMsg = (res: any) => res.events.find((e: any) => e.type === 'error')?.data?.message as string | undefined;

// ===== Движок =====

section('Движок: начальная позиция и тихие ходы');

await test('начальная позиция: по 12 шашек на тёмных полях, ходят белые, 7 ходов', () => {
  const p = E.initialPosition();
  assert.deepEqual(E.pieceCounts(p.board), { w: 12, b: 12 });
  for (let s = 0; s < 64; s++) if (p.board[s]) assert.ok(E.isDarkSquare(s), 'шашка на светлом поле ' + name(s));
  assert.equal(p.turn, 'w');
  assert.deepEqual(notations(p), ['a3-b4', 'c3-b4', 'c3-d4', 'e3-d4', 'e3-f4', 'g3-f4', 'g3-h4']);
});

await test('чёрные ходят вниз, белые вверх; простая не ходит назад', () => {
  assert.deepEqual(notations(pos({ d2: 'b', b2: 'w' })), ['b2-a3', 'b2-c3']);
  assert.deepEqual(notations(pos({ d2: 'b', b2: 'w' }, 'b')), ['d2-c1', 'd2-e1']);
});

await test('дамка ходит на любое расстояние по диагонали через пустые поля', () => {
  assert.deepEqual(notations(pos({ a1: 'W', g3: 'b' })), ['a1-b2', 'a1-c3', 'a1-d4', 'a1-e5', 'a1-f6', 'a1-g7', 'a1-h8']);
});

await test('parsePosition / toRows — обратимы', () => {
  const p = posRows('.w.b.... ........ ..w..... ...b.... ........ ........ ........ W.......');
  assert.equal(p.board[sq('b8')], 'w');
  assert.equal(p.board[sq('d8')], 'b');
  assert.equal(p.board[sq('c6')], 'w');
  assert.equal(p.board[sq('d5')], 'b');
  assert.equal(p.board[sq('a1')], 'W');
  assert.deepEqual(E.toRows(p), ['.w.b....', '........', '..w.....', '...b....', '........', '........', '........', 'W.......']);
});

section('Движок: взятия');

await test('взятие обязательно: тихие ходы не предлагаются, если есть взятие', () => {
  assert.deepEqual(notations(pos({ d4: 'w', c5: 'b' })), ['d4:b6']);
});

await test('простая бьёт вперёд и назад', () => {
  assert.deepEqual(notations(pos({ d6: 'w', c5: 'b' })), ['d6:b4']);
  assert.deepEqual(notations(pos({ d4: 'w', c5: 'b' })), ['d4:b6']);
});

await test('правило большинства: остаётся только взятие наибольшей длины', () => {
  const p = pos({ d4: 'w', e5: 'b', g7: 'b' });
  assert.deepEqual(notations(p), ['d4:f6:h8']);
  const m = E.legalMoves(p)[0];
  assert.equal(m.captured.length, 2);
  assert.deepEqual(m.path.map(name), ['f6', 'h8']);
  assert.equal(m.promotes, true);
});

await test('при равном числе побитых доступны все варианты', () => {
  assert.deepEqual(notations(pos({ d4: 'w', c5: 'b', e5: 'b' })), ['d4:b6', 'd4:f6']);
});

await test('дамка бьёт на расстоянии и садится на любое пустое поле за жертвой', () => {
  assert.deepEqual(notations(pos({ a1: 'W', d4: 'b' })), ['a1:e5', 'a1:f6', 'a1:g7', 'a1:h8']);
});

await test('дамка: несколько маршрутов взятия с общими началом и концом различаются путём', () => {
  const p = pos({ a1: 'W', c3: 'b', g7: 'b' });
  const moves = E.legalMoves(p);
  assert.equal(moves.length, 3);
  assert.ok(moves.every(m => m.from === sq('a1') && m.to === sq('h8') && m.captured.length === 2));
  assert.deepEqual(moves.map(m => m.path.map(name).join(':')).sort(), ['d4:h8', 'e5:h8', 'f6:h8']);
});

await test('одну и ту же шашку нельзя бить дважды за ход', () => {
  // дамка a1 прыгает через c3 на d4 — и не может прыгнуть обратно через ту же c3 на a1
  const p = pos({ a1: 'W', c3: 'b' });
  const moves = E.legalMoves(p);
  assert.equal(moves.length, 5);
  for (const m of moves) {
    assert.equal(new Set(m.captured).size, m.captured.length);
    assert.equal(m.captured.length, 1);
  }
  assert.deepEqual(moves.map(m => m.path.map(name).join(':')).sort(), ['d4', 'e5', 'f6', 'g7', 'h8']);
});

await test('простая, попавшая на последний ряд в середине взятия, продолжает бой простой', () => {
  // белая d6 бьёт e7 → f8 (последний ряд), оттуда бьёт g7 → h6: две шашки, дамки нет
  const p = pos({ d6: 'w', e7: 'b', g7: 'b' });
  assert.deepEqual(notations(p), ['d6:f8:h6']);
  const m = E.legalMoves(p)[0];
  assert.equal(m.promotes, false);
  const after = E.makeMove(p, m);
  assert.equal(after.board[sq('h6')], 'w');
  assert.equal(after.board[sq('e7')], null);
  assert.equal(after.board[sq('g7')], null);
});

await test('превращение: тихий ход на последний ряд делает дамку', () => {
  const p = pos({ c7: 'w' });
  const moves = E.legalMoves(p);
  assert.deepEqual(moves.map(E.moveNotation).sort(), ['c7-b8', 'c7-d8']);
  assert.ok(moves.every(m => m.promotes));
  const after = E.makeMove(p, moves[0]);
  assert.equal(after.board[moves[0].to], 'W');
  assert.equal(after.turn, 'b');
});

await test('блокировка: у чёрных нет ни одного хода', () => {
  const p = pos({ a7: 'b', c7: 'b', b6: 'w', d6: 'w', a5: 'w', c5: 'w', e5: 'w', b8: 'w', d8: 'w', g3: 'w' }, 'b');
  assert.equal(E.legalMoves(p).length, 0);
});

section('Модуль: ходы, ошибки, события');

await test('модуль: createState расставляет шашки, часы 10+5, ход белых', () => {
  const s = newGame();
  assert.equal(s.status, 'playing');
  assert.equal(s.pos.turn, 'w');
  assert.deepEqual(s.clocks, { w: 600000, b: 600000 });
  const view = game.getPublicView(s);
  assert.equal(view.game, 'checkers');
  assert.equal(view.board.filter(Boolean).length, 24);
  assert.equal(view.mustCapture, false);
  const priv = game.getPrivateView(s, W);
  assert.equal(priv.color, 'w');
  assert.equal(priv.isMyTurn, true);
  assert.equal(priv.legalMoves.length, 7);
});

await test('модуль: ход применяет взятие, пишет историю и счётчик побитых', () => {
  const s = newGame({ position: rowsFrom({ d4: 'w', c5: 'b' }), baseMinutes: 0 });
  const white = s.players.find((p: any) => p.color === 'w').userId;
  const res = play(s, white, 'd4:b6');
  assert.ok(ok(res), errMsg(res));
  assert.equal(s.pos.board[sq('b6')], 'w');
  assert.equal(s.pos.board[sq('d4')], null);
  assert.equal(s.pos.board[sq('c5')], null);
  assert.equal(s.history[0].san, 'd4:b6');
  assert.equal(s.history[0].captured, 1);
  assert.deepEqual(s.captured, { w: 1, b: 0 });
  const ev = res.events.find((e: any) => e.type === 'move');
  assert.equal(ev.data.captured, 1);
  assert.deepEqual(ev.data.path.map(name), ['b6']);
  assert.equal(s.lastMove.path.map(name).join(':'), 'b6');
});

await test('модуль: тихий ход при обязательном взятии отклонён с пояснением', () => {
  const s = newGame({ position: rowsFrom({ d4: 'w', c5: 'b' }), baseMinutes: 0 });
  const white = s.players.find((p: any) => p.color === 'w').userId;
  const res = act(s, white, 'move', { from: sq('d4'), to: sq('e5') });
  assert.match(errMsg(res) || '', /Взятие обязательно/);
  assert.equal(s.pos.board[sq('d4')], 'w');
});

await test('модуль: взятие не наибольшей длины отклонено', () => {
  const s = newGame({ position: rowsFrom({ d4: 'w', e5: 'b', g7: 'b' }), baseMinutes: 0 });
  const white = s.players.find((p: any) => p.color === 'w').userId;
  const res = play(s, white, 'd4:f6');
  assert.match(errMsg(res) || '', /больше шашек/);
  const good = play(s, white, 'd4:f6:h8');
  assert.ok(ok(good), errMsg(good));
  assert.equal(s.pos.board[sq('h8')], 'W', 'шашка, закончившая взятие на последнем ряду, — дамка');
  assert.ok(good.events.some((e: any) => e.type === 'promotion'));
});

await test('модуль: неоднозначный маршрут требует path; с path — точный маршрут', () => {
  const s = newGame({ position: rowsFrom({ a1: 'W', c3: 'b', g7: 'b' }), baseMinutes: 0 });
  const white = s.players.find((p: any) => p.color === 'w').userId;
  const res = act(s, white, 'move', { from: sq('a1'), to: sq('h8') });
  assert.match(errMsg(res) || '', /путь/i);
  const via = play(s, white, 'a1:e5:h8');
  assert.ok(ok(via), errMsg(via));
  assert.equal(s.lastMove.path.map(name).join(':'), 'e5:h8');
  // другой маршрут того же взятия — по path, а не только по конечной клетке
  const s2 = newGame({ position: rowsFrom({ a1: 'W', c3: 'b', g7: 'b' }), baseMinutes: 0 });
  const w2 = s2.players.find((p: any) => p.color === 'w').userId;
  const via2 = play(s2, w2, 'a1:f6:h8');
  assert.ok(ok(via2), errMsg(via2));
  assert.equal(s2.lastMove.path.map(name).join(':'), 'f6:h8');
});

await test('модуль: не свой ход и чужая шашка — ошибки, позиция не меняется', () => {
  const s = newGame({ baseMinutes: 0 });
  const before = E.positionKey(s.pos);
  assert.match(errMsg(act(s, B, 'move', { from: sq('c3'), to: sq('d4') })) || '', /Не ваш ход/);
  assert.match(errMsg(act(s, W, 'move', { from: sq('b6'), to: sq('c5') })) || '', /Недопустимый/);
  assert.equal(E.positionKey(s.pos), before);
  const priv = game.getPrivateView(s, W);
  assert.ok(priv.lastError && /Недопустимый/.test(priv.lastError.message));
  assert.equal(game.getPrivateView(s, B).lastError, null, 'ошибка видна только провинившемуся');
});

await test('модуль: победа, когда у соперника не осталось шашек (captured_all)', () => {
  const s = newGame({ position: rowsFrom({ d4: 'w', c5: 'b' }), baseMinutes: 0 });
  const white = s.players.find((p: any) => p.color === 'w').userId;
  play(s, white, 'd4:b6');
  assert.equal(s.status, 'finished');
  assert.equal(s.result.winner, 'w');
  assert.equal(s.result.reason, 'captured_all');
  const results = game.getResults(s);
  assert.equal(results.find((r: any) => r.userId === white).place, 1);
  assert.equal(results.find((r: any) => r.userId !== white).place, 2);
  assert.equal(results.find((r: any) => r.userId !== white).stats.result, 'loss');
  assert.equal(results.find((r: any) => r.userId === white).stats.captured, 1);
});

await test('модуль: победа, когда все ходы соперника закрыты (blocked)', () => {
  const rows = '.w.w.... b.b..... .w.w.... w.w.w... ........ ......w. ........ ........';
  const s = newGame({ position: rows, baseMinutes: 0 }, [P(W), P(B)]);
  // чёрные a7/c7 заперты белыми b6/d6/a5/c5/e5; белые ходят дальней шашкой g3
  const white = s.players.find((p: any) => p.color === 'w').userId;
  const res = play(s, white, 'g3-h4');
  assert.ok(ok(res), errMsg(res));
  assert.equal(s.status, 'finished');
  assert.equal(s.result.reason, 'blocked');
  assert.equal(s.result.winner, 'w');
});

section('Модуль: часы и ничьи');

await test('модуль: фишеровская добавка после хода и просрочка — поражение', () => {
  const s = newGame({ baseMinutes: 1, incrementSeconds: 2 });
  const white = s.players.find((p: any) => p.color === 'w').userId;
  const started = s.turnStartedAt;
  const realNow = Date.now;
  Date.now = () => started + 10000;
  try {
    const res = play(s, white, 'c3-d4');
    assert.ok(ok(res), errMsg(res));
    assert.equal(s.clocks.w, 60000 - 10000 + 2000);
    assert.equal(s.turnStartedAt, started + 10000);
    // чёрные думают дольше минуты
    const tick = game.onTick(s, started + 10000 + 61000);
    assert.ok(tick.events.some((e: any) => e.type === 'timeout'));
    assert.equal(s.status, 'finished');
    assert.equal(s.result.winner, 'w');
    assert.equal(s.result.reason, 'timeout');
    assert.equal(s.clocks.b, 0);
  } finally { Date.now = realNow; }
});

await test('модуль: 15 ходов дамками без взятия — ничья автоматически; ход простой сбрасывает счётчик', () => {
  const rows = 'W......B ........ ........ ........ ........ ........ ........ ........';
  let s = newGame({ position: rows, baseMinutes: 0 });
  const white = s.players.find((p: any) => p.color === 'w').userId;
  // 29 «тихих» полуходов дамками уже сделано: 30-й заканчивает партию ничьёй
  s.quietPlies = 29;
  const r1 = play(s, white, 'a8-b7');
  assert.ok(ok(r1), errMsg(r1));
  assert.equal(s.quietPlies, 30);
  assert.equal(s.status, 'finished');
  assert.equal(s.result.winner, 'draw');
  assert.equal(s.result.reason, 'quiet15');
});

await test('модуль: ход простой сбрасывает счётчик тихих полуходов дамок', () => {
  const s = newGame({ position: 'W....... ........ ........ ........ ........ b....... .......w ........', baseMinutes: 0 });
  s.quietPlies = 5;
  const white = s.players.find((p: any) => p.color === 'w').userId;
  const black = s.players.find((p: any) => p.color === 'b').userId;
  play(s, white, 'a8-b7');
  assert.equal(s.quietPlies, 6, 'тихий ход дамкой увеличивает счётчик');
  play(s, black, 'a3-b2');
  assert.equal(s.quietPlies, 0, 'ход простой шашкой сбрасывает счётчик');
});

await test('модуль: троекратное повторение — ничья по заявлению', () => {
  const rows = 'W......B ........ ........ ........ ........ ........ ........ ........';
  const s = newGame({ position: rows, baseMinutes: 0 });
  const white = s.players.find((p: any) => p.color === 'w').userId;
  const black = s.players.find((p: any) => p.color === 'b').userId;
  // a8-b7, h8-g7, b7-a8, g7-h8 → позиция повторилась (старт + 2 возврата = 3 раза)
  for (let round = 0; round < 2; round++) {
    for (const [uid, n] of [[white, 'a8-b7'], [black, 'h8-g7'], [white, 'b7-a8'], [black, 'g7-h8']] as Array<[number, string]>) {
      const r = play(s, uid, n);
      assert.ok(ok(r), errMsg(r));
    }
  }
  assert.equal(game.getPrivateView(s, white).repetitionCount, 3);
  assert.equal(game.getPrivateView(s, white).canClaimThreefold, true);
  const res = act(s, white, 'claim_draw', { type: 'threefold' });
  assert.ok(ok(res), errMsg(res));
  assert.equal(s.result.winner, 'draw');
  assert.equal(s.result.reason, 'threefold');
});

await test('модуль: ничья по соглашению — предложение, отказ ходом, согласие', () => {
  const s = newGame({ baseMinutes: 0 });
  play(s, W, 'c3-d4'); // ход белых — теперь ход чёрных
  const offer = act(s, B, 'offer_draw');
  assert.ok(offer.events.some((e: any) => e.type === 'draw_offered'));
  assert.equal(game.getPrivateView(s, W).drawOfferFromOpponent, true);
  assert.match(errMsg(act(s, B, 'offer_draw')) || '', /уже предложили/);
  // собственный ход предложившего не отменяет предложение
  play(s, B, 'b6-a5');
  assert.deepEqual(s.drawOffer, { byColor: 'b' });
  // а ход соперника — неявный отказ
  play(s, W, 'd4-e5');
  assert.equal(s.drawOffer, null);
  act(s, W, 'offer_draw');
  assert.match(errMsg(act(s, W, 'accept_draw')) || '', /не предлагал/);
  const acc = act(s, B, 'accept_draw');
  assert.ok(acc.events.some((e: any) => e.type === 'draw'));
  assert.equal(s.result.reason, 'agreement');
  assert.equal(s.result.winner, 'draw');
  const results = game.getResults(s);
  assert.ok(results.every((r: any) => r.draw === true && r.place === 1 && r.score === 0.5));
});

await test('модуль: сдача', () => {
  const s = newGame({ baseMinutes: 0 });
  const res = act(s, B, 'resign');
  assert.ok(res.events.some((e: any) => e.type === 'resign'));
  assert.equal(s.result.winner, 'w');
  assert.equal(s.result.reason, 'resign');
});

await test('модуль: Армагеддон — ничья считается победой чёрных, часы 3/2 без добавки', () => {
  const s = newGame({ tiebreak: true, armageddon: { whiteMinutes: 3, blackMinutes: 2 } });
  assert.deepEqual(s.clocks, { w: 180000, b: 120000 });
  assert.equal(s.incrementSeconds, 0);
  assert.equal(s.tiebreak, true);
  act(s, W, 'offer_draw');
  act(s, B, 'accept_draw');
  assert.equal(s.result.winner, 'b');
  assert.equal(s.result.reason, 'armageddon');
  assert.ok(!s.history.some((h: any) => h.promotion));
});

await test('модуль: цвета по whiteUserId', () => {
  const s = newGame({ whiteUserId: B });
  assert.equal(s.players.find((p: any) => p.userId === B).color, 'w');
  assert.equal(s.players.find((p: any) => p.userId === W).color, 'b');
  assert.equal(game.getPrivateView(s, B).color, 'w');
});

await test('модуль: случайная партия до конца без исключений и сInvariantами', () => {
  let seed = 12345;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  for (let g = 0; g < 40; g++) {
    const s = newGame({ baseMinutes: 0 });
    let plies = 0;
    while (s.status === 'playing' && plies < 400) {
      const uid = s.players.find((p: any) => p.color === s.pos.turn).userId;
      const moves = game.getPrivateView(s, uid).legalMoves;
      assert.ok(moves.length > 0, 'нет ходов, но партия идёт');
      const m = moves[Math.floor(rnd() * moves.length)];
      const res = act(s, uid, 'move', { from: m.from, to: m.to, path: m.path });
      assert.ok(ok(res), 'легальный ход отклонён: ' + errMsg(res));
      for (let i = 0; i < 64; i++) if (s.pos.board[i]) assert.ok(E.isDarkSquare(i));
      plies++;
    }
    assert.ok(s.status === 'finished' || plies >= 400, 'партия не завершается');
    if (s.status === 'finished') assert.ok(game.getResults(s).length === 2);
  }
});

// ===== Итог =====

await Promise.all(queue);
console.log('\n========================================');
console.log(`ИТОГ: пройдено ${passed}, провалено ${failed}`);
if (failures.length) {
  console.log('ПРОВАЛЫ:');
  for (const f of failures) console.log('  ✗ ' + f);
  process.exitCode = 1;
} else {
  console.log('ВСЕ СЦЕНАРИИ ШАШЕК ПРОЙДЕНЫ ✓');
}
