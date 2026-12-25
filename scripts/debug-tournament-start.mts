/** Отладка 500 при старте swiss-турнира после сыгранных матчей */
process.env.DB_PATH = process.env.DB_PATH || '.test-tmp/tdbg/data/adyge.db';
process.env.DATA_DIR = '.test-tmp/tdbg/data';
process.env.GAMES_DIR = 'games';

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require2 = createRequire('/home/z/my-project/adyge/server/package.json');
const { io } = require2('socket.io-client') as any;

const BASE = 'http://127.0.0.1:3215';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function api(path: string, opts: any = {}, cookie?: string) {
  const res = await fetch(BASE + path, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
  });
  return { status: res.status, data: await res.json().catch(() => ({})), setCookie: String((res as any).headers.get('set-cookie') || '').split(';')[0] };
}

function connectUser(cookie: string): Promise<any> {
  return new Promise((resolve, reject) => {
    const sock = io(BASE, { extraHeaders: { Cookie: cookie }, transports: ['websocket', 'polling'], reconnection: false, timeout: 10000 });
    sock.on('connect', () => resolve(sock));
    sock.on('connect_error', (e: any) => reject(new Error(e.message)));
  });
}
function emitAck(sock: any, event: string, payload: any): Promise<any> {
  return new Promise((resolve) => sock.emit(event, payload, (res: any) => resolve(res)));
}

const srv = spawn('/home/z/my-project/adyge/server/node_modules/.bin/tsx', ['src/index.ts'], {
  cwd: '/home/z/my-project/adyge/server',
  env: { ...process.env, PORT: '3215', DATA_DIR: '/home/z/my-project/adyge/.test-tmp/tdbg/data', DB_PATH: '/home/z/my-project/adyge/.test-tmp/tdbg/data/adyge.db', GAMES_DIR: '/home/z/my-project/adyge/games', ADMIN_PIN: '0000' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let log = '';
srv.stdout.on('data', (d) => { log += d; });
srv.stderr.on('data', (d) => { log += d; });

try {
  for (let i = 0; i < 25; i++) { try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch {} await sleep(400); }

  const A = (await api('/api/admin/login', { method: 'POST', body: JSON.stringify({ nickname: 'admin', pin: '0000' }) })).setCookie;
  const users: any[] = [];
  for (let i = 1; i <= 5; i++) {
    const r = await api('/api/auth/register', { method: 'POST', body: JSON.stringify({ nickname: 'Свисс' + i, pin: '1111', deviceId: 'd' + i }) });
    console.log('register', i, r.status, JSON.stringify(r.data).slice(0, 120));
    users.push({ cookie: r.setCookie, id: 0, nickname: 'Свисс' + i });
    const me = await api('/api/me', {}, r.setCookie);
    users[i - 1].id = me.data.user?.id ?? 0;
    if (!users[i - 1].id) console.log('me fail', me.status, JSON.stringify(me.data).slice(0, 120));
  }

  // 1) играем РЕАЛЬНЫЙ матч (5 игроков), чтобы у всех появились profile_stats
  const settings = { revealSeconds: 10, stageSeconds: 10, morningSeconds: 5, daySeconds: 30, votingSeconds: 10, voteResultSeconds: 5, mafiaCount: 1, speechesEnabled: false, allowAbstain: false };
  const cr = await api('/api/admin/rooms', { method: 'POST', body: JSON.stringify({ gameModuleId: 'mountain_aul', settings }) }, A);
  console.log('create room:', cr.status, JSON.stringify(cr.data).slice(0, 200));
  const room = cr.data.room;
  for (const u of users) await api('/api/rooms/join', { method: 'POST', body: JSON.stringify({ code: room.joinCode }) }, u.cookie);
  await api(`/api/admin/rooms/${room.id}/start`, { method: 'POST' }, A);
  const socks = [];
  for (let i = 0; i < users.length; i++) {
    const s = await connectUser(users[i].cookie);
    socks.push({ s, i });
  }
  const privs: any[] = [];
  socks.forEach(({ s, i }) => s.on('game:private', (pv: any) => { privs[i] = pv; }));
  await sleep(800);
  for (const { s } of socks) await emitAck(s, 'game:action', { action: 'acknowledge', data: {} });
  let phase = '';
  for (let w = 0; w < 40 && phase !== 'night'; w++) { await sleep(300); phase = (privs[0]?.phase) || ''; }
  const mafiaI = privs.findIndex((p) => p?.myRole === 'mafia');
  const victimI = privs.findIndex((p, i) => i !== mafiaI && p?.myRole !== 'mafia');
  await emitAck(socks[mafiaI].s, 'game:action', { action: 'night_action', data: { targetId: users[victimI].id } });
  for (let w = 0; w < 60 && phase !== 'day'; w++) { await sleep(300); phase = (privs[0]?.phase) || ''; }
  // голосуем за мафию
  const alive = [0, 1, 2, 3, 4].filter((i) => i !== victimI && i !== mafiaI);
  for (const i of alive) await emitAck(socks[i].s, 'game:action', { action: 'vote', data: { targetId: users[mafiaI].id } });
  await emitAck(socks[mafiaI].s, 'game:action', { action: 'vote', data: { targetId: users[alive[0]].id } });
  for (let w = 0; w < 80 && phase !== 'results'; w++) { await sleep(300); phase = (privs[0]?.phase) || ''; }
  console.log('матч завершён, phase =', phase);

  const Database = require2('better-sqlite3');
  const db = new Database('.test-tmp/tdbg/data/adyge.db');
  console.log('profile_stats:', db.prepare('SELECT user_id, game_module_id FROM profile_stats').all());
  console.log('profile_stats dupes:', db.prepare('SELECT user_id, COUNT(*) c FROM profile_stats GROUP BY user_id HAVING c > 1').all());

  // 2) создаём турнир со всеми 5 и стартуем
  const TID = (await api('/api/admin/tournaments', { method: 'POST', body: JSON.stringify({ name: 'Свисс-отладка', gameModuleId: 'mountain_aul', roundsPlanned: 2, format: 'swiss' }) }, A)).data.id;
  for (const u of users) {
    const r = await api(`/api/admin/tournaments/${TID}/participants`, { method: 'POST', body: JSON.stringify({ userId: u.id }) }, A);
    if (r.status !== 200) console.log('addParticipant FAIL', u.nickname, JSON.stringify(r.data));
  }
  const tp = db.prepare('SELECT user_id, COUNT(*) c FROM tournament_participants WHERE tournament_id=? GROUP BY user_id HAVING c>1').all(TID);
  console.log('participants dupes:', tp);
  const st = await api(`/api/admin/tournaments/${TID}/start`, { method: 'POST' }, A);
  console.log('START:', st.status, JSON.stringify(st.data));
  const details = await api(`/api/tournaments/${TID}`, {}, users[0].cookie);
  console.log('rounds:', JSON.stringify(details.data.tournament?.rounds?.length), 'tables:', JSON.stringify(details.data.tournament?.rounds?.[0]?.tables?.length));
  if (st.status >= 400) {
    console.log('--- STACK ---');
    console.log(log.split('\n').filter((l) => l.includes('at ') || l.includes('Error')).slice(-15).join('\n'));
  }
} catch (e: any) {
  console.error('ERR', e.message);
} finally {
  srv.kill('SIGTERM');
  process.exit(0);
}
