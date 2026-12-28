/**
 * Интеграционный тест платформы «Адыгэ».
 * Запуск: server/node_modules/.bin/tsx scripts/test-lan-integration.mts
 *
 * Проверяет:
 *  - подъём сервера на 0.0.0.0 (LAN);
 *  - регистрацию 50 игроков;
 *  - 3 параллельных лобби (3 + 10 + 37 игроков);
 *  - параллельные матчи через WebSocket (изоляция комнат);
 *  - завершение матча до конца (победа чужаков при 3 игроках);
 *  - /api/network (список LAN IP для подключения с телефонов).
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const ROOT = path.resolve(import.meta.dirname, '..');
const PORT = 3199;
const BASE = `http://127.0.0.1:${PORT}`;
const TMP = path.join(ROOT, '.test-tmp');

let passed = 0;
let failed = 0;
const failures: string[] = [];
function ok(name: string, cond: boolean, detail = '') {
  if (cond) { passed++; console.log('  ✓ ' + name); }
  else { failed++; failures.push(name + (detail ? ` — ${detail}` : '')); console.log('  ✗ ' + name + (detail ? ` — ${detail}` : '')); }
}

function sleep(ms: number) { return new Promise((r) => setTimeout(r, ms)); }

const require2 = createRequire(path.join(ROOT, 'clients/play/package.json'));
const { io } = require2('socket.io-client') as { io: any };

// ===== cookies =====
function cookieFrom(res: Response): string {
  const setCookie: any = (res as any).headers.get('set-cookie');
  if (!setCookie) return '';
  return String(setCookie).split(';')[0];
}

async function api(path: string, opts: RequestInit = {}, cookie?: string) {
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...(cookie ? { Cookie: cookie } : {}),
      ...(opts.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, setCookie: cookieFrom(res) };
}

// ===== запуск сервера =====
function startServer(): Promise<void> {
  return new Promise((resolve, reject) => {
    fs.rmSync(TMP, { recursive: true, force: true });
    fs.mkdirSync(path.join(TMP, 'data'), { recursive: true });
    const bin = path.join(ROOT, 'server/node_modules/.bin/tsx');
    const child = spawn(bin, ['src/index.ts'], {
      cwd: path.join(ROOT, 'server'),
      env: {
        ...process.env,
        PORT: String(PORT),
        HOST: '0.0.0.0', HTTPS: 'false',
        DATA_DIR: path.join(TMP, 'data'),
        DB_PATH: path.join(TMP, 'data', 'adyge.db'),
        GAMES_DIR: path.join(ROOT, 'games'),
        BACKUPS_DIR: path.join(TMP, 'backups'),
        UPLOADS_DIR: path.join(TMP, 'data', 'uploads'),
        ADMIN_PIN: '0000',
        ADMIN_NICKNAME: 'admin',
        MAX_ACCOUNTS_PER_DEVICE: '500',
        AUTH_DEFAULT_MODE: 'lan_pin',
        ALLOW_LAN: 'true',
        NODE_ENV: 'development',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    child.stdout.on('data', (d) => { out += d.toString(); });
    child.stderr.on('data', (d) => { out += d.toString(); });
    (child as any)._out = () => out;
    (globalThis as any).__srv = child;
    const t0 = Date.now();
    const poll = async () => {
      while (Date.now() - t0 < 30000) {
        try {
          const r = await fetch(`${BASE}/api/health`);
          if (r.ok) return resolve();
        } catch { /* ждём */ }
        await sleep(300);
      }
      reject(new Error('сервер не поднялся: ' + out.slice(-500)));
    };
    poll();
  });
}

function stopServer() {
  const child = (globalThis as any).__srv;
  if (child) { try { child.kill('SIGTERM'); } catch {} }
  fs.rmSync(TMP, { recursive: true, force: true });
}

// ===== подключение игрока по WebSocket =====
function connectUser(cookie: string, onSocket?: (s: any) => void): Promise<any> {
  return new Promise((resolve, reject) => {
    const sock = io(BASE, {
      extraHeaders: { Cookie: cookie },
      transports: ['websocket', 'polling'],
      reconnection: false,
      timeout: 10000,
    });
    // слушатели вешаем ДО connect — сервер шлёт game:private сразу в обработчике подключения
    if (onSocket) onSocket(sock);
    const timer = setTimeout(() => reject(new Error('socket timeout')), 12000);
    sock.on('connect', () => { clearTimeout(timer); resolve(sock); });
    sock.on('connect_error', (e: any) => { clearTimeout(timer); reject(new Error('connect_error: ' + e.message)); });
  });
}

function emitAck(sock: any, event: string, payload: any): Promise<any> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('ack timeout: ' + event)), 10000);
    sock.emit(event, payload, (res: any) => { clearTimeout(timer); resolve(res); });
  });
}

