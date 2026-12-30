/**
 * Драйвер визуального теста шахмат (скриншоты телефона, ТВ, админки).
 *
 * Обычная партия:
 *   npx tsx scripts/chess-qa-driver.mts [--steps 16] [--delay 900] [--base 10] [--inc 5] [--variant standard|960]
 * Турнир на вылет (4 игрока, тай-брейк судейским решением «ничья» на столе 1):
 *   npx tsx scripts/chess-qa-driver.mts --tournament
 *
 * Драйвер сам регистрирует игроков, создаёт комнату/турнир через админ-API,
 * подключается сокетами и разыгрывает дебют по сценарию (или случайными ходами).
 * После последнего хода держит сокеты открытыми — в это время делайте скриншоты.
 * Переменные окружения: BASE (http://127.0.0.1:3000), ADMIN_NICKNAME, ADMIN_PIN.
 */
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { io } = require('../clients/tv/node_modules/socket.io-client') as typeof import('socket.io-client');

const BASE = process.env.BASE || 'http://127.0.0.1:3000';
const ADMIN_NICK = process.env.ADMIN_NICKNAME || 'admin';
const ADMIN_PIN = process.env.ADMIN_PIN || '0000';

const argv = process.argv.slice(2);
const flag = (name: string, def: string) => {
  const i = argv.indexOf('--' + name);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : def;
};
const has = (name: string) => argv.includes('--' + name);

const STEPS = Number(flag('steps', '16'));
const DELAY = Number(flag('delay', '900'));
const BASE_MIN = Number(flag('base', '10'));
const INC = Number(flag('inc', '5'));
const VARIANT = flag('variant', 'standard');
const TOURNAMENT = has('tournament');
const RANDOM = has('random');

const jars = new Map<string, string>();
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

async function api(name: string, path: string, opts: any = {}) {
  const headers: any = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  const ck = jars.get(name);
  if (ck) headers.Cookie = ck;
  const res = await fetch(BASE + path, { ...opts, headers });
  const sc = res.headers.getSetCookie?.() || [];
  if (sc.length) jars.set(name, sc.map(c => c.split(';')[0]).join('; '));
  const text = await res.text();
  let data: any; try { data = JSON.parse(text); } catch { data = text; }
  if (!res.ok) throw new Error(`${path}: ${res.status} ${text.slice(0, 200)}`);
  return data;
}

function sq(name: string): number {
  const f = name.charCodeAt(0) - 97;
  const r = Number(name[1]) - 1;
  return r * 8 + f;
}

/** Итальянская партия: тихое начало, рокировки, размен слона на e6 (взятие) */
const ITALIAN = [
  'e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'f8c5', 'e1g1', 'g8f6',
  'd2d3', 'e8g8', 'a2a4', 'a7a6', 'c2c3', 'c5a7', 'f1e1', 'd7d6',
  'h2h3', 'h7h6', 'b1d2', 'c8e6', 'c4e6', 'f7e6', 'd2f1', 'd8d7',
  'e1e2', 'f8e8', 'f1e3', 'a7b8', 'd1c2', 'e6e5', 'c2c1', 'e8e6',
];

const NAMES = ['Аслан', 'Марина', 'Тимур', 'Динара'];

