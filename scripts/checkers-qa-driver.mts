/**
 * Драйвер визуального теста шашек (скриншоты телефона, ТВ, админки).
 *
 * Обычная партия (2 игрока, случайные ходы):
 *   npx tsx scripts/checkers-qa-driver.mts [--base 10] [--inc 5] [--steps 40] [--delay 900] [--setup midgame|kings|capture]
 * Турнир на вылет (4 игрока, 2 стола, стол 1 — на ТВ):
 *   npx tsx scripts/checkers-qa-driver.mts --tournament
 * Обычная партия, где один игрок ходит вручную с телефона (драйвер играет только за соперника):
 *   npx tsx scripts/checkers-qa-driver.mts --manual Марина
 *
 * Драйвер сам регистрирует игроков, создаёт комнату/турнир через админ-API,
 * подключается сокетами и играет случайными легальными ходами (взятия — по правилу большинства,
 * путь взятия берётся из legalMoves). После последнего хода держит сокеты открытыми —
 * в это время делайте скриншоты. Переменные окружения: BASE (http://127.0.0.1:3000), ADMIN_NICKNAME, ADMIN_PIN.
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

const STEPS = Number(flag('steps', '40'));
const DELAY = Number(flag('delay', '900'));
const BASE_MIN = Number(flag('base', '10'));
const INC = Number(flag('inc', '5'));
const TOURNAMENT = has('tournament');
/** этот игрок не ходит сам — его ходы делают руками на телефоне */
const MANUAL = flag('manual', '');
/** midgame — много взятий и дамки; kings — только дамки (баннер «15 ходов дамками» ближе); capture — первая же позиция со взятием */
const SETUP = flag('setup', 'midgame');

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

const NAMES = ['Аслан', 'Марина', 'Тимур', 'Динара'];

async function main() {
  await api('admin', '/api/admin/login', { method: 'POST', body: JSON.stringify({ nickname: ADMIN_NICK, pin: ADMIN_PIN }) });
  const me = new Map<string, number>();
  for (const n of NAMES) {
    try { await api(n, '/api/auth/register', { method: 'POST', body: JSON.stringify({ nickname: n, pin: '1234', deviceId: 'qa-checkers-' + n }) }); } catch {}
    const r = await api(n, '/api/auth/login', { method: 'POST', body: JSON.stringify({ nickname: n, pin: '1234', deviceId: 'qa-checkers-' + n }) });
    me.set(n, r?.user?.userId ?? r?.userId);
    await api(n, '/api/rooms/leave', { method: 'POST', body: '{}' }).catch(() => {});
  }
  const ids = [...me.values()];
  console.log('[checkers-qa] users:', NAMES.map((n, i) => `${n}=#${ids[i]}`).join(' '));

  let rooms: Array<{ id: number; code: string }> = [];
  if (TOURNAMENT) {
    const t = await api('admin', '/api/admin/tournaments', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Шашечный вечер · QA', gameModuleId: 'checkers', roundsPlanned: 2, format: 'single_elim',
        settings: { baseMinutes: 5, incrementSeconds: 3, tiebreak: true, autoAdvance: true },
      }),
    });
    for (const uid of ids) await api('admin', `/api/admin/tournaments/${t.id}/participants`, { method: 'POST', body: JSON.stringify({ userId: uid }) });
    await api('admin', `/api/admin/tournaments/${t.id}/start`, { method: 'POST' });
    const d = await api('admin', `/api/admin/tournaments/${t.id}`);
    rooms = d.tournament.rounds.flatMap((r: any) => r.tables.map((tb: any) => ({ id: tb.roomId, code: tb.joinCode })));
    console.log('[checkers-qa] tournament', t.id, 'tables:', rooms.map(r => `${r.id}/${r.code}`).join(' '));
    if (rooms[0]) await api('admin', `/api/admin/rooms/${rooms[0].id}/active`, { method: 'POST' }).catch(() => {});
  } else {
    const created = await api('admin', '/api/admin/rooms', {
      method: 'POST',
      body: JSON.stringify({ gameModuleId: 'checkers', settings: { baseMinutes: BASE_MIN, incrementSeconds: INC } }),
    });
    rooms = [{ id: created.room.id, code: created.room.joinCode }];
    await api('admin', `/api/admin/rooms/${created.room.id}/active`, { method: 'POST' });
    for (const n of NAMES.slice(0, 2)) await api(n, '/api/rooms/join', { method: 'POST', body: JSON.stringify({ code: created.room.joinCode }) });
    await api('admin', `/api/admin/rooms/${created.room.id}/start`, { method: 'POST' });
    console.log('[checkers-qa] room', created.room.id, 'code', created.room.joinCode, 'started');
  }

  // Сокеты игроков: играют случайно, пока не исчерпан лимит ходов (комната) — турнирные партии идут до конца
  const played = { n: 0 };
  const lastPlayed = new Map<number, number>();
  const sockets: any[] = [];
  for (const n of NAMES) {
    if (!TOURNAMENT && NAMES.indexOf(n) > 1) break;
    const s: any = io(BASE, { withCredentials: true, transports: ['polling', 'websocket'], extraHeaders: { Cookie: jars.get(n) } });
    s.nick = n; sockets.push(s);
    s.on('game:private', (p: any) => {
      if (!p || p.game !== 'checkers') return;
      if (p.isMyTurn) {
        if (n === MANUAL) return;
        const uid = me.get(n)!;
        const now = Date.now();
        if (now - (lastPlayed.get(uid) || 0) < 350) return; // анти-дубль
        lastPlayed.set(uid, now);
        const ms: Array<{ from: number; to: number; path: number[]; capture: boolean }> = p.legalMoves || [];
        if (!ms.length) return;
        if (!TOURNAMENT && played.n >= STEPS) return;
        // предпочитаем взятие — так на доске быстро появляются дамки и баннеры
        const caps = ms.filter(m => m.capture);
        const m = caps.length && Math.random() < 0.8 ? caps[Math.floor(Math.random() * caps.length)] : ms[Math.floor(Math.random() * ms.length)];
        played.n += 1;
        setTimeout(() => {
          s.emit('game:action', { action: 'move', data: { from: m.from, to: m.to, path: m.path } }, (r: any) => {
            if (!r?.ok) console.log('[checkers-qa]', n, 'move rejected:', r?.error?.message);
          });
        }, DELAY);
      }
    });
    s.on('game:event', (ev: any) => {
      if (['promotion', 'draw', 'resign', 'timeout', 'finished', 'error'].includes(ev?.type) || (ev?.type === 'move' && ev.data?.captured >= 2)) {
        console.log('[checkers-qa]', n, 'event:', ev.type, JSON.stringify(ev.data || {}).slice(0, 120));
      }
    });
  }
  console.log(`[checkers-qa] sockets connected, playing (${TOURNAMENT ? 'tournament' : `steps ${STEPS}`})… (Ctrl+C to stop)`);
}

main().catch(e => { console.error('[checkers-qa] failed:', e.message); process.exit(1); });