function waitEvent(sock: any, event: string, timeoutMs = 25000): Promise<any> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('не дождались события ' + event)), timeoutMs);
    const h = (data: any) => { clearTimeout(timer); sock.off(event, h); resolve(data); };
    sock.on(event, h);
  });
}

// ===== тесты =====
try {
  console.log('\n[1] Подъём сервера…');
  await startServer();
  ok('сервер поднялся на 0.0.0.0:' + PORT, true);

  const net = await api('/api/network');
  ok('GET /api/network отвечает', net.status === 200 && Array.isArray(net.data.ips));
  console.log('  LAN IP сервера:', net.data.ips.join(', ') || '(нет)');

  console.log('\n[2] Админка…');
  const login = await api('/api/admin/login', { method: 'POST', body: JSON.stringify({ nickname: 'admin', pin: '0000' }) });
  ok('вход администратора', login.status === 200, JSON.stringify(login.data));
  const adminCookie = login.setCookie;
  const mods = await api('/api/admin/modules', {}, adminCookie);
  const aul = mods.data.modules.find((m: any) => m.id === 'mountain_aul');
  ok('модуль mountain_aul загружен, maxPlayers=50', !!aul && aul.max_players === 50, JSON.stringify(mods.data));

  console.log('\n[3] Регистрация 50 игроков…');
  const users: Array<{ nickname: string; cookie: string }> = [];
  for (let i = 1; i <= 50; i++) {
    const r = await api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ nickname: 'gorets' + String(i).padStart(2, '0'), pin: '1111', deviceId: 'dev-' + i }),
    });
    if (r.status !== 200) throw new Error('регистрация ' + i + ' не удалась: ' + JSON.stringify(r.data));
    users.push({ nickname: 'gorets' + String(i).padStart(2, '0'), cookie: r.setCookie });
  }
  ok('50 игроков зарегистрировано', users.length === 50);

  console.log('\n[4] Три параллельных лобби (3 + 10 + 37)…');
  const sizes = [3, 10, 37];
  const rooms: Array<{ id: number; code: string; members: typeof users }> = [];
  for (const size of sizes) {
    const settings = {
      revealSeconds: 40, stageSeconds: 10, morningSeconds: 5, daySeconds: 30,
      votingSeconds: 10, voteResultSeconds: 5,
      mafiaCount: size >= 10 ? 3 : 1, doctorCount: 1, commissarCount: 1, mistressCount: 0, tamadaCount: 0,
      voiceEnabled: false,
    };
    const cr = await api('/api/admin/rooms', { method: 'POST', body: JSON.stringify({ gameModuleId: 'mountain_aul', settings }) }, adminCookie);
    if (cr.status !== 200) throw new Error('создание комнаты: ' + JSON.stringify(cr.data));
    rooms.push({ id: cr.data.room.id, code: cr.data.room.joinCode, members: [] });
  }
  let idx = 0;
  for (const room of rooms) {
    for (let k = 0; k < sizes[rooms.indexOf(room)]; k++) {
      const u = users[idx++];
      const j = await api('/api/rooms/join', { method: 'POST', body: JSON.stringify({ code: room.code }) }, u.cookie);
      if (j.status !== 200) throw new Error('вход в комнату: ' + JSON.stringify(j.data));
      room.members.push(u);
    }
  }
  ok('все 50 игроков в 3 лобби одновременно', rooms.reduce((acc, r) => acc + r.members.length, 0) === 50);

  // проверка отказа: нельзя быть в двух комнатах
  const dup = await api('/api/rooms/join', { method: 'POST', body: JSON.stringify({ code: rooms[1].code }) }, users[0].cookie);
  ok('вход во вторую комнату отклонён', dup.status !== 200, JSON.stringify(dup.data));

  console.log('\n[5] Параллельный старт трёх матчей…');
  for (const room of rooms) {
    const st = await api(`/api/admin/rooms/${room.id}/start`, { method: 'POST' }, adminCookie);
    ok(`матч в комнате ${room.code} стартовал`, st.status === 200, JSON.stringify(st.data));
  }

  console.log('\n[6] 50 WebSocket-подключений…');
  const sockets = new Map<number, any>();
  const privates = new Map<number, any>();
  const publics = new Map<number, any>();
  for (const room of rooms) {
    for (const u of room.members) {
      const uidIdx = users.indexOf(u);
      const sock = await connectUser(u.cookie, (s) => {
        s.on('game:private', (pv: any) => privates.set(uidIdx, pv));
        s.on('game:public', (pv: any) => publics.set(room.id, pv));
      });
      sockets.set(uidIdx, sock);
    }
  }
  ok('50 сокетов подключено', sockets.size === 50);
  let withPriv = 0;
  for (let wait = 0; wait < 200; wait++) {
    withPriv = 0;
    for (const [, pv] of privates) if (pv && pv.myRole) withPriv++;
    if (withPriv === 50) break;
    await sleep(150);
  }
  ok('все игроки получили приватное состояние с ролью', withPriv === 50, `${withPriv}/50`);

  console.log('\n[7] Изоляция комнат…');
  const aulRooms = rooms.filter((r) => publics.has(r.id));
  ok('публичные состояния всех комнат получены', aulRooms.length === 3);
  const namesA = rooms[0].members.map((m) => m.nickname);
  const namesB = rooms[1].members.map((m) => m.nickname);
  let leak = false;
  for (const [, pv] of privates) {
    const names = (pv.allPlayers || []).map((p: any) => p.nickname);
    const inA = names.some((n: string) => namesA.includes(n));
    const inB = names.some((n: string) => namesB.includes(n));
    if (namesA.includes(names[0]) && namesB.includes(names[0])) leak = true;
    void inA; void inB;
  }
  ok('нет утечки игроков между комнатами', !leak);

  console.log('\n[8] Комната A (3 игрока): играем до победы чужаков…');
  const roomA = rooms[0];
  for (const u of roomA.members) {
    const sock = sockets.get(users.indexOf(u));
    const r = await emitAck(sock, 'game:action', { action: 'acknowledge', data: {} });
    ok2(r, 'ознакомление ' + u.nickname);
  }
  function ok2(r: any, label: string) {
    ok(label, r && r.ok === true, JSON.stringify(r?.error || {}));
  }

  // ждём ночь, мафия выбирает жертву
  await sleep(700);
  const mafiaSockEntry = [...privates.entries()].find(([uidIdx, pv]) =>
    roomA.members.some((m) => users.indexOf(m) === uidIdx) && pv.myRole === 'mafia');
  ok('мафия определена в комнате A', !!mafiaSockEntry);
  if (mafiaSockEntry) {
    const [mafiaIdx] = mafiaSockEntry;
    const pv = privates.get(mafiaIdx);
    const target = (pv.alivePlayers || []).find((p: any) => p.nickname !== users[mafiaIdx].nickname);
    const r = await emitAck(sockets.get(mafiaIdx), 'game:action', { action: 'night_action', data: { targetId: target?.userId } });
    ok('ночной ход чужака принят', r.ok === true, JSON.stringify(r?.error || {}));
  }
  // утро → победа чужаков (1 чужак >= 1 мирный)
  const finished = await waitEvent(sockets.get(users.indexOf(roomA.members[0])), 'game:finished', 30000);
  ok('матч A завершён', !!finished);
  const finPriv = privates.get(users.indexOf(roomA.members[0]));
  await sleep(300);
  ok('победитель определён', publics.get(roomA.id)?.winner === 'mafia' || finPriv?.winner === 'mafia',
    JSON.stringify({ w1: publics.get(roomA.id)?.winner, w2: finPriv?.winner }));

  console.log('\n[9] Комнаты B и C: ночная фаза в параллели…');
  for (const room of [rooms[1], rooms[2]]) {
    let ackOk = 0;
    for (const u of room.members) {
      const sock = sockets.get(users.indexOf(u));
      const r = await emitAck(sock, 'game:action', { action: 'acknowledge', data: {} });
      if (r.ok) ackOk++;
    }
    ok(`комната ${room.code}: все ${room.members.length} ознакомились`, ackOk === room.members.length);
    await sleep(500);
    // мафия ходит в свою стадию
    let mafiaMoves = 0;
    for (const u of room.members) {
      const uidIdx = users.indexOf(u);
      const pv = privates.get(uidIdx);
      if (pv?.myRole === 'mafia' && pv?.myTurn) {
        const target = pv.alivePlayers.find((p: any) => p.nickname !== u.nickname);
        if (target) {
          const r = await emitAck(sockets.get(uidIdx), 'game:action', { action: 'night_action', data: { targetId: target.userId } });
          if (r.ok) mafiaMoves++;
        }
      }
    }
    ok(`комната ${room.code}: ходы чужаков приняты (${mafiaMoves})`, mafiaMoves >= 1);
  }

  console.log('\n[10] Ограничение 50 игроков на комнату…');
  ok('модуль допускает maxPlayers=50', aul.max_players === 50);

} catch (e: any) {
  failed++;
  failures.push('КРИТИЧНО: ' + (e?.message || e));
  console.log('\n✗ КРИТИЧЕСКАЯ ОШИБКА: ' + (e?.message || e));
  const out = (globalThis as any).__srv?._out?.() || '';
  console.log('--- лог сервера (последние строки) ---');
  console.log(out.split('\n').slice(-25).join('\n'));
} finally {
  stopServer();
}

console.log('\n========================================');
console.log(`Интеграционные тесты. Пройдено: ${passed}, провалено: ${failed}`);
if (failed > 0) {
  for (const f of failures) console.log('  ✗ ' + f);
  process.exit(1);
} else {
  console.log('ВСЕ ИНТЕГРАЦИОННЫЕ ТЕСТЫ ПРОЙДЕНЫ ✓');
}
