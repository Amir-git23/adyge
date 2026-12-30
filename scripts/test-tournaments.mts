/**
 * Сценарные тесты системы турниров.
 * Запуск из корня: pnpm test:tournaments
 *   (pnpm --filter server exec tsx ../scripts/test-tournaments.mts)
 *
 * Поднимает сервер на :3217 с чистой БД (.test-tmp/tournaments) — как test-full-platform,
 * но В ТОМ ЖЕ ПРОЦЕССЕ: так тест регистрирует в gameModules мини-модули «дуэль»
 * (2 игрока; шахматные правила 1 / 0.5 / 0, стороны, тай-брейк) и заглядывает в БД
 * для точечных проверок (рейтинг, транзакции, настройки комнат). Всё остальное — HTTP + socket.io.
 *
 * Покрывает: ничьи (очки, Elo 0.5, награда match_draw), сетку на вылет с посевом (3/4/5/8),
 * тай-брейк и переигровку после ничьей, швейцарку (пары, цвета, бай), Бухгольц/Бергер,
 * autoAdvance: false, судейское решение, ТВ-обзор tournament:boards, двойное выбывание,
 * мультиплеерный модуль без сетки, реальный chess; ТВ-эфир GET /api/tv/tournament и рассылку
 * tournament:update при создании/записи/удалении участников.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const ROOT = path.resolve(import.meta.dirname, '..');
const PORT = 3217;
const BASE = `http://127.0.0.1:${PORT}`;
const TMP = path.join(ROOT, '.test-tmp/tournaments');

// ---------- Окружение сервера — ДО импорта серверных модулей ----------
fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(path.join(TMP, 'data'), { recursive: true });
Object.assign(process.env, {
  PORT: String(PORT), HOST: '127.0.0.1',
  DATA_DIR: path.join(TMP, 'data'), DB_PATH: path.join(TMP, 'data', 'adyge.db'),
  GAMES_DIR: path.join(ROOT, 'games'), BACKUPS_DIR: path.join(TMP, 'backups'),
  UPLOADS_DIR: path.join(TMP, 'data', 'uploads'),
  ADMIN_PIN: '4321', ADMIN_NICKNAME: 'admin',
  MAX_ACCOUNTS_PER_DEVICE: '500', MAX_FAILED_LOGIN: '3', LOCK_MINUTES: '1',
  AUTH_DEFAULT_MODE: 'lan_pin', ALLOW_LAN: 'true', NODE_ENV: 'development',
  WS_DEBUG: '0',
});

let passed = 0, failed = 0;
const failures: string[] = [];
function ok(name: string, cond: boolean, detail = '') {
  if (cond) { passed++; console.log('  ✓ ' + name); }
  else { failed++; failures.push(name + (detail ? ` — ${detail}` : '')); console.log('  ✗ ' + name + (detail ? ` — ${detail}` : '')); }
}
function section(name: string) { console.log('\n──────────────────────────────────────────\n== ' + name + ' =='); }
function sleep(ms: number) { return new Promise((r) => setTimeout(r, ms)); }
async function waitFor(pred: () => boolean, timeoutMs: number): Promise<boolean> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (pred()) return true;
    await sleep(50);
  }
  return pred();
}
function isSorted<T>(arr: T[], cmp: (a: T, b: T) => number): boolean {
  return arr.every((x, i) => i === 0 || cmp(arr[i - 1], x) >= 0);
}
const pairKey = (a: number, b: number) => (a < b ? `${a}:${b}` : `${b}:${a}`);
const nextPow2 = (n: number) => { let p = 1; while (p < n) p *= 2; return p; };

// ---------- HTTP ----------
function cookieFrom(res: Response): string {
  const setCookie: any = (res as any).headers.get('set-cookie');
  return setCookie ? String(setCookie).split(';')[0] : '';
}
async function api(path_: string, opts: RequestInit = {}, cookie?: string) {
  const res = await fetch(`${BASE}${path_}`, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}), ...(opts.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, setCookie: cookieFrom(res) };
}
const post = (p: string, body?: any, cookie?: string) =>
  api(p, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) }, cookie);

// ---------- WS ----------
const require2 = createRequire(path.join(ROOT, 'clients/play/package.json'));
const { io } = require2('socket.io-client') as { io: any };
function emitAck(sock: any, event: string, payload: any): Promise<any> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('ack timeout: ' + event)), 10000);
    sock.emit(event, payload, (res: any) => { clearTimeout(timer); resolve(res); });
  });
}
function connectCookie(cookie: string | undefined, handlers: Record<string, (d: any) => void>): Promise<any> {
  return new Promise((resolve, reject) => {
    const opts: any = { transports: ['websocket', 'polling'], reconnection: false, timeout: 10000 };
    if (cookie) opts.extraHeaders = { Cookie: cookie };
    const sock = io(BASE, opts);
    for (const [ev, h] of Object.entries(handlers)) sock.on(ev, h);
    const timer = setTimeout(() => reject(new Error('socket timeout')), 12000);
    sock.on('connect', () => { clearTimeout(timer); resolve(sock); });
    sock.on('connect_error', (e: any) => { clearTimeout(timer); reject(new Error('connect_error: ' + e.message)); });
  });
}

// ---------- Тестовый модуль «дуэль» (2 игрока) ----------
type GameModule = import('../shared/src/index.ts').GameModule;
interface DuelState {
  players: Array<{ userId: number; nickname: string; color: 'w' | 'b' }>;
  tiebreak: boolean; done: boolean; moves: number;
  result: { winner: number | null; draw: boolean } | null;
}
function makeDuel(id: string, name: string, tournament: GameModule['tournament']): GameModule {
  const colorOf = (s: DuelState, uid: number) => s.players.find(p => p.userId === uid)!.color;
  return {
    id, name, version: '0.1.0', minPlayers: 2, maxPlayers: 2, tournament,
    createState(players, options) {
      const white = options.whiteUserId != null ? Number(options.whiteUserId) : players[0].userId;
      return {
        players: players.map(p => ({ userId: p.userId, nickname: p.nickname, color: p.userId === white ? 'w' : 'b' })),
        tiebreak: !!options.tiebreak, done: false, moves: 0, result: null,
      };
    },
    onAction(state: DuelState, playerId: number, action: string) {
      if (state.done) return { state, events: [] };
      const me = colorOf(state, playerId);
      const opp = state.players.find(p => p.userId !== playerId)!;
      if (action === 'move') {
        state.moves++;
        return { state, events: [{ type: 'move', data: { userId: playerId, moves: state.moves } }] };
      }
      if (action === 'win') state.result = { winner: playerId, draw: false };
      else if (action === 'lose') state.result = { winner: opp.userId, draw: false };
      else if (action === 'draw') {
        // Армагеддон: ничья в тай-брейке = победа чёрных
        state.result = state.tiebreak ? { winner: me === 'b' ? playerId : opp.userId, draw: false } : { winner: null, draw: true };
      } else return { state, events: [{ type: 'error', data: { message: 'Неизвестное действие: ' + action } }] };
      state.done = true;
      return { state, events: [{ type: 'finished', data: { result: state.result } }] };
    },
    getPublicView(s: DuelState) {
      return {
        game: id, done: s.done, result: s.result, tiebreak: s.tiebreak, moves: s.moves,
        players: s.players.map(p => ({ userId: p.userId, nickname: p.nickname, color: p.color })),
      };
    },
    getPrivateView(s: DuelState, playerId: number) {
      return { game: id, color: colorOf(s, playerId), isMyTurn: !s.done, done: s.done, tiebreak: s.tiebreak };
    },
    isFinished: (s: DuelState) => s.done,
    getResults(s: DuelState) {
      return s.players.map(p => {
        const win = s.result?.winner === p.userId;
        const draw = s.result?.draw === true;
        return {
          userId: p.userId, place: win || draw ? 1 : 2, score: draw ? 0.5 : win ? 1 : 0, draw,
          stats: { color: tournament?.sides ? p.color : undefined, result: draw ? 'draw' : win ? 'win' : 'loss', moves: s.moves },
        };
      });
    },
  };
}

// ---------- Сервер в том же процессе ----------
await import('../server/src/index.ts');
const { gameModules } = await import('../server/src/rooms/manager.ts');
const { db } = await import('../server/src/db/db.ts');
const tournamentLib = await import('../server/src/tournaments/manager.ts');
const { handleRoomFinished } = await import('../server/src/tournaments/hooks.ts');
const { distributeMatchRewards } = await import('../server/src/economy/rewards.ts');

async function waitServer() {
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(`${BASE}/api/health`); if (r.ok) return; } catch { /* ждём */ }
    await sleep(200);
  }
  throw new Error('сервер не поднялся');
}
await waitServer();

const CHESS_RULES: GameModule['tournament'] = { winPoints: 1, drawPoints: 0.5, lossPoints: 0, tiebreakRematch: true, sides: true };
gameModules.set('duel', makeDuel('duel', 'Дуэль (шахматные правила)', CHESS_RULES));
gameModules.set('duel_plain', makeDuel('duel_plain', 'Дуэль (без правил)', undefined));
gameModules.set('duel_replay', makeDuel('duel_replay', 'Дуэль (переигровка)', { winPoints: 1, drawPoints: 0.5, lossPoints: 0 }));

// ---------- Помощники ----------
interface U { id: number; nickname: string; cookie: string; sock: any; events: Record<string, any[]>; rating: number }
let seq = 0;
/** Регистрирует n игроков с убывающим рейтингом (users[0] — самый высокий, сеяный №1) */
async function mkUsers(n: number, module: string, baseRating = 1000): Promise<U[]> {
  const out: U[] = [];
  for (let i = 0; i < n; i++) {
    const r = await post('/api/auth/register', { nickname: `Тур${++seq}`, pin: '1111', deviceId: 'dev-t-' + seq });
    if (r.status !== 200) throw new Error('регистрация: ' + JSON.stringify(r.data));
    const me = await api('/api/me', {}, r.setCookie);
    const rating = baseRating + (n - i) * 10;
    db.prepare(`
      INSERT INTO profile_stats (user_id, game_module_id, matches_played, wins, rating, updated_at)
      VALUES (?, ?, 0, 0, ?, ?)
      ON CONFLICT(user_id, game_module_id) DO UPDATE SET rating = excluded.rating
    `).run(me.data.user.id, module, rating, Date.now());
    out.push({ id: me.data.user.id, nickname: me.data.user.nickname, cookie: r.setCookie, sock: null, events: {}, rating });
  }
  return out;
}
const EVENTS = ['room:state', 'game:public', 'game:private', 'game:event', 'match:rewards', 'room:closed', 'tournament:update'];
async function connect(u: U): Promise<void> {
  const handlers: Record<string, (d: any) => void> = {};
  for (const ev of EVENTS) { u.events[ev] = []; handlers[ev] = (d: any) => u.events[ev].push(d); }
  u.sock = await connectCookie(u.cookie, handlers);
}
const userOf = (users: U[], id: number) => users.find(u => u.id === id)!;
const act = (u: U, action: string) => emitAck(u.sock, 'game:action', { action, data: {} });
const balanceOf = async (u: U) => (await api('/api/me', {}, u.cookie)).data.user.balance as number;
const roomSettings = (roomId: number) => JSON.parse((db.prepare('SELECT settings_json FROM rooms WHERE id = ?').get(roomId) as any).settings_json);
const roomRow = (roomId: number) => db.prepare('SELECT * FROM rooms WHERE id = ?').get(roomId) as any;
const chronicle = (type: string, tournamentId: number) =>
  (db.prepare('SELECT * FROM chronicle_events WHERE type = ? AND tournament_id = ? ORDER BY id').all(type, tournamentId) as any[]);

