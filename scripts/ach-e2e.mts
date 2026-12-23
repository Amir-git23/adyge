// End-to-end: матч «аула» через REST+WS, разблокировка достижения и ТВ-броадкаст
import { io, type Socket } from 'socket.io-client';

const BASE = 'http://localhost:3000';

let cookieJar: Record<string, string> = {};
function cookieHeader(): string {
  return Object.entries(cookieJar).map(([k, v]) => `${k}=${v}`).join('; ');
}
function absorbCookies(res: any): void {
  const raw = res.headers.getSetCookie?.() || [];
  for (const c of raw) {
    const [pair] = c.split(';');
    const idx = pair.indexOf('=');
    cookieJar[pair.slice(0, idx)] = pair.slice(idx + 1);
  }
}

async function api(path: string, opts: RequestInit = {}): Promise<any> {
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(), ...(opts.headers || {}) },
  });
  absorbCookies(res);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${path}: ${res.status} ${JSON.stringify(data)}`);
  return data;
}

function wsConnect(cookie: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const s = io(BASE, { withCredentials: true, transports: ['polling'], extraHeaders: { Cookie: cookie } });
    s.on('connect', () => resolve(s));
    s.on('connect_error', reject);
    setTimeout(() => reject(new Error('ws timeout')), 8000);
  });
}

function action(s: Socket, payload: { action: string; data?: any }): Promise<any> {
  return new Promise((resolve, reject) => {
    s.emit('game:action', payload, (r: any) => r?.ok ? resolve(r) : reject(new Error(JSON.stringify(r?.error))));
    setTimeout(() => reject(new Error('action timeout')), 8000);
  });
}

function setCookie(raw: string): void {
  cookieJar = {};
  for (const pair of raw.split('; ')) {
    const i = pair.indexOf('=');
    cookieJar[pair.slice(0, i)] = pair.slice(i + 1);
  }
}

async function waitFinished(tv: Socket, ms: number): Promise<boolean> {
  return new Promise(resolve => {
    let done = false;
    tv.once('game:finished', () => { done = true; resolve(true); });
    setTimeout(() => resolve(done), ms);
  });
}

import { createRequire } from 'node:module';
const require2 = createRequire('/home/z/my-project/adyge/server/package.json');
const Database = require2('better-sqlite3');

function cleanupTestUsers(): void {
  const db = new Database('/home/z/my-project/adyge/data/adyge.db');
  db.pragma('foreign_keys = OFF');
  const users = db.prepare("SELECT id FROM users WHERE nickname LIKE 'Э2Э%'").all();
  for (const u of users) {
    for (const t of ['device_accounts','user_achievements','transactions','wallets','room_players','match_players','user_sessions','users']) {
      try { db.prepare('DELETE FROM ' + t + ' WHERE user_id=?').run(u.id); } catch {}
    }
  }
  db.prepare("DELETE FROM rooms WHERE join_code IN (SELECT join_code FROM rooms WHERE status IN ('lobby','playing'))").run();
  db.prepare("DELETE FROM rooms WHERE status IN ('lobby','playing')").run();
  db.prepare("UPDATE rooms SET status='closed', is_active=0 WHERE status IN ('lobby','playing','finished')").run();
  db.pragma('foreign_keys = ON');
  db.close();
}

async function main() {
  cleanupTestUsers();
  // админ
  await api('/api/admin/login', { method: 'POST', body: JSON.stringify({ nickname: 'admin', pin: '4321' }) });
  const adminCk = cookieHeader();

  // 8 игроков
  const players: Array<{ nick: string; cookie: string; id: number }> = [];
  for (let i = 1; i <= 8; i++) {
    const nick = `Э2Э${i}`;
    cookieJar = {};
    try {
      await api('/api/auth/register', { method: 'POST', body: JSON.stringify({ nickname: nick, pin: '1234', deviceId: 'dev-e2e-' + i }) });
    } catch {
      await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ nickname: nick, pin: '1234', deviceId: 'dev-e2e-' + i }) });
    }
    const me = await api('/api/me');
    players.push({ nick, cookie: cookieHeader(), id: me.user.id });
  }

  // комната с короткими таймерами
  cookieJar = {}; setCookie(adminCk);
  const created = await api('/api/admin/rooms', {
    method: 'POST',
    body: JSON.stringify({
      gameModuleId: 'mountain_aul',
      settings: {
        mafiaCount: 1, mistressCount: 0, tamadaCount: 0,
        speechesEnabled: false, doctorCount: 1, commissarCount: 1,
        revealSeconds: 10, morningSeconds: 5, daySeconds: 30, voteResultSeconds: 5,
      },
    }),
  });
  const room = created.room;
  console.log('room', room.id, room.joinCode);

  for (const p of players) {
    setCookie(p.cookie);
    await api('/api/rooms/join', { method: 'POST', body: JSON.stringify({ code: room.joinCode }) });
  }

  // ТВ-сокет
  const tvEvents: any[] = [];
  const tv = await wsConnect(adminCk);
  tv.on('achievement:unlocked', (a: any) => tvEvents.push(a));
  tv.emit('tv:subscribe', { roomId: room.id });

  // старт
  setCookie(adminCk);
  await api(`/api/admin/rooms/${room.id}/active`, { method: 'POST', body: JSON.stringify({ active: true }) });
  await api(`/api/admin/rooms/${room.id}/start`, { method: 'POST' });

  // WS игроков
  const socks: Socket[] = [];
  for (const p of players) socks.push(await wsConnect(p.cookie));

  const privs: Record<number, any> = {};
  for (let i = 0; i < 8; i++) {
    const uid = players[i].id;
    socks[i].on('game:private', (gp: any) => { privs[uid] = gp; });
  }
  await new Promise(r => setTimeout(r, 800));

  const findRole = (role: string) => {
    for (const p of players) if (privs[p.id]?.myRole === role) return p.id;
    return null;
  };

  // ознакомление
  for (let i = 1; i <= 8; i++) {
    await action(socks[i - 1], { action: 'acknowledge' }).catch(e => console.log('ack warn', i, e.message));
  }
  await new Promise(r => setTimeout(r, 800));

  const mafiaId = findRole('mafia');
  const doctorId = findRole('doctor');
  const commissarId = findRole('commissar');
  if (!mafiaId || !doctorId || !commissarId) throw new Error(`роли не найдены: ${JSON.stringify(Object.values(privs).map(p => p?.myRole))}`);
  console.log('roles: mafia', mafiaId, 'doctor', doctorId, 'commissar', commissarId);

  const S = (id: number) => socks[players.findIndex(p => p.id === id)];
  // Ночь 1: чужак бьёт uid5, лекарь лечит uid5, следопыт проверяет чужака
  const victim = players.find(p => privs[p.id]?.myRole !== 'mafia')!.id;
  await action(S(mafiaId), { action: 'night_action', data: { targetId: victim } });
  await action(S(doctorId), { action: 'night_action', data: { targetId: victim } });
  await action(S(commissarId), { action: 'night_action', data: { targetId: mafiaId } });

  // ждём день и голосуем против чужака
  const finished = await waitFinished(tv, 60000);
  if (!finished) {
    // голосуем в течение дня
    for (const p of players) {
      const target = p.id === mafiaId ? victim : mafiaId;
      await action(S(p.id), { action: 'vote', data: { targetId: target } }).catch(e => console.log('vote warn', p.id, e.message));
    }
    await waitFinished(tv, 20000);
  }

  console.log('TV achievement events:', JSON.stringify(tvEvents, null, 1));
  tv.disconnect();
  socks.forEach(s => s.disconnect());
  process.exit(0);
}

main().catch(e => { console.error('E2E FAIL:', e); process.exit(1); });