async function main() {
  await api('admin', '/api/admin/login', { method: 'POST', body: JSON.stringify({ nickname: ADMIN_NICK, pin: ADMIN_PIN }) });
  const me = new Map<string, number>();
  for (const n of NAMES) {
    try { await api(n, '/api/auth/register', { method: 'POST', body: JSON.stringify({ nickname: n, pin: '1234', deviceId: 'qa-chess-' + n }) }); } catch {}
    const r = await api(n, '/api/auth/login', { method: 'POST', body: JSON.stringify({ nickname: n, pin: '1234', deviceId: 'qa-chess-' + n }) });
    me.set(n, r?.user?.userId ?? r?.userId);
    await api(n, '/api/rooms/leave', { method: 'POST', body: '{}' }).catch(() => {});
  }
  const ids = [...me.values()];
  console.log('[chess-qa] users:', NAMES.map((n, i) => `${n}=#${ids[i]}`).join(' '));

  let rooms: Array<{ id: number; code: string }> = [];
  if (TOURNAMENT) {
    const t = await api('admin', '/api/admin/tournaments', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Вечерний блиц · QA', gameModuleId: 'chess', roundsPlanned: 3, format: 'single_elim',
        settings: { baseMinutes: 3, incrementSeconds: 2, tiebreak: true, autoAdvance: true },
      }),
    });
    for (const uid of ids) await api('admin', `/api/admin/tournaments/${t.id}/participants`, { method: 'POST', body: JSON.stringify({ userId: uid }) });
    await api('admin', `/api/admin/tournaments/${t.id}/start`, { method: 'POST' });
    const d = await api('admin', `/api/admin/tournaments/${t.id}`);
    rooms = d.tournament.rounds.flatMap((r: any) => r.tables.map((tb: any) => ({ id: tb.roomId, code: tb.joinCode })));
    console.log('[chess-qa] tournament', t.id, 'tables:', rooms.map(r => `${r.id}/${r.code}`).join(' '));
    // Первый стол — на ТВ (для обзора досок и скриншотов)
    if (rooms[0]) await api('admin', `/api/admin/rooms/${rooms[0].id}/active`, { method: 'POST' }).catch(() => {});
    const first = d.tournament.rounds[0].tables[0];
    // Стол 1: судейское решение «ничья» → должен начаться тай-брейк (Армагеддон)
    setTimeout(async () => {
      try {
        await api('admin', `/api/admin/tournaments/${t.id}/tables/${first.id}/result`, { method: 'POST', body: JSON.stringify({ draw: true }) });
        const d2 = await api('admin', `/api/admin/tournaments/${t.id}`);
        const tb = d2.tournament.rounds[0].tables[0];
        console.log('[chess-qa] tiebreak table:', tb.id, 'rematch', tb.rematchCount, 'tiebreak', tb.tiebreak, 'room', tb.roomId, 'white', tb.whiteUserId);
      } catch (e) { console.log('[chess-qa] adjudicate failed:', (e as Error).message); }
    }, 6000);
  } else {
    const created = await api('admin', '/api/admin/rooms', {
      method: 'POST',
      body: JSON.stringify({ gameModuleId: 'chess', settings: { baseMinutes: BASE_MIN, incrementSeconds: INC, variant: VARIANT } }),
    });
    rooms = [{ id: created.room.id, code: created.room.joinCode }];
    await api('admin', `/api/admin/rooms/${created.room.id}/active`, { method: 'POST' });
    for (const n of NAMES.slice(0, 2)) await api(n, '/api/rooms/join', { method: 'POST', body: JSON.stringify({ code: created.room.joinCode }) });
    await api('admin', `/api/admin/rooms/${created.room.id}/start`, { method: 'POST' });
    console.log('[chess-qa] room', created.room.id, 'code', created.room.joinCode, 'started');
  }

  // Сокеты игроков: ходят по сценарию (обычная партия) или случайно (турнир)
  const scriptIdx = { n: 0 };
  const lastPlayed = new Map<number, number>();
  const sockets: any[] = [];
  for (const n of NAMES) {
    if (!TOURNAMENT && NAMES.indexOf(n) > 1) break;
    const s: any = io(BASE, { withCredentials: true, transports: ['polling', 'websocket'], extraHeaders: { Cookie: jars.get(n) } });
    s.nick = n; sockets.push(s);
    s.on('game:private', (p: any) => {
      if (!p || p.game !== 'chess') return;
      if (p.isMyTurn && !p.status) {
        const uid = me.get(n)!;
        const now = Date.now();
        if (now - (lastPlayed.get(uid) || 0) < 350) return; // анти-дубль
        lastPlayed.set(uid, now);
        const play = (from: number, to: number, promotion?: string) => {
          s.emit('game:action', { action: 'move', data: promotion ? { from, to, promotion } : { from, to } }, (r: any) => {
            if (!r?.ok) console.log('[chess-qa]', n, 'move rejected:', r?.error?.message);
          });
        };
        if (TOURNAMENT || RANDOM) {
          const ms = p.legalMoves || [];
          if (!ms.length) return;
          const m = ms[Math.floor(Math.random() * ms.length)];
          play(m.from, m.to, m.promotions ? m.promotions[0] : undefined);
        } else {
          const i = scriptIdx.n++;
          if (i >= Math.min(STEPS, ITALIAN.length)) return;
          const mv = ITALIAN[i];
          setTimeout(() => play(sq(mv.slice(0, 2)), sq(mv.slice(2, 4))), DELAY);
        }
      }
    });
    s.on('game:event', (ev: any) => {
      if (['check', 'checkmate', 'draw', 'resign', 'timeout', 'finished', 'error'].includes(ev?.type)) {
        console.log('[chess-qa]', n, 'event:', ev.type, JSON.stringify(ev.data || {}).slice(0, 120));
      }
    });
  }
  console.log('[chess-qa] sockets connected, playing… (Ctrl+C to stop)');
}

main().catch(e => { console.error('[chess-qa] failed:', e.message); process.exit(1); });