let adminCk = '';
async function createTournament(body: Record<string, any>): Promise<number> {
  const r = await post('/api/admin/tournaments', body, adminCk);
  if (r.status !== 200) throw new Error('создание турнира: ' + JSON.stringify(r.data));
  return r.data.id;
}
async function addPlayers(tid: number, users: U[]) {
  for (const u of users) {
    const r = await post(`/api/admin/tournaments/${tid}/participants`, { userId: u.id }, adminCk);
    if (r.status !== 200) throw new Error('участник: ' + JSON.stringify(r.data));
  }
}
async function startTournament(tid: number) {
  const r = await post(`/api/admin/tournaments/${tid}/start`, {}, adminCk);
  if (r.status !== 200) throw new Error('старт турнира: ' + JSON.stringify(r.data));
}
async function details(tid: number, cookie: string): Promise<any> {
  const r = await api(`/api/tournaments/${tid}`, {}, cookie);
  if (r.status !== 200) throw new Error('детали турнира: ' + JSON.stringify(r.data));
  return r.data.tournament;
}
async function waitDetails(tid: number, cookie: string, pred: (d: any) => boolean, label: string, timeout = 8000): Promise<any> {
  const t0 = Date.now();
  let last: any = null;
  while (Date.now() - t0 < timeout) {
    last = await details(tid, cookie);
    if (pred(last)) return last;
    await sleep(100);
  }
  throw new Error(`не дождались: ${label} (status=${last?.status} round=${last?.currentRound})`);
}
const roundOf = (d: any, n: number) => d.rounds.find((r: any) => r.roundNumber === n);
const currentTables = (d: any) => (roundOf(d, d.currentRound)?.tables ?? []);
const part = (d: any, uid: number) => d.participants.find((p: any) => p.userId === uid);
const winnerOf = (table: any) => table.players.find((p: any) => p.place === 1)?.userId;
/** Круг, в котором игрок проиграл (0 — не проигрывал) */
function elimRoundOf(d: any, uid: number): number {
  for (const r of d.rounds) for (const t of r.tables) if (t.players.some((x: any) => x.userId === uid && x.place !== 1)) return r.roundNumber;
  return 0;
}

/** Сыграть текущий тур до конца: decide выбирает исход каждого играющего стола ({ winner: userId } | { draw: true }) */
async function playCurrentRound(tid: number, users: U[], decide: (table: any, tableNumber: number, roundNumber: number) => { winner?: number; draw?: boolean }) {
  const d = await details(tid, users[0].cookie);
  const roundNumber = d.currentRound;
  const playing = currentTables(d).filter((t: any) => t.status !== 'finished' && t.players.length === 2);
  for (const t of playing) {
    const res = decide(t, t.tableNumber, roundNumber);
    const actorId = res.draw ? t.players[0].userId : res.winner!;
    const r = await act(userOf(users, actorId), res.draw ? 'draw' : 'win');
    if (!r?.ok) throw new Error('game:action: ' + JSON.stringify(r));
  }
  await waitDetails(tid, users[0].cookie, dd => (roundOf(dd, roundNumber)?.tables ?? []).every((t: any) => t.status === 'finished'),
    `столы тура ${roundNumber} завершены`);
  await sleep(200); // автопродвижение — микрозадача после финиша последнего стола
}

try {
  section('1. Подъём сервера и тестовые модули');
  ok('сервер поднялся на :' + PORT, true);
  ok('модуль mountain_aul загружен', gameModules.has('mountain_aul'));
  ok('тестовые модули «дуэль» зарегистрированы', gameModules.has('duel') && gameModules.has('duel_plain') && gameModules.has('duel_replay'));
  const rules = db.prepare("SELECT event, amount FROM economy_rules WHERE scope = 'global' AND active = 1").all() as any[];
  ok('правило match_draw создано с суммой 25 (только если его не было)', rules.filter(r => r.event === 'match_draw').length === 1 && rules.find(r => r.event === 'match_draw').amount === 25, JSON.stringify(rules));
  ok('правила match_play / match_win на месте', rules.some(r => r.event === 'match_play' && r.amount === 10) && rules.some(r => r.event === 'match_win' && r.amount === 50));
  const adminLogin = await post('/api/admin/login', { nickname: 'admin', pin: '4321' });
  ok('вход админа', adminLogin.status === 200);
  adminCk = adminLogin.setCookie;

  // ================= 2. Ничья: шахматские правила, Elo 0.5, награда =================
  section('2. Ничья: очки 1 / 0.5 / 0, Elo 0.5, награда match_draw, автопересадка');
  const du = await mkUsers(2, 'duel', 1000); // рейтинги 1020 и 1010
  const [dA, dB] = du;
  await Promise.all(du.map(connect));
  let tid = await createTournament({ name: 'Ничья', gameModuleId: 'duel', roundsPlanned: 1, format: 'rounds' });
  await addPlayers(tid, du);
  await startTournament(tid);
  let d = await details(tid, dA.cookie);
  ok('autoAdvance: true (по умолчанию) отдаётся на верхнем уровне и в settings', d.autoAdvance === true && d.settings.autoAdvance === true);
  ok('для не-сетки bracket = null', d.bracket === null);
  let table = d.rounds[0].tables[0];
  ok('раунд создан и партия стартовала (стол playing, оба игрока)', table.status === 'playing' && table.players.length === 2);
  // В «Турнирной таблице» пары случайные (как и раньше) — цвет в 1-м туре по жребию: проверяем согласованность
  const whiteUid = table.whiteUserId;
  const blackUid = table.players.find((p: any) => p.userId !== whiteUid)?.userId;
  ok('цвета назначены и записаны: один белым, другой чёрным', (whiteUid === dA.id || whiteUid === dB.id)
    && table.players.find((p: any) => p.userId === whiteUid)?.side === 'w' && table.players.find((p: any) => p.userId === blackUid)?.side === 'b', JSON.stringify(table));
  ok('whiteUserId попадает в настройки комнаты, autoAdvance — нет', roomSettings(table.roomId).whiteUserId === whiteUid && roomSettings(table.roomId).autoAdvance === undefined);
  ok('myMatch игрока указывает на его стол, цвет и tiebreak: false', d.myMatch?.tableNumber === 1 && d.myMatch?.whiteUserId === whiteUid && d.myMatch?.tiebreak === false);
  await sleep(300);
  ok('игроки получили room:state новой комнаты (status playing)', du.every(u => u.events['room:state'].some((s: any) => s.id === table.roomId && s.status === 'playing')));
  ok('игроки получили начальное game:public от startMatch (без ходов)', du.every(u => u.events['game:public'].some((g: any) => g.game === 'duel' && g.done === false && g.moves === 0)));
  ok('игроки получили начальное game:private со своим цветом', userOf(du, whiteUid).events['game:private'].some((g: any) => g.color === 'w')
    && userOf(du, blackUid).events['game:private'].some((g: any) => g.color === 'b'));
  const publicCount = dA.events['game:public'].length;
  ok('начальное состояние рассылается один раз', publicCount === 1, 'count=' + publicCount);

  const drawRes = await act(dA, 'draw');
  ok('действие «ничья» принято', drawRes?.ok === true, JSON.stringify(drawRes));
  d = await waitDetails(tid, dA.cookie, x => x.status === 'finished', 'турнир завершён');
  const pA = part(d, dA.id), pB = part(d, dB.id);
  ok('ничья: обоим по 0.5 очка (без округления)', pA.points === 0.5 && pB.points === 0.5, `${pA.points} / ${pB.points}`);
  ok('ничья: draws = 1, wins и losses без изменений', pA.draws === 1 && pB.draws === 1 && pA.wins === 0 && pB.wins === 0 && pA.losses === 0 && pB.losses === 0);
  ok('scoreText стола «½–½» (en dash), обоим place = 1 и draw = true', d.rounds[0].tables[0].scoreText === '½–½'
    && d.rounds[0].tables[0].players.every((p: any) => p.draw === true && p.place === 1));
  const statsA = db.prepare("SELECT * FROM profile_stats WHERE user_id = ? AND game_module_id = 'duel'").get(dA.id) as any;
  const statsB = db.prepare("SELECT * FROM profile_stats WHERE user_id = ? AND game_module_id = 'duel'").get(dB.id) as any;
  // A (1020) против B (1010): ожидание A = 1/(1+10^(−10/400)) ≈ 0.514 → Δ = round(20·(0.5 − 0.514)) = 0;
  // при старой логике (счёт 1) было бы round(20·0.486) = +10
  ok('Elo за ничью — счёт 0.5: рейтинг обоих не изменился', statsA.rating === 1020 && statsB.rating === 1010, `${statsA.rating} / ${statsB.rating}`);
  ok('ничья не увеличивает wins (в т.ч. в глобальной статистике)', statsA.wins === 0 && statsB.wins === 0
    && (db.prepare("SELECT wins FROM profile_stats WHERE user_id = ? AND game_module_id = 'global'").get(dA.id) as any).wins === 0);
  ok('матч учтён в matches_played', statsA.matches_played === 1 && statsB.matches_played === 1);
  const balanceA = await balanceOf(dA);
  ok('награда за ничью: 10 (участие) + 25 (match_draw) = 35', balanceA === 35 && (await balanceOf(dB)) === 35, 'balance=' + balanceA);
  const txs = db.prepare("SELECT reason, COUNT(*) as c FROM transactions WHERE user_id = ? AND source_type = 'match' GROUP BY reason").all(dA.id) as any[];
  ok('транзакции: match_play и match_draw по одной, match_win нет', txs.length === 2 && txs.some(t => t.reason === 'match_draw' && t.c === 1) && !txs.some(t => t.reason === 'match_win'), JSON.stringify(txs));
  const rewardsEv = dA.events['match:rewards'].find((e: any) => e.roomId === table.roomId);
  const items = rewardsEv?.breakdown?.find((b: any) => b.userId === dA.id)?.items ?? [];
  ok('в разбивке наград «За ничью» 25', items.some((it: any) => it.label === 'За ничью' && it.amount === 25), JSON.stringify(items));
  // идемпотентность: повторный вызов хука и повторное начисление ничего не добавляют
  const matchId = (db.prepare('SELECT id FROM matches WHERE room_id = ?').get(table.roomId) as any).id;
  handleRoomFinished(table.roomId, [{ userId: dA.id, place: 1, draw: true, score: 0.5 }, { userId: dB.id, place: 1, draw: true, score: 0.5 }]);
  distributeMatchRewards(matchId, 'duel', [{ userId: dA.id, place: 1, draw: true }, { userId: dB.id, place: 1, draw: true }]);
  const d2 = await details(tid, dA.cookie);
  ok('повторная запись результата и повторное начисление ничего не меняют', (await balanceOf(dA)) === 35 && part(d2, dA.id).points === 0.5
    && (db.prepare("SELECT COUNT(*) as c FROM transactions WHERE user_id = ? AND reason = 'match_draw'").get(dA.id) as any).c === 1);
  const games = chronicle('tournament_game', tid);
  ok(`хроника: «Турнир «Ничья», тур 1, стол 1: <белые> ½–½ <чёрные>»`, games.length === 1
    && games[0].title === `Турнир «Ничья», тур 1, стол 1: ${userOf(du, whiteUid).nickname} ½–½ ${userOf(du, blackUid).nickname}`, games[0]?.title);
  ok('хроника: событие чемпиона', chronicle('tournament_champion', tid).length === 1);
  // «Реванш» турнирного стола запрещён — следующие партии создаёт менеджер турнира
  const rematchRes = await emitAck(dA.sock, 'room:rematch', {});
  ok('«Реванш» завершённого турнирного стола отклонён (CONFLICT)', rematchRes?.ok === false && rematchRes?.error?.code === 'CONFLICT', JSON.stringify(rematchRes));

  // ================= 3. Ничья: модуль без правил =================
  section('3. Ничья: модуль без tournament-правил (3/2/1/0 по месту)');
  const pl = await mkUsers(2, 'duel_plain');
  await Promise.all(pl.map(connect));
  tid = await createTournament({ name: 'Без правил', gameModuleId: 'duel_plain', roundsPlanned: 1, format: 'rounds' });
  await addPlayers(tid, pl);
  await startTournament(tid);
  await act(pl[0], 'draw');
  d = await waitDetails(tid, pl[0].cookie, x => x.status === 'finished', 'турнир завершён');
  const q0 = part(d, pl[0].id), q1 = part(d, pl[1].id);
  ok('модуль без правил: ничья = очки первого места (3) обоим', q0.points === 3 && q1.points === 3, `${q0.points} / ${q1.points}`);
  ok('draws = 1, wins = 0, losses = 0', q0.draws === 1 && q1.draws === 1 && q0.wins === 0 && q1.wins === 0 && q0.losses === 0);
  ok('модуль без сторон: whiteUserId/side = null, scoreText «½–½»', d.rounds[0].tables[0].whiteUserId === null
    && d.rounds[0].tables[0].players.every((p: any) => p.side === null) && d.rounds[0].tables[0].scoreText === '½–½');
  ok('у модулей без сторон whiteCount/blackCount = 0', q0.whiteCount === 0 && q0.blackCount === 0);
  ok('награда за ничью начислена и без правил (35)', (await balanceOf(pl[0])) === 35);

  // ================= 4. Сетка на вылет: посев 3 / 4 / 5 / 8 =================
  section('4. Сетка на вылет 1-на-1: посев по рейтингу, байи, победители соседних пар');
  // Классический порядок посева: для восьми 1–8, 4–5, 2–7, 3–6 (null — бай)
  const bracketOrder: Record<number, number[][]> = { 4: [[1, 4], [2, 3]], 8: [[1, 8], [4, 5], [2, 7], [3, 6]] };
  for (const n of [3, 4, 5, 8]) {
    const users = await mkUsers(n, 'duel');
    await Promise.all(users.map(connect));
    const byRating = users; // mkUsers даёт убывающий рейтинг: users[i] — сеяный номер i+1
    const seedNo = (uid: number) => byRating.findIndex(u => u.id === uid) + 1;
    // roundsPlanned = 1 даже для 8 игроков: сетка обязана дойти до финала
    const bt = await createTournament({ name: `Сетка ${n}`, gameModuleId: 'duel', roundsPlanned: 1, format: 'single_elim' });
    await addPlayers(bt, users);
    await startTournament(bt);
    let bd = await details(bt, users[0].cookie);
    const size = nextPow2(n);
    const byeCount = size - n;
    ok(`[${n}] bracket.size = ${size}, сеяные по рейтингу`, bd.bracket?.size === size
      && bd.bracket.seeds.length === n && bd.bracket.seeds.every((s: any, i: number) => s.userId === byRating[i].id && s.seed === i + 1), JSON.stringify(bd.bracket?.seeds));
    ok(`[${n}] bracket.matches: ${size - 1} матчей (${Math.round(Math.log2(size))} тура), будущие — с tableId: null`, bd.bracket.matches.length === size - 1
      && bd.bracket.matches.filter((m: any) => m.tableId === null).every((m: any) => m.roundNumber > 1)
      && bd.bracket.matches.filter((m: any) => m.roundNumber === 2).length === size / 4);
    const r1 = bd.rounds[0].tables;
    const expected: Array<number[]> = bracketOrder[n] ?? (n === 3 ? [[1], [2, 3]] : [[1], [4, 5], [2], [3]]);
    const actual = r1.map((t: any) => t.players.map((p: any) => seedNo(p.userId)));
    ok(`[${n}] пары 1-го тура по классическому посеву ${JSON.stringify(expected)}`, JSON.stringify(actual) === JSON.stringify(expected), JSON.stringify(actual));
    const byes = r1.filter((t: any) => t.players.length === 1);
    ok(`[${n}] байи (${byeCount}) — топ-сеяным: стол с одним игроком, завершён, «бай», полное очко`, byes.length === byeCount
      && byes.every((t: any) => {
        const p = part(bd, t.players[0].userId);
        return seedNo(t.players[0].userId) <= byeCount && t.status === 'finished' && t.scoreText === 'бай' && t.roomId === null
          && p.byes === 1 && p.points === 1 && p.wins === 1;
      }), JSON.stringify(byes.map((t: any) => t.players.map((p: any) => seedNo(p.userId)))));
    ok(`[${n}] бай в bracket.matches: [игрок, null], победитель = игрок, «бай»`, bd.bracket.matches.filter((m: any) => m.roundNumber === 1 && m.players[1] === null)
      .every((m: any) => m.winnerUserId === m.players[0] && m.scoreText === 'бай'));
    const forced = await post(`/api/admin/tournaments/${bt}/advance`, {}, adminCk);
    ok(`[${n}] принудительный «следующий тур» среди незавершённых столов сетки → 409`, forced.status === 409, `status=${forced.status}`);

    // Играем: в 1-м туре в нечётных столах побеждает второй игрок, в чётных — первый; дальше — второй (из матча 2k+2)
    const decide = (_t: any, tableNumber: number, roundNumber: number) =>
      ({ winner: _t.players[roundNumber === 1 ? (tableNumber % 2 === 1 ? 1 : 0) : 1].userId });
    let guard = 0;
    while (bd.status !== 'finished') {
      if (++guard > 6) throw new Error('сетка не завершается');
      const roundNumber = bd.currentRound;
      await playCurrentRound(bt, users, decide);
      bd = await waitDetails(bt, users[0].cookie, x => x.status === 'finished' || x.currentRound > roundNumber, 'следующий тур или финиш');
      if (bd.status !== 'finished') {
        // порядок игроков в bracket.matches — порядковый (матч k питают матчи 2k−1 и 2k), в т.ч. столы-байи
        const prev = bd.bracket.matches.filter((m: any) => m.roundNumber === roundNumber);
        const next = bd.bracket.matches.filter((m: any) => m.roundNumber === roundNumber + 1 && m.tableId !== null);
        const okPairs = next.every((m: any) => {
          const k = m.tableNumber;
          return m.players[0] === prev.find((p: any) => p.tableNumber === 2 * k - 1)?.winnerUserId
            && m.players[1] === prev.find((p: any) => p.tableNumber === 2 * k)?.winnerUserId;
        });
        ok(`[${n}] тур ${roundNumber + 1}: за столами — победители соседних матчей (2k−1 и 2k)`, okPairs && next.length === prev.length / 2,
          JSON.stringify(next.map((m: any) => m.players.map((u: number | null) => (u == null ? null : seedNo(u))))));
        ok(`[${n}] тур ${roundNumber + 1}: выбывшие не садятся за столы`, next.every((m: any) => m.players.every((uid: number | null) => uid == null || part(bd, uid).eliminated === false)));
      }
    }
    const champs = bd.participants.filter((p: any) => p.outPlace === 1);
    const lastRound = bd.rounds[bd.rounds.length - 1];
    const finalTable = lastRound.tables.find((t: any) => t.players.length === 2);
    ok(`[${n}] чемпион — победитель финала (out_place 1), туров ${Math.round(Math.log2(size))}`, bd.status === 'finished' && champs.length === 1
      && winnerOf(finalTable) === champs[0].userId && bd.rounds.length === Math.round(Math.log2(size)) && lastRound.tables.length === 1);
    const eliminated = bd.participants.filter((p: any) => p.eliminated).sort((a: any, b: any) => a.outPlace - b.outPlace);
    ok(`[${n}] выбыло ${n - 1}; места 2..${n} по кругу выбывания`, eliminated.length === n - 1
      && eliminated.every((p: any, i: number) => p.outPlace === i + 2)
      && isSorted(eliminated, (a: any, b: any) => elimRoundOf(bd, a.userId) - elimRoundOf(bd, b.userId)),
      JSON.stringify(eliminated.map((p: any) => [seedNo(p.userId), p.outPlace, elimRoundOf(bd, p.userId)])));
    ok(`[${n}] bracket.matches: у сыгранных матчей заполнены winnerUserId и scoreText`, bd.bracket.matches.filter((m: any) => m.tableId !== null)
      .every((m: any) => m.winnerUserId !== null && typeof m.scoreText === 'string'));
    ok(`[${n}] финал: scoreText с точки зрения белых = ${finalTable.scoreText}`, finalTable.scoreText === '1–0' || finalTable.scoreText === '0–1');
    ok(`[${n}] хроника: по событию tournament_game на каждую партию (${n - 1})`, chronicle('tournament_game', bt).length === n - 1, 'count=' + chronicle('tournament_game', bt).length);
  }

  // ================= 5. Тай-брейк после ничьей =================
  section('5. Ничья в сетке → тай-брейк (Армагеддон): новая комната, смена цвета, автопересадка');
  const tb = await mkUsers(2, 'duel');
  const [tA, tB] = tb;
  await Promise.all(tb.map(connect));
  // как отправляет админка: флаг «Армагеддон при ничьей в сетке» — настройка УРОВНЯ ТУРНИРА
  tid = await createTournament({ name: 'Армагеддон', gameModuleId: 'duel', roundsPlanned: 3, format: 'single_elim',
    settings: { tiebreak: true, armageddon: { whiteMinutes: 5, blackMinutes: 4 } } });
  await addPlayers(tid, tb);
  await startTournament(tid);
  d = await details(tid, tA.cookie);
  const firstTable = d.rounds[0].tables[0];
  ok('первая партия: сеяный №1 — белые', firstTable.whiteUserId === tA.id);
  ok('флаг tiebreak уровня турнира НЕ уходит в обычные партии тура (первая партия — не Армагеддон)', roomSettings(firstTable.roomId).tiebreak === undefined
    && roomSettings(firstTable.roomId).armageddon?.whiteMinutes === 5);
  for (const u of tb) for (const ev of EVENTS) u.events[ev].length = 0;
  await act(tA, 'draw');
  d = await waitDetails(tid, tA.cookie, x => x.rounds[0].tables[0].rematchCount === 1, 'тай-брейк создан');
  const tieTable = d.rounds[0].tables[0];
  ok('после ничьей стол остаётся playing, турнир активен', tieTable.status === 'playing' && d.status === 'active');
  ok('rematchCount = 1, tiebreak = true', tieTable.rematchCount === 1 && tieTable.tiebreak === true);
  ok('создана новая комната стола', tieTable.roomId !== firstTable.roomId && tieTable.roomId != null, `${firstTable.roomId} → ${tieTable.roomId}`);
  const tieSettings = roomSettings(tieTable.roomId);
  ok('настройки новой комнаты: tiebreak: true + данные турнира + часы Армагеддона из настроек', tieSettings.tiebreak === true && tieSettings.tournamentId === tid
    && tieSettings.roundNumber === 1 && tieSettings.tableNumber === 1 && tieSettings.armageddon?.whiteMinutes === 5 && tieSettings.armageddon?.blackMinutes === 4);
  ok('цвета поменялись: белым стал тот, кто был чёрным', tieSettings.whiteUserId === tB.id && tieTable.whiteUserId === tB.id
    && tieTable.players.find((p: any) => p.userId === tB.id).side === 'w' && tieTable.players.find((p: any) => p.userId === tA.id).side === 'b');
  ok('старая комната осталась finished', roomRow(firstTable.roomId).status === 'finished');
  ok('ничья записана: по 0.5 очка и draws = 1, никто не выбыл', part(d, tA.id).points === 0.5 && part(d, tB.id).points === 0.5
    && part(d, tA.id).draws === 1 && !part(d, tA.id).eliminated && !part(d, tB.id).eliminated);
  ok('myMatch показывает тай-брейк и новый цвет', d.myMatch?.tiebreak === true && d.myMatch?.whiteUserId === tB.id && d.myMatch?.roomId === tieTable.roomId);
  await sleep(300);
  ok('сокеты игроков переехали в room:<новая> (room:state с новым id)', tb.every(u => u.events['room:state'].some((s: any) => s.id === tieTable.roomId)));
  ok('игроки получили начальное game:public тай-брейка (tiebreak: true, без ходов)', tb.every(u => u.events['game:public'].some((g: any) => g.tiebreak === true && g.done === false)));
  ok('игроки получили game:private с новым цветом', tA.events['game:private'].some((g: any) => g.color === 'b' && g.tiebreak === true));
  const tbEvents = chronicle('tournament_tiebreak', tid);
  ok('хроника: «…: ничья — тай-брейк (Армагеддон)»', tbEvents.length === 1 && tbEvents[0].title === `Турнир «Армагеддон», тур 1, стол 1: ничья — тай-брейк (Армагеддон)`, tbEvents[0]?.title);
  ok('хроника: партия-ничья записана как «½–½»', chronicle('tournament_game', tid).some(e => e.title.endsWith(`½–½ ${tB.nickname}`)));
  // Тай-брейк: чёрными играет tA — «ничья» в Армагеддоне = победа чёрных → выигрывает tA
  await act(tA, 'draw');
  d = await waitDetails(tid, tA.cookie, x => x.status === 'finished', 'финал тай-брейка');
  const finalTb = d.rounds[0].tables[0];
  ok('тай-брейк доигран: стол завершён, чемпион — победитель тай-брейка', finalTb.status === 'finished' && part(d, tA.id).outPlace === 1 && d.status === 'finished');
  ok('scoreText с точки зрения белых (tB проиграл белыми): «0–1»', finalTb.scoreText === '0–1', finalTb.scoreText);
  ok('очки: ничья 0.5 + победа тай-брейка 1 → у tA 1.5, у tB 0.5', part(d, tA.id).points === 1.5 && part(d, tB.id).points === 0.5);
  ok('у завершённого стола tiebreak = true (последняя партия — тай-брейк), rematchCount 1', finalTb.tiebreak === true && finalTb.rematchCount === 1);
  ok('цвета: у каждого 1 белая и 1 чёрная', part(d, tA.id).whiteCount === 1 && part(d, tA.id).blackCount === 1 && part(d, tB.id).whiteCount === 1 && part(d, tB.id).blackCount === 1);

  // Модуль без tiebreakRematch: ничья в сетке → обычная переигровка (без tiebreak в настройках)
  const rp = await mkUsers(2, 'duel_replay');
  await Promise.all(rp.map(connect));
  tid = await createTournament({ name: 'Переигровка', gameModuleId: 'duel_replay', roundsPlanned: 3, format: 'single_elim' });
  await addPlayers(tid, rp);
  await startTournament(tid);
  const firstRoom = (await details(tid, rp[0].cookie)).rounds[0].tables[0].roomId;
  await act(rp[0], 'draw');
  d = await waitDetails(tid, rp[0].cookie, x => x.rounds[0].tables[0].rematchCount === 1, 'переигровка создана');
  const replay = d.rounds[0].tables[0];
  ok('модуль без tiebreakRematch: переигровка на том же столе, rematchCount 1, tiebreak false (не Армагеддон)', replay.status === 'playing'
    && replay.roomId !== firstRoom && roomSettings(replay.roomId).tiebreak === undefined && replay.tiebreak === false);
  ok('хроника: «… — переигровка»', chronicle('tournament_tiebreak', tid)[0]?.title.endsWith('ничья — переигровка'));
  await act(rp[1], 'win');
  d = await waitDetails(tid, rp[0].cookie, x => x.status === 'finished', 'турнир завершён');
  ok('после переигровки чемпион определён (0.5 за ничью + 1 за победу)', part(d, rp[1].id).outPlace === 1 && part(d, rp[1].id).points === 1.5);
  // Модуль с tiebreakRematch, но админ выключил Армагеддон (settings.tiebreak: false) → обычная переигровка
  const rp2 = await mkUsers(2, 'duel');
  await Promise.all(rp2.map(connect));
  tid = await createTournament({ name: 'Без Армагеддона', gameModuleId: 'duel', roundsPlanned: 3, format: 'single_elim', settings: { tiebreak: false } });
  await addPlayers(tid, rp2);
  await startTournament(tid);
  await act(rp2[0], 'draw');
  d = await waitDetails(tid, rp2[0].cookie, x => x.rounds[0].tables[0].rematchCount === 1, 'переигровка создана');
  ok('settings.tiebreak: false — тай-брейк не Армагеддон, а переигровка (tiebreak false, rematchCount 1)', d.rounds[0].tables[0].tiebreak === false
    && d.rounds[0].tables[0].rematchCount === 1 && roomSettings(d.rounds[0].tables[0].roomId).tiebreak === undefined
    && chronicle('tournament_tiebreak', tid)[0]?.title.endsWith('ничья — переигровка'));

  // ================= 6. Швейцарка =================
  section('6. Швейцарка: пары без повторов, чередование цветов, бай нижнему');
  const sw = await mkUsers(6, 'duel');
  await Promise.all(sw.map(connect));
  tid = await createTournament({ name: 'Швейцарка 6', gameModuleId: 'duel', roundsPlanned: 5, format: 'swiss' });
  await addPlayers(tid, sw);
  await startTournament(tid);
  const seenPairs = new Set<string>();
  let repeats = 0;
  for (let r = 1; r <= 5; r++) {
    d = await waitDetails(tid, sw[0].cookie, x => x.currentRound === r && currentTables(x).length > 0, `тур ${r} создан`);
    const tables = currentTables(d);
    ok(`тур ${r}: три стола, все 6 игроков за столами`, tables.length === 3 && tables.every((t: any) => t.players.length === 2 && t.status === 'playing'));
    for (const t of tables) {
      const key = pairKey(t.players[0].userId, t.players[1].userId);
      if (seenPairs.has(key)) repeats++;
      seenPairs.add(key);
    }
    ok(`тур ${r}: у каждого стола белые и чёрные, whiteUserId совпадает с настройками комнаты`, tables.every((t: any) => t.whiteUserId !== null
      && t.players.some((p: any) => p.side === 'w') && t.players.some((p: any) => p.side === 'b') && roomSettings(t.roomId).whiteUserId === t.whiteUserId));
    // нечётные туры — побеждает первый игрок пары, чётные — второй (разнообразие групп по очкам)
    await playCurrentRound(tid, sw, (t: any, _n: number, roundNumber: number) => ({ winner: t.players[roundNumber % 2 === 1 ? 0 : 1].userId }));
    d = await details(tid, sw[0].cookie);
    const sides = (uid: number) => d.rounds.flatMap((rr: any) => rr.tables.flatMap((t: any) => t.players.filter((p: any) => p.userId === uid).map((p: any) => p.side)));
    ok(`после тура ${r}: ни у кого нет трёх одинаковых цветов подряд`, sw.every(u => !/www|bbb/.test(sides(u.id).join(''))), sw.map(u => sides(u.id).join('')).join(' '));
  }
  d = await waitDetails(tid, sw[0].cookie, x => x.status === 'finished', 'швейцарка завершена');
  ok('5 туров без единого повтора пар (15 различных встреч)', repeats === 0 && seenPairs.size === 15, `repeats=${repeats} pairs=${seenPairs.size}`);
  ok('цвета сбалансированы: у каждого 3/2 (whiteCount + blackCount = 5)', sw.every(u => {
    const p = part(d, u.id);
    return p.whiteCount + p.blackCount === 5 && Math.abs(p.whiteCount - p.blackCount) === 1;
  }), sw.map(u => `${part(d, u.id).whiteCount}/${part(d, u.id).blackCount}`).join(' '));
  ok('таблица отсортирована: очки → победы → Бухгольц → Бергер', isSorted(d.participants,
    (a: any, b: any) => a.points - b.points || a.wins - b.wins || a.tiebreaks.buchholz - b.tiebreaks.buchholz || a.tiebreaks.berger - b.tiebreaks.berger)
    && d.participants.every((p: any, i: number) => p.rank === i + 1 && typeof p.tiebreaks.buchholz === 'number'));
  ok('чемпион — первый в таблице (outPlace 1)', d.participants[0].outPlace === 1 && d.participants.filter((p: any) => p.outPlace === 1).length === 1);
  ok('Бухгольц у всех > 0 (у каждого 5 соперников с очками)', d.participants.every((p: any) => p.tiebreaks.buchholz > 0));
  ok('при чётном числе игроков баев нет', d.participants.every((p: any) => p.byes === 0));

  // Бай — нижнему в таблице, у кого его ещё не было
  const by = await mkUsers(5, 'duel');
  await Promise.all(by.map(connect));
  tid = await createTournament({ name: 'Швейцарка 5', gameModuleId: 'duel', roundsPlanned: 3, format: 'swiss' });
  await addPlayers(tid, by);
  await startTournament(tid);
  const byeReceivers: number[] = [];
  for (let r = 1; r <= 3; r++) {
    d = await waitDetails(tid, by[0].cookie, x => x.currentRound === r && currentTables(x).length > 0, `тур ${r} (бай)`);
    const byeTables = currentTables(d).filter((t: any) => t.players.length === 1);
    const byeUser = byeTables[0]?.players[0].userId;
    ok(`тур ${r}: две пары и один стол-бай`, byeTables.length === 1 && currentTables(d).filter((t: any) => t.players.length === 2).length === 2);
    ok(`тур ${r}: стол-бай завершён, без комнаты, scoreText «бай»`, byeTables[0]?.status === 'finished' && byeTables[0]?.roomId === null && byeTables[0]?.scoreText === 'бай');
    // очки игрока = очки за партии за столами + по 1 за каждый бай
    const gamePoints = d.rounds.flatMap((rr: any) => rr.tables.filter((t: any) => t.players.length === 2))
      .flatMap((t: any) => t.players.filter((p: any) => p.userId === byeUser)).reduce((s: number, p: any) => s + (p.points || 0), 0);
    ok(`тур ${r}: бай = полное очко победы (1), byes + 1`, part(d, byeUser)?.byes === 1 && part(d, byeUser)?.points === gamePoints + 1,
      `points=${part(d, byeUser)?.points} за партии=${gamePoints} byes=${part(d, byeUser)?.byes}`);
    if (r === 1) ok('бай в 1-м туре — нижнему по рейтингу', byeUser === by[4].id, `bye=${byeUser} ожидается ${by[4].id}`);
    if (!byeReceivers.includes(byeUser)) byeReceivers.push(byeUser);
    await playCurrentRound(tid, by, (t: any) => ({ winner: t.players[0].userId }));
  }
  d = await details(tid, by[0].cookie);
  ok('за 3 тура бай получили три разных игрока, никто — дважды', byeReceivers.length === 3 && d.participants.every((p: any) => p.byes <= 1)
    && d.participants.filter((p: any) => p.byes === 1).length === 3, JSON.stringify(byeReceivers));
  ok('турнир на 5 игроков завершён', d.status === 'finished');

  // ================= 7. Бухгольц и Бергер: ручной пример =================
  section('7. Тай-брейки Бухгольц / Бергер: вручную посчитанный пример');
  // 4 игрока, полный круг: A>B, D>C | A>C, B=D | D>A, C>B  →  очки A 2, B 0.5, C 1, D 2.5
  // Бухгольц (сумма очков соперников): A = B+C+D = 0.5+1+2.5 = 4; B = A+D+C = 5.5; C = D+A+B = 5; D = C+B+A = 3.5
  // Бергер (побеждённые + ½ за ничьи): A = B+C = 1.5; B = ½·D = 1.25; C = B = 0.5; D = C+A+½·B = 3.25
  const hc = await mkUsers(4, 'duel');
  tid = await createTournament({ name: 'Пример', gameModuleId: 'duel', roundsPlanned: 3, format: 'swiss' });
  await addPlayers(tid, hc);
  const [A, B, C, D] = hc;
  db.prepare("UPDATE tournaments SET status = 'active', current_round = 3 WHERE id = ?").run(tid);
  const insRound = db.prepare("INSERT INTO tournament_rounds (tournament_id, round_number, status, started_at, finished_at) VALUES (?, ?, 'finished', 1, 2)");
  const insTable = db.prepare("INSERT INTO tournament_tables (round_id, room_id, table_number, status, white_user_id) VALUES (?, NULL, ?, 'finished', ?)");
  const insPlayer = db.prepare("INSERT INTO tournament_table_players (table_id, user_id, place, points, draw, side) VALUES (?, ?, ?, ?, ?, ?)");
  const game = (roundId: number, num: number, white: U, black: U, wPlace: number, bPlace: number, draw: boolean) => {
    const t = Number(insTable.run(roundId, num, white.id).lastInsertRowid);
    const pts = (place: number) => (place === 1 ? (draw ? 0.5 : 1) : 0);
    insPlayer.run(t, white.id, wPlace, pts(wPlace), draw ? 1 : 0, 'w');
    insPlayer.run(t, black.id, bPlace, pts(bPlace), draw ? 1 : 0, 'b');
  };
  const r1 = Number(insRound.run(tid, 1).lastInsertRowid);
  const r2 = Number(insRound.run(tid, 2).lastInsertRowid);
  const r3 = Number(insRound.run(tid, 3).lastInsertRowid);
  game(r1, 1, A, B, 1, 2, false); game(r1, 2, C, D, 2, 1, false);
  game(r2, 1, A, C, 1, 2, false); game(r2, 2, B, D, 1, 1, true);
  game(r3, 1, A, D, 2, 1, false); game(r3, 2, B, C, 2, 1, false);
  for (const [u, pts, wins, draws] of [[A, 2, 2, 0], [B, 0.5, 0, 1], [C, 1, 1, 0], [D, 2.5, 2, 1]] as Array<[U, number, number, number]>) {
    db.prepare('UPDATE tournament_participants SET points = ?, wins = ?, draws = ? WHERE tournament_id = ? AND user_id = ?').run(pts, wins, draws, tid, u.id);
  }
  const hd = tournamentLib.getTournamentDetails(tid);
  const hOf = (u: U) => hd.participants.find((p: any) => p.userId === u.id);
  ok('Бухгольц: A 4, B 5.5, C 5, D 3.5', hOf(A).tiebreaks.buchholz === 4 && hOf(B).tiebreaks.buchholz === 5.5
    && hOf(C).tiebreaks.buchholz === 5 && hOf(D).tiebreaks.buchholz === 3.5, hc.map(u => hOf(u).tiebreaks.buchholz).join(' '));
  ok('Бергер: A 1.5, B 1.25, C 0.5, D 3.25', hOf(A).tiebreaks.berger === 1.5 && hOf(B).tiebreaks.berger === 1.25
    && hOf(C).tiebreaks.berger === 0.5 && hOf(D).tiebreaks.berger === 3.25, hc.map(u => hOf(u).tiebreaks.berger).join(' '));
  ok('таблица: D, A, C, B (очки → победы → Бухгольц → Бергер)', hd.participants.map((p: any) => p.userId).join() === [D, A, C, B].map(u => u.id).join(),
    hd.participants.map((p: any) => p.nickname).join(' '));
  tournamentLib.advanceTournament(tid, { forced: true });
  const hd2 = tournamentLib.getTournamentDetails(tid);
  ok('итоговые места: D 1, A 2, C 3, B 4; чемпион D', hd2.status === 'finished'
    && [D, A, C, B].every((u, i) => hd2.participants.find((p: any) => p.userId === u.id).outPlace === i + 1)
    && chronicle('tournament_champion', tid)[0]?.title === `Чемпион турнира «Пример»: ${D.nickname}`);

  // ================= 8. autoAdvance: false =================
  section('8. autoAdvance: false — следующий тур только кнопкой администратора');
  const aa = await mkUsers(4, 'duel');
  await Promise.all(aa.map(connect));
  tid = await createTournament({ name: 'Ручное продвижение', gameModuleId: 'duel', roundsPlanned: 2, format: 'swiss', settings: { autoAdvance: false } });
  await addPlayers(tid, aa);
  await startTournament(tid);
  d = await details(tid, aa[0].cookie);
  ok('autoAdvance: false хранится в settings и отдаётся на верхнем уровне', d.autoAdvance === false && d.settings.autoAdvance === false);
  ok('старт всё равно создаёт 1-й тур', d.currentRound === 1 && currentTables(d).length === 2);
  await playCurrentRound(tid, aa, (t: any) => ({ winner: t.players[0].userId }));
  await sleep(600);
  d = await details(tid, aa[0].cookie);
  ok('после последнего стола тура 1 автопродвижения НЕТ: тур 1, турнир активен', d.currentRound === 1 && d.status === 'active' && roundOf(d, 1).status === 'finished');
  ok('столы тура 1 завершены, очки записаны (2 победы = 2 очка)', d.participants.reduce((s: number, p: any) => s + p.points, 0) === 2 && part(d, aa[0].id).points === 1);
  const adv1 = await post(`/api/admin/tournaments/${tid}/advance`, {}, adminCk);
  ok('кнопка «Следующий тур» запускает тур 2', adv1.status === 200 && (await details(tid, aa[0].cookie)).currentRound === 2);
  await playCurrentRound(tid, aa, (t: any) => ({ winner: t.players[1].userId }));
  await sleep(600);
  d = await details(tid, aa[0].cookie);
  ok('после тура 2 турнир не завершается сам (ждёт администратора)', d.status === 'active' && d.currentRound === 2);
  await post(`/api/admin/tournaments/${tid}/advance`, {}, adminCk);
  d = await details(tid, aa[0].cookie);
  ok('кнопка завершает турнир: чемпион — первый в таблице', d.status === 'finished' && d.participants.filter((p: any) => p.outPlace === 1).length === 1
    && d.participants[0].outPlace === 1);

  // ================= 9. Судейское решение =================
  section('9. Судейское решение POST /api/admin/tournaments/:id/tables/:tableId/result');
  const adj = await mkUsers(2, 'duel_plain');
  await Promise.all(adj.map(connect));
  tid = await createTournament({ name: 'Судья', gameModuleId: 'duel_plain', roundsPlanned: 1, format: 'rounds' });
  await addPlayers(tid, adj);
  await startTournament(tid);
  d = await details(tid, adj[0].cookie);
  const adjTable = d.rounds[0].tables[0];
  const adjUrl = `/api/admin/tournaments/${tid}/tables/${adjTable.id}/result`;
  ok('без полей → 422', (await post(adjUrl, {}, adminCk)).status === 422);
  ok('оба поля сразу → 422', (await post(adjUrl, { winnerUserId: adj[1].id, draw: true }, adminCk)).status === 422);
  ok('победитель не за столом → 422', (await post(adjUrl, { winnerUserId: 999999 }, adminCk)).status === 422);
  ok('чужой стол → 404', (await post(`/api/admin/tournaments/${tid}/tables/999999/result`, { draw: true }, adminCk)).status === 404);
  ok('не-админ → 401', (await post(adjUrl, { draw: true }, adj[0].cookie)).status === 401);
  ok('стол всё ещё playing после отказов', (await details(tid, adj[0].cookie)).rounds[0].tables[0].status === 'playing');
  const winnerU = userOf(adj, adjTable.players[0].userId);
  const loserU = userOf(adj, adjTable.players[1].userId);
  const verdict = await post(adjUrl, { winnerUserId: winnerU.id }, adminCk);
  ok('вердикт «победа» принят', verdict.status === 200 && verdict.data.action === 'round-done', JSON.stringify(verdict.data));
  d = await waitDetails(tid, adj[0].cookie, x => x.status === 'finished', 'турнир завершён после вердикта');
  ok('комната партии закрыта, игроки получили room:closed', roomRow(adjTable.roomId).status === 'closed' && adj.every(u => u.events['room:closed'].some((e: any) => e.reason === 'tournament_adjudication')));
  ok('результат записан как в обычной партии: победитель 3 очка (1-е место), проигравший — 2 очка (2-е место) и поражение', part(d, winnerU.id).points === 3 && part(d, winnerU.id).wins === 1
    && part(d, loserU.id).points === 2 && part(d, loserU.id).losses === 1);
  ok('стол завершён, scoreText «1–0» (с точки зрения первого игрока списка — победителя)', d.rounds[0].tables[0].status === 'finished' && d.rounds[0].tables[0].scoreText === '1–0', d.rounds[0].tables[0].scoreText);
  ok('недоигранный матч в истории закрыт решением', (db.prepare('SELECT finished_at FROM matches WHERE room_id = ?').get(adjTable.roomId) as any).finished_at != null);
  ok('за недоигранную партию рейтинг и награды не начисляются', (db.prepare("SELECT matches_played FROM profile_stats WHERE user_id = ? AND game_module_id = 'duel_plain'").get(winnerU.id) as any)?.matches_played === 0
    && (await balanceOf(winnerU)) === 0);
  ok(`хроника: «Судейское решение: турнир «Судья», тур 1, стол 1 — победа ${winnerU.nickname}»`,
    chronicle('tournament_adjudication', tid)[0]?.title === `Судейское решение: турнир «Судья», тур 1, стол 1 — победа ${winnerU.nickname}`, chronicle('tournament_adjudication', tid)[0]?.title);
  ok('хроника: партия записана в ленту партий', chronicle('tournament_game', tid).length === 1);
  ok('повторный вердикт по завершённому столу → 409', (await post(adjUrl, { draw: true }, adminCk)).status === 409);

  // Вердикт «ничья» в двухместном столе
  const adj2 = await mkUsers(2, 'duel');
  tid = await createTournament({ name: 'Судья-ничья', gameModuleId: 'duel', roundsPlanned: 1, format: 'rounds' });
  await addPlayers(tid, adj2);
  await startTournament(tid);
  const adj2Table = (await details(tid, adj2[0].cookie)).rounds[0].tables[0];
  ok('вердикт «ничья» принят', (await post(`/api/admin/tournaments/${tid}/tables/${adj2Table.id}/result`, { draw: true }, adminCk)).status === 200);
  d = await waitDetails(tid, adj2[0].cookie, x => x.status === 'finished', 'турнир завершён');
  ok('вердикт «ничья»: обоим 0.5 и draws = 1, scoreText «½–½»', part(d, adj2[0].id).points === 0.5 && part(d, adj2[1].id).points === 0.5
    && part(d, adj2[1].id).draws === 1 && d.rounds[0].tables[0].scoreText === '½–½');
  // Вердикт «ничья» в сетке с tiebreakRematch → тай-брейк на том же столе
  const adj3 = await mkUsers(2, 'duel');
  tid = await createTournament({ name: 'Судья-Армагеддон', gameModuleId: 'duel', roundsPlanned: 3, format: 'single_elim' });
  await addPlayers(tid, adj3);
  await startTournament(tid);
  const adj3Table = (await details(tid, adj3[0].cookie)).rounds[0].tables[0];
  const v3 = await post(`/api/admin/tournaments/${tid}/tables/${adj3Table.id}/result`, { draw: true }, adminCk);
  d = await details(tid, adj3[0].cookie);
  ok('вердикт «ничья» в сетке (tiebreakRematch) → тай-брейк на том же столе', v3.status === 200 && v3.data.action === 'rematch'
    && d.rounds[0].tables[0].rematchCount === 1 && d.rounds[0].tables[0].status === 'playing' && d.rounds[0].tables[0].tiebreak === true);
  ok('игроки пересажены в комнату тай-брейка (БД)', (db.prepare('SELECT COUNT(*) as c FROM room_players WHERE room_id = ? AND left_at IS NULL').get(d.rounds[0].tables[0].roomId) as any).c === 2
    && roomRow(adj3Table.roomId).status === 'closed');
  // Финал тай-брейка — тоже решением судьи: чемпион, турнир завершён
  ok('вердикт по тай-брейку завершает сетку', (await post(`/api/admin/tournaments/${tid}/tables/${adj3Table.id}/result`, { winnerUserId: adj3[1].id }, adminCk)).status === 200
    && (await details(tid, adj3[0].cookie)).status === 'finished' && part(await details(tid, adj3[0].cookie), adj3[1].id).outPlace === 1);

  // ================= 10. ТВ-обзор турнира =================
  section('10. ТВ-обзор: socket tv:tournament → tournament:boards');
  const tvu = await mkUsers(4, 'duel');
  await Promise.all(tvu.map(connect));
  tid = await createTournament({ name: 'ТВ-обзор', gameModuleId: 'duel', roundsPlanned: 1, format: 'swiss' });
  await addPlayers(tid, tvu);
  await startTournament(tid);
  const boardsEv: any[] = [];
  const tv = await connectCookie(undefined, { 'tournament:boards': (d: any) => boardsEv.push(d) });
  const sub = await emitAck(tv, 'tv:tournament', { tournamentId: tid });
  await sleep(300);
  ok('подписка ТВ подтверждена, boards в ack и в событии', sub?.ok === true && sub.boards?.boards?.length === 2 && boardsEv.length === 1, JSON.stringify(sub).slice(0, 200));
  const payload = boardsEv[0];
  ok('payload: tournamentId, roundNumber = 1, 2 доски', payload.tournamentId === tid && payload.roundNumber === 1 && payload.boards.length === 2);
  ok('доска: roomId, tableNumber, status playing, tiebreak false', payload.boards.every((b: any) => typeof b.roomId === 'number' && b.tableNumber >= 1 && b.status === 'playing' && b.tiebreak === false));
  ok('доска: white/black с никами (белые за столом 1 — сеяный №1)', payload.boards[0].white?.userId === tvu[0].id && typeof payload.boards[0].black?.nickname === 'string'
    && payload.boards[0].black?.userId !== payload.boards[0].white?.userId, JSON.stringify(payload.boards[0].white) + JSON.stringify(payload.boards[0].black));
  ok('доска: public = getPublicView состояния (game: duel, без ходов)', payload.boards.every((b: any) => b.public?.game === 'duel' && b.public?.moves === 0));
  const tvTable1 = currentTables(await details(tid, tvu[0].cookie)).find((t: any) => t.tableNumber === 1);
  const mover = userOf(tvu, tvTable1.players[0].userId);
  await act(mover, 'move');
  await waitFor(() => boardsEv.length >= 2, 3000);
  ok('после хода ТВ получает обновлённые доски (moves = 1 у стола 1)', boardsEv.length >= 2
    && boardsEv[boardsEv.length - 1].boards.find((b: any) => b.tableNumber === 1).public?.moves === 1);
  await emitAck(tv, 'tv:tournament', { tournamentId: null });
  const beforeUnsub = boardsEv.length;
  await act(mover, 'win');
  await sleep(700);
  ok('после tv:tournament { null } доски больше не приходят', boardsEv.length === beforeUnsub, `count=${boardsEv.length}`);
  // второй стол турнира ещё играется — доигрываем (первый уже завершён ходом выше)
  await playCurrentRound(tid, tvu, (t: any) => ({ winner: t.players[0].userId }));
  d = await details(tid, tvu[0].cookie);
  ok('турнир «ТВ-обзор» завершился', d.status === 'finished');
  tv.disconnect();

  // ================= 11. Двойное выбывание без зацикливания =================
  section('11. double_elim 1-на-1: две жизни, финал без зацикливания');
  const de = await mkUsers(2, 'duel');
  await Promise.all(de.map(connect));
  tid = await createTournament({ name: 'Две жизни', gameModuleId: 'duel', roundsPlanned: 6, format: 'double_elim' });
  await addPlayers(tid, de);
  await startTournament(tid);
  d = await details(tid, de[0].cookie);
  ok('lives = 2 отдаётся в деталях, сетки нет', d.lives === 2 && d.bracket === null);
  // ничья в double_elim (модуль с tiebreakRematch) — тоже тай-брейк на том же столе
  await act(de[0], 'draw');
  d = await waitDetails(tid, de[0].cookie, x => x.rounds[0].tables[0].rematchCount === 1, 'тай-брейк в double_elim');
  ok('ничья в double_elim → тай-брейк на том же столе (tiebreak true, стол playing, никто не потерял жизнь)',
    d.rounds[0].tables[0].tiebreak === true && d.rounds[0].tables[0].status === 'playing'
    && part(d, de[0].id).losses === 0 && part(d, de[1].id).losses === 0 && part(d, de[0].id).points === 0.5);
  await playCurrentRound(tid, de, () => ({ winner: de[0].id }));
  d = await waitDetails(tid, de[0].cookie, x => x.currentRound === 2, '2-й тур');
  ok('после 1-го тура (1:0 по жизням) турнир продолжается — финал только при равных жизнях', d.status === 'active' && part(d, de[1].id).losses === 1 && part(d, de[0].id).losses === 0);
  await playCurrentRound(tid, de, () => ({ winner: de[1].id }));
  d = await waitDetails(tid, de[0].cookie, x => x.status === 'finished', 'финал');
  ok('когда у оставшихся поровну жизней и стол один — финал: победитель чемпион (2 тура, не зациклилось)', d.currentRound === 2
    && part(d, de[1].id).outPlace === 1 && part(d, de[0].id).outPlace === 2
    && chronicle('tournament_champion', tid)[0]?.title === `Чемпион турнира «Две жизни»: ${de[1].nickname}`);
  // de[0]: 0.5 (ничья) + 1 (тай-брейк) + 0; de[1]: 0.5 (ничья) + 0 + 1 (финал)
  ok('очки: ничья 0.5 обоим + победа тай-брейка de[0] + победа финала de[1] = по 1.5', part(d, de[0].id).points === 1.5 && part(d, de[1].id).points === 1.5
    && part(d, de[0].id).draws === 1 && part(d, de[1].id).draws === 1, `${part(d, de[0].id).points} / ${part(d, de[1].id).points}`);
  ok('цвета за 3 партии: у каждого 2/1 (журнал цветов учитывает тай-брейк)', part(d, de[0].id).whiteCount + part(d, de[0].id).blackCount === 3
    && Math.abs(part(d, de[0].id).whiteCount - part(d, de[0].id).blackCount) === 1, `${part(d, de[0].id).whiteCount}/${part(d, de[0].id).blackCount}`);

  // ================= 12. Мультиплеерный модуль =================
  section('12. Мультиплеерный модуль (mountain_aul): как раньше, без сетки');
  const defaults = await createTournament({ name: 'По умолчанию', gameModuleId: 'mountain_aul' });
  const defaultsRow = db.prepare('SELECT format, rounds_planned, settings_json FROM tournaments WHERE id = ?').get(defaults) as any;
  ok('без format/roundsPlanned: rounds, 3 тура, autoAdvance: true', defaultsRow.format === 'rounds' && defaultsRow.rounds_planned === 3 && JSON.parse(defaultsRow.settings_json).autoAdvance === true);
  const mp = await mkUsers(5, 'mountain_aul');
  await Promise.all(mp.map(connect));
  const extraStates: any[] = [];
  const extraSock = await connectCookie(mp[0].cookie, { 'room:state': (s: any) => extraStates.push(s) });
  const mpTid = await createTournament({ name: 'Аул', gameModuleId: 'mountain_aul', settings: { daySeconds: 30 }, format: 'swiss', roundsPlanned: 2 });
  await addPlayers(mpTid, mp);
  await startTournament(mpTid);
  d = await details(mpTid, mp[0].cookie);
  const mpTable = d.rounds[0].tables[0];
  ok('bracket = null, один стол со всеми 5 игроками', d.bracket === null && d.rounds[0].tables.length === 1 && mpTable.players.length === 5);
  ok('у стола без сторон: whiteUserId null, scoreText null, rematchCount 0, tiebreak false', mpTable.whiteUserId === null && mpTable.scoreText === null && mpTable.rematchCount === 0 && mpTable.tiebreak === false);
  ok('настройки игры доходят до комнаты (daySeconds: 30), autoAdvance — нет', roomSettings(mpTable.roomId).daySeconds === 30 && roomSettings(mpTable.roomId).autoAdvance === undefined);
  ok('участники с новыми полями (draws/byes/tiebreaks/цвета = 0)', d.participants.every((p: any) => p.draws === 0 && p.byes === 0 && p.tiebreaks.buchholz === 0 && p.whiteCount === 0 && p.blackCount === 0));
  await sleep(300);
  ok('автопересадка: все 5 игроков получили room:state комнаты стола', mp.every(u => u.events['room:state'].some((s: any) => s.id === mpTable.roomId)));
  ok('все сокеты игрока переезжают (второй сокет того же игрока тоже)', extraStates.some((s: any) => s.id === mpTable.roomId));
  ok('модуль стартовал: игроки получили game:private и game:public', mp.every(u => u.events['game:private'].length > 0 && u.events['game:public'].length > 0));
  ok('отмена турнира закрывает комнаты столов', (await post(`/api/admin/tournaments/${mpTid}/cancel`, { reason: 'test' }, adminCk)).status === 200
    && roomRow(mpTable.roomId).status === 'closed');
  extraSock.disconnect();
  ok('сервер жив', (await api('/api/health')).status === 200);

  // ================= 13. Реальный модуль chess =================
  section('13. Реальный модуль chess: партия, ничья по соглашению → Армагеддон, результат');
  if (!gameModules.has('chess')) {
    ok('модуль chess не загружен — сценарий пропущен', true);
  } else {
    const ch = await mkUsers(2, 'chess');
    await Promise.all(ch.map(connect));
    tid = await createTournament({ name: 'Шахматы', gameModuleId: 'chess', roundsPlanned: 1, format: 'single_elim', settings: { baseMinutes: 3, incrementSeconds: 2 } });
    await addPlayers(tid, ch);
    await startTournament(tid);
    d = await details(tid, ch[0].cookie);
    const ct = d.rounds[0].tables[0];
    const whiteU = userOf(ch, ct.whiteUserId);
    const blackU = userOf(ch, ct.players.find((p: any) => p.userId !== ct.whiteUserId).userId);
    await sleep(300);
    const pub = whiteU.events['game:public'].find((g: any) => g.game === 'chess');
    ok('chess: начальное состояние пришло от startMatch (game: chess, playing, 64 клетки, tournament.id)', !!pub && pub.status === 'playing'
      && Array.isArray(pub.board) && pub.board.length === 64 && pub.tiebreak === false && pub.tournament?.id === tid, JSON.stringify(pub && { status: pub.status, tiebreak: pub.tiebreak, tournament: pub.tournament }));
    ok('chess: цвета в партии совпадают с whiteUserId турнира', pub?.white?.userId === whiteU.id && pub?.black?.userId === blackU.id);
    ok('chess: настройки турнира дошли до партии (3 + 2)', pub?.timeControl?.baseMinutes === 3 && pub?.timeControl?.incrementSeconds === 2, JSON.stringify(pub?.timeControl));
    // ход белых e2–e4 (a1 = 0: e2 = 12, e4 = 28)
    const mv = await emitAck(whiteU.sock, 'game:action', { action: 'move', data: { from: 12, to: 28 } });
    ok('chess: ход e2–e4 принят', mv?.ok === true, JSON.stringify(mv));
    await waitFor(() => blackU.events['game:public'].some((g: any) => g.history?.length === 1), 3000);
    ok('chess: соперник получил ход (history: e4)', blackU.events['game:public'].some((g: any) => g.history?.length === 1 && g.history[0].san === 'e4'));
    // ничья по соглашению → в сетке это тай-брейк (Армагеддон) с обменом цвета
    const offer = await emitAck(whiteU.sock, 'game:action', { action: 'offer_draw', data: {} });
    const accept = await emitAck(blackU.sock, 'game:action', { action: 'accept_draw', data: {} });
    ok('chess: offer_draw / accept_draw приняты', offer?.ok === true && accept?.ok === true, JSON.stringify([offer, accept]));
    d = await waitDetails(tid, ch[0].cookie, x => x.rounds[0].tables[0].rematchCount === 1, 'Армагеддон создан');
    const arm = d.rounds[0].tables[0];
    await sleep(300);
    const armPub = whiteU.events['game:public'].find((g: any) => g.tiebreak === true);
    ok('chess: после ничьей создан Армагеддон (tiebreak: true, цвета поменялись)', arm.tiebreak === true && arm.whiteUserId === blackU.id
      && !!armPub && armPub.white?.userId === blackU.id && armPub.black?.userId === whiteU.id && armPub.status === 'playing', JSON.stringify(armPub && { tiebreak: armPub.tiebreak, white: armPub.white, black: armPub.black }));
    ok('chess: часы Армагеддона (3 / 2 минуты)', !!armPub?.armageddon && armPub.armageddon.whiteMinutes === 3 && armPub.armageddon.blackMinutes === 2, JSON.stringify(armPub?.armageddon));
    ok('chess: по 0.5 очка за ничью, стол playing', part(d, whiteU.id).points === 0.5 && part(d, blackU.id).draws === 1 && arm.status === 'playing');
    // в Армагеддоне белыми играет former black; чёрные (бывший белый) сдаются → победа белых
    const rs = await emitAck(whiteU.sock, 'game:action', { action: 'resign', data: {} });
    ok('chess: resign в Армагеддоне принят', rs?.ok === true, JSON.stringify(rs));
    d = await waitDetails(tid, ch[0].cookie, x => x.status === 'finished', 'турнир завершён');
    ok('chess: итог — «1–0» с точки зрения белых Армагеддона, чемпион former black', d.rounds[0].tables[0].scoreText === '1–0'
      && part(d, blackU.id).outPlace === 1 && part(d, blackU.id).points === 1.5 && part(d, whiteU.id).points === 0.5,
      `${d.rounds[0].tables[0].scoreText} ${part(d, blackU.id).points}/${part(d, whiteU.id).points}`);
    ok('chess: хроника — ничья и тай-брейк', chronicle('tournament_game', tid).some(e => e.title.includes('½–½'))
      && chronicle('tournament_tiebreak', tid).length === 1 && chronicle('tournament_game', tid).some(e => e.title.endsWith('1–0 ' + whiteU.nickname)));
    // дружеская партия вне турнира: админ стартует комнату — состояние приходит один раз
    const fr = await post('/api/admin/rooms', { gameModuleId: 'chess', settings: {} }, adminCk);
    const froom = fr.data.room;
    const fu = await mkUsers(2, 'chess');
    await Promise.all(fu.map(connect));
    // как телефон: вход через сокет (он же добавляет сокет в room:<id>)
    for (const u of fu) await emitAck(u.sock, 'room:join', { code: froom.joinCode });
    const fstart = await post(`/api/admin/rooms/${froom.id}/start`, {}, adminCk);
    await sleep(300);
    ok('chess: обычная комната — админ-старт рассылает начальное состояние (один раз)', fstart.status === 200 && fu[0].events['game:public'].length === 1
      && fu[0].events['room:state'].some((s: any) => s.id === froom.id && s.status === 'playing'), `count=${fu[0].events['game:public'].length}`);
  }

  // ================= 13б. Реальный модуль checkers (шашки) =================
  section('13б. Реальный модуль checkers: партия в сетке, обязательное взятие, результат и ТВ-доска');
  if (!gameModules.has('checkers')) {
    ok('модуль checkers не загружен — сценарий пропущен', true);
  } else {
    const ck = await mkUsers(2, 'checkers');
    await Promise.all(ck.map(connect));
    tid = await createTournament({ name: 'Шашки', gameModuleId: 'checkers', roundsPlanned: 1, format: 'single_elim', settings: { baseMinutes: 5, incrementSeconds: 3 } });
    await addPlayers(tid, ck);
    await startTournament(tid);
    d = await details(tid, ck[0].cookie);
    const kt = d.rounds[0].tables[0];
    const kWhite = userOf(ck, kt.whiteUserId);
    const kBlack = userOf(ck, kt.players.find((p: any) => p.userId !== kt.whiteUserId).userId);
    await sleep(300);
    const kpub = kWhite.events['game:public'].find((g: any) => g.game === 'checkers');
    const countPieces = (b: any[]) => ({ w: b.filter((x: any) => x === 'w' || x === 'W').length, b: b.filter((x: any) => x === 'b' || x === 'B').length });
    const init = kpub?.board ? countPieces(kpub.board) : null;
    ok('checkers: начальное состояние (game: checkers, playing, 12×2 шашки, ход белых, tournament.id)', !!kpub && kpub.status === 'playing'
      && init?.w === 12 && init?.b === 12 && kpub.turn === 'w' && kpub.tournament?.id === tid && kpub.mustCapture === false,
      JSON.stringify(kpub && { status: kpub.status, turn: kpub.turn, init, tournament: kpub.tournament, mustCapture: kpub.mustCapture }));
    ok('checkers: цвета в партии совпадают с whiteUserId турнира', kpub?.white?.userId === kWhite.id && kpub?.black?.userId === kBlack.id);
    ok('checkers: настройки турнира дошли до партии (5 + 3)', kpub?.timeControl?.baseMinutes === 5 && kpub?.timeControl?.incrementSeconds === 3, JSON.stringify(kpub?.timeControl));
    const kpriv = kWhite.events['game:private'].find((g: any) => g.game === 'checkers');
    ok('checkers: приватный вид — цвет, легальные ходы (7 ходов с a3/h3/f3…), isMyTurn', kpriv?.color === 'w' && kpriv?.isMyTurn === true
      && Array.isArray(kpriv?.legalMoves) && kpriv.legalMoves.length === 7 && kpriv.legalMoves.every((m: any) => m.capture === false), JSON.stringify(kpriv && { color: kpriv.color, n: kpriv.legalMoves?.length }));
    // ТВ-эфир во время турнира отдаёт доску шашек: board 64 клетки, public.game = checkers, игроки с цветами
    const tv = await api('/api/tv/tournament');
    const tvBoard = tv.data?.boards?.boards?.find((b: any) => b.tableNumber === 1);
    ok('checkers: ТВ-эфир — доска шашек с public.game = checkers и белыми/чёрными', tv.status === 200 && tv.data?.tournament?.gameModuleId === 'checkers'
      && tvBoard?.public?.game === 'checkers' && Array.isArray(tvBoard?.public?.board) && tvBoard.public.board.length === 64
      && tvBoard?.white?.userId === kWhite.id && tvBoard?.black?.userId === kBlack.id, JSON.stringify(tv.data?.tournament && { game: tv.data.tournament.gameModuleId, status: tv.data.tournament.status }));
    // ход чёрной шашкой b6–a5 (41 → 32) белыми — ошибка приходит только самому игроку (game:event error),
    // состояние не меняется; затем ход белых c3–d4 (c3 = 18, d4 = 27)
    const foreign = await emitAck(kWhite.sock, 'game:action', { action: 'move', data: { from: 41, to: 32 } });
    await waitFor(() => kWhite.events['game:event'].some((e: any) => e?.type === 'error'), 2000);
    const foreignErr = kWhite.events['game:event'].find((e: any) => e?.type === 'error');
    const afterErr = kWhite.events['game:public'].find((g: any) => g.game === 'checkers');
    ok('checkers: ход чужой шашкой отклонён (событие error только игроку, история пуста)', !!foreignErr && /ход/i.test(foreignErr?.data?.message || '')
      && afterErr?.history?.length === 0 && kBlack.events['game:event'].every((e: any) => e?.type !== 'error'), JSON.stringify(foreignErr));
    const kmv = await emitAck(kWhite.sock, 'game:action', { action: 'move', data: { from: 18, to: 27 } });
    ok('checkers: ход c3–d4 принят', kmv?.ok === true, JSON.stringify(kmv));
    await waitFor(() => kBlack.events['game:public'].some((g: any) => g.history?.length === 1), 3000);
    const kAfter = kBlack.events['game:public'].find((g: any) => g.history?.length === 1);
    ok('checkers: соперник получил ход (history: c3-d4, turn: b, lastMove)', kAfter?.history?.[0]?.san === 'c3-d4' && kAfter?.turn === 'b'
      && kAfter?.lastMove?.from === 18 && kAfter?.lastMove?.to === 27, JSON.stringify(kAfter && { san: kAfter.history?.[0]?.san, turn: kAfter.turn, lastMove: kAfter.lastMove }));
    ok('checkers: часы Фишера — добавка 3 с после хода белых', typeof kAfter?.clocks?.w === 'number' && kAfter.clocks.w > 5 * 60 * 1000, JSON.stringify(kAfter?.clocks));
    // чёрные сдаются → победа белых, турнир завершён
    const krs = await emitAck(kBlack.sock, 'game:action', { action: 'resign', data: {} });
    ok('checkers: resign принят', krs?.ok === true, JSON.stringify(krs));
    d = await waitDetails(tid, ck[0].cookie, x => x.status === 'finished', 'турнир шашек завершён');
    const kfin = kWhite.events['game:public'].find((g: any) => g.status === 'finished');
    ok('checkers: итог — «1–0», чемпион белые, reasonText в статистике', d.rounds[0].tables[0].scoreText === '1–0'
      && part(d, kWhite.id).outPlace === 1 && part(d, kWhite.id).points === 1 && part(d, kBlack.id).points === 0
      && kfin?.result?.winner === 'w' && kfin.result.reason === 'resign' && !!kfin.result.reasonText,
      `${d.rounds[0].tables[0].scoreText} ${part(d, kWhite.id).points}/${part(d, kBlack.id).points} ${JSON.stringify(kfin?.result)}`);
    // дружеская партия вне турнира: админ стартует комнату — состояние приходит один раз
    const kf = await post('/api/admin/rooms', { gameModuleId: 'checkers', settings: { baseMinutes: 10, incrementSeconds: 5 } }, adminCk);
    const kroom = kf.data.room;
    const ku = await mkUsers(2, 'checkers');
    await Promise.all(ku.map(connect));
    for (const u of ku) await emitAck(u.sock, 'room:join', { code: kroom.joinCode });
    const kstart = await post(`/api/admin/rooms/${kroom.id}/start`, {}, adminCk);
    await sleep(300);
    ok('checkers: обычная комната — админ-старт рассылает начальное состояние (один раз)', kstart.status === 200 && ku[0].events['game:public'].length === 1
      && ku[0].events['game:public'][0]?.game === 'checkers', `count=${ku[0].events['game:public'].length}`);
  }

  // ================= 14. ТВ-эфир и живой список =================
  section('14. ТВ-эфир GET /api/tv/tournament и рассылка tournament:update при создании/записи');
  // эфир выбирает идущий турнир — убираем то, что могло остаться от прошлых секций
  const stale = (await api('/api/tv/tournament')).data?.tournament;
  if (stale && (stale.status === 'active' || stale.status === 'draft')) {
    await post(`/api/admin/tournaments/${stale.id}/cancel`, { reason: 'test' }, adminCk);
  }
  const live = await mkUsers(3, 'duel');
  await Promise.all(live.map(connect));
  const liveTid = await createTournament({ name: 'Живой турнир', gameModuleId: 'duel', roundsPlanned: 1, format: 'rounds' });
  const upd = () => live[0].events['tournament:update'].filter((e: any) => e.tournament?.id === liveTid);
  const hasCount = (n: number) => upd().some((e: any) => e.tournament.participants.length === n);
  await waitFor(() => upd().length > 0, 3000);
  ok('создание турнира рассылает tournament:update (draft, 0 участников)', upd().length > 0 && upd()[0].tournament.status === 'draft' && upd()[0].tournament.participants.length === 0);
  const tvDraft = (await api('/api/tv/tournament')).data;
  ok('GET /api/tv/tournament без авторизации: набирающий турнир, boards = null',
    tvDraft.tournament?.id === liveTid && tvDraft.tournament.status === 'draft' && tvDraft.tournament.name === 'Живой турнир' && tvDraft.boards === null,
    JSON.stringify(tvDraft).slice(0, 200));
  ok('в снимке турнира для ТВ есть participants/rounds/bracket/formatLabel (как в admin details)',
    Array.isArray(tvDraft.tournament.participants) && Array.isArray(tvDraft.tournament.rounds) && 'bracket' in tvDraft.tournament && typeof tvDraft.tournament.formatLabel === 'string');
  const joinRes = await post(`/api/tournaments/${liveTid}/join`, {}, live[1].cookie);
  await waitFor(() => hasCount(1), 3000);
  ok('запись игрока (телефон) рассылает событие: 1 участник', joinRes.status === 200 && hasCount(1));
  await addPlayers(liveTid, [live[0], live[2]]);
  await waitFor(() => hasCount(3), 3000);
  ok('добавление администратором рассылает событие: 3 участника', hasCount(3));
  const delRes = await api(`/api/admin/tournaments/${liveTid}/participants/${live[2].id}`, { method: 'DELETE' }, adminCk);
  await waitFor(() => hasCount(2), 3000);
  ok('удаление администратором рассылает событие: 2 участника', delRes.status === 200 && hasCount(2));
  const leaveRes = await post(`/api/tournaments/${liveTid}/leave`, {}, live[1].cookie);
  await waitFor(() => hasCount(1), 3000);
  ok('выход игрока из турнира рассылает событие: 1 участник', leaveRes.status === 200 && hasCount(1));
  await addPlayers(liveTid, [live[1], live[2]]);
  await startTournament(liveTid);
  const tvActive = (await api('/api/tv/tournament')).data;
  ok('после старта: эфир отдаёт active-турнир и boards тура 1',
    tvActive.tournament?.id === liveTid && tvActive.tournament.status === 'active' && tvActive.boards?.roundNumber === 1 && tvActive.boards.boards.length >= 1,
    JSON.stringify(tvActive.boards).slice(0, 200));
  ok('у каждого стола boards — players[] с никами (не только white/black)',
    tvActive.boards.boards.every((b: any) => Array.isArray(b.players) && b.players.length >= 1 && b.players.every((p: any) => typeof p.userId === 'number' && typeof p.nickname === 'string')));
  const twoPlayerTable = tvActive.boards.boards.find((b: any) => b.players.length === 2);
  ok('стол на двоих: white и black совпадают с players[]', !!twoPlayerTable && twoPlayerTable.players.some((p: any) => p.userId === twoPlayerTable.white?.userId)
    && twoPlayerTable.players.some((p: any) => p.userId === twoPlayerTable.black?.userId));
  await playCurrentRound(liveTid, live, (t: any) => ({ winner: t.players[0].userId }));
  d = await details(liveTid, live[0].cookie);
  ok('турнир «Живой турнир» завершился (1 тур, бай третьему)', d.status === 'finished', `status=${d.status}`);
  ok('сервер жив после эфира', (await api('/api/health')).status === 200);

  console.log('\n========================================');
  console.log(`ИТОГ: пройдено ${passed}, провалено ${failed}`);
  if (failures.length) {
    console.log('ПРОВАЛЫ:');
    for (const f of failures) console.log('  ✗ ' + f);
    process.exitCode = 1;
  } else {
    console.log('ВСЕ СЦЕНАРИИ ТУРНИРОВ ПРОЙДЕНЫ ✓');
  }
} catch (e: any) {
  console.error('\nFATAL: ' + (e?.stack || e?.message || e));
  process.exitCode = 1;
} finally {
  await sleep(200);
  process.exit(process.exitCode ?? 0);
}
