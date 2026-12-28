// E2E: ставки наблюдателей (проценты падают с каждой ночью) + награды партии + MVP по алгоритмам + реванш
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
function wsConnect(cookie: string, onSocket?: (s: Socket) => void): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const s = io(BASE, { withCredentials: true, transports: ['polling'], extraHeaders: { Cookie: cookie } });
    // Важно: слушатели навешиваем ДО разрешения промиса — иначе теряем
    // события, которые сервер шлёт сразу при подключении (game:private и т.п.)
    if (onSocket) onSocket(s);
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
function emit(s: Socket, event: string, payload: any): Promise<any> {
  return new Promise((resolve, reject) => {
    s.emit(event, payload, (r: any) => r?.ok ? resolve(r) : reject(new Error(JSON.stringify(r?.error))));
    setTimeout(() => reject(new Error('emit timeout ' + event)), 8000);
  });
}
function setCookie(raw: string): void {
  cookieJar = {};
  for (const pair of raw.split('; ')) {
    const i = pair.indexOf('=');
    cookieJar[pair.slice(0, i)] = pair.slice(i + 1);
  }
}

import { createRequire } from 'node:module';
const require2 = createRequire('/home/z/my-project/adyge/server/package.json');
const Database = require2('better-sqlite3');

function cleanupTestUsers(): void {
  const dbPath = process.env.DB_PATH || '/home/z/my-project/adyge/data/adyge.db';
  const db = new Database(dbPath);
  db.pragma('foreign_keys = OFF');
  const users = db.prepare("SELECT id FROM users WHERE nickname LIKE 'БТ%'").all();
  for (const u of users) {
    db.prepare('DELETE FROM match_bets WHERE user_id=?').run(u.id);
    db.prepare('DELETE FROM match_awards WHERE user_id=?').run(u.id);
    for (const t of ['device_accounts','user_achievements','transactions','wallets','room_players','match_players','user_sessions','users']) {
      try { db.prepare('DELETE FROM ' + t + ' WHERE user_id=?').run(u.id); } catch {}
    }
  }
  db.prepare("UPDATE rooms SET status='closed', is_active=0 WHERE status IN ('lobby','playing','finished')").run();
  db.pragma('foreign_keys = ON');
  db.close();
}

async function main() {
  cleanupTestUsers();
  await api('/api/admin/login', { method: 'POST', body: JSON.stringify({ nickname: 'admin', pin: '4321' }) });
  const adminCk = cookieHeader();

  const players: Array<{ nick: string; cookie: string; id: number }> = [];
  for (let i = 1; i <= 6; i++) {
    const nick = `БТ${i}`;
    cookieJar = {};
    try {
      await api('/api/auth/register', { method: 'POST', body: JSON.stringify({ nickname: nick, pin: '1234', deviceId: 'dev-bt-' + i }) });
    } catch {
      await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ nickname: nick, pin: '1234', deviceId: 'dev-bt-' + i }) });
    }
    const me = await api('/api/me');
    players.push({ nick, cookie: cookieHeader(), id: me.user.id });
  }

  // Стартовый капитал для ставок
  setCookie(adminCk);
  for (const p of players) {
    await api(`/api/admin/users/${p.id}/currency`, { method: 'POST', body: JSON.stringify({ amount: 100, reason: 'test seed' }) });
  }
  setCookie(adminCk);
  const created = await api('/api/admin/rooms', {
    method: 'POST',
    body: JSON.stringify({
      gameModuleId: 'mountain_aul',
      settings: {
        mafiaCount: 1, mistressCount: 0, tamadaCount: 0, doctorCount: 0, commissarCount: 0,
        speechesEnabled: false, revealSeconds: 10, morningSeconds: 5, daySeconds: 30, voteResultSeconds: 5,
      },
    }),
  });
  const room = created.room;

  for (const p of players) {
    setCookie(p.cookie);
    await api('/api/rooms/join', { method: 'POST', body: JSON.stringify({ code: room.joinCode }) });
  }

  const events: any[] = [];
  const tv = await wsConnect(adminCk);
  tv.on('match:awards', (d: any) => events.push({ ev: 'match:awards', d }));
  tv.on('match:mvp-result', (d: any) => events.push({ ev: 'match:mvp-result', d }));
  tv.on('bet:placed', (d: any) => events.push({ ev: 'bet:placed', d }));
  tv.on('bet:settled', (d: any) => events.push({ ev: 'bet:settled', d }));
  tv.on('room:rematch', (d: any) => events.push({ ev: 'room:rematch', d }));
  tv.on('room:state', (st: any) => events.push({ ev: 'room:state:' + st.status, status: st.status }));
  tv.emit('tv:subscribe', { roomId: room.id });

  setCookie(adminCk);
  await api(`/api/admin/rooms/${room.id}/active`, { method: 'POST', body: JSON.stringify({ active: true }) });
  const startRes = await api(`/api/admin/rooms/${room.id}/start`, { method: 'POST' });
  console.log('start:', JSON.stringify(startRes));

  const socks: Socket[] = [];
  const privs: Record<number, any> = {};
  for (let i = 0; i < players.length; i++) {
    const p = players[i];
    const s = await wsConnect(p.cookie, (sock) => {
      sock.on('game:private', (gp: any) => { privs[p.id] = gp; });
    });
    socks.push(s);
  }
  await new Promise(r => setTimeout(r, 1500));
  console.log('privs:', JSON.stringify(Object.keys(privs).map(k => ({ uid: k, role: privs[Number(k)]?.myRole, phase: privs[Number(k)]?.phase }))));

  const mafiaPlayer = players.find(p => privs[p.id]?.myRole === 'mafia');
  if (!mafiaPlayer) {
    console.log('DEBUG events so far:', JSON.stringify(events.slice(0, 30)));
    throw new Error('роли не получены — privs пусты');
  }
  const mafiaId = mafiaPlayer.id;
  console.log('mafia:', mafiaId);
  const S = (id: number) => socks[players.findIndex(p => p.id === id)];

  for (const p of players) await action(S(p.id), { action: 'acknowledge' }).catch(() => {});
  await new Promise(r => setTimeout(r, 800));

  // Ночь 1: чужак убивает первого мирного (лекаря нет — жертва умирает)
  const victim = players.find(p => privs[p.id]?.myRole !== 'mafia')!.id;
  await action(S(mafiaId), { action: 'night_action', data: { targetId: victim } });
  await new Promise(r => setTimeout(r, 1500));

  // Жертва мертва — делает ставку на чужаков (ночь 1: максимальный процент)
  const betRes = await emit(S(victim), 'bet:place', { prediction: 'mafia', stake: 25 });
  console.log('BET OK:', betRes.bet.prediction, betRes.bet.stake, 'день', betRes.bet.dayNumber, 'pct', betRes.bet.payoutPct);
  if (betRes.bet.payoutPct !== 160) throw new Error(`ночь 1 должна давать 160%, получено ${betRes.bet.payoutPct}`);

  // Живой игрок ставить не может
  let aliveRejected = false;
  try {
    const alivePlayer = players.find(p => p.id !== victim && p.id !== mafiaId)!;
    await emit(S(alivePlayer.id), 'bet:place', { prediction: 'town', stake: 25 });
  } catch (e: any) {
    aliveRejected = /выбывший/i.test(e.message);
  }
  console.log('alive player rejected:', aliveRejected);

  // Ждём фазы голосования (день 30с), потом голосуем против чужака
  for (let i = 0; i < 45; i++) {
    await new Promise(r => setTimeout(r, 1000));
    const phases = Object.values(privs).map((p: any) => p?.phase);
    if (phases.includes('voting')) break;
  }
  for (const p of players) {
    const target = p.id === mafiaId ? players.find(x => x.id !== mafiaId && x.id !== victim)!.id : mafiaId;
    await action(S(p.id), { action: 'vote', data: { targetId: target } }).catch(e => console.log('vote warn', e.message));
  }

  // Ждём награды (матч завершается на тике после фазы итогов голосования)
  let awardsEv: any = null;
  for (let i = 0; i < 20; i++) {
    await new Promise(r => setTimeout(r, 1000));
    awardsEv = events.find(e => e.ev === 'match:awards');
    if (awardsEv) break;
  }
  console.log('match:awards payload:', JSON.stringify(awardsEv?.d)?.slice(0, 600));

  // MVP теперь вычисляется алгоритмами — приходит сразу в match:mvp-result
  await new Promise(r => setTimeout(r, 2500));
  const mvpEv = events.find(e => e.ev === 'match:mvp-result');
  console.log('MVP RESULT:', JSON.stringify(mvpEv?.d));
  if (!mvpEv?.d?.mvp?.nickname) throw new Error('MVP не вычислен алгоритмом');

  // ===== Реванш: игрок жмёт кнопку, комната возвращается в лобби =====
  const anyPlayerSock = socks[0];
  const rematchRes = await new Promise<any>((resolve) => {
    anyPlayerSock.emit('room:rematch', {}, (r: any) => resolve(r));
    setTimeout(() => resolve({ ok: false, error: { message: 'timeout' } }), 8000);
  });
  console.log('REMATCH:', JSON.stringify(rematchRes));
  if (!rematchRes.ok) throw new Error('Реванш не сработал: ' + JSON.stringify(rematchRes.error));
  const lobbyEv = events.find(e => e.ev === 'room:state:lobby');
  if (!lobbyEv) throw new Error('room:state lobby не пришёл после реванша');
  console.log('REMATCH OK — комната вернулась в лобби');

  await new Promise(r => setTimeout(r, 1000));

  const db = new Database(process.env.DB_PATH || '/home/z/my-project/adyge/data/adyge.db');
  const mvp = db.prepare("SELECT * FROM match_awards WHERE type='mvp' ORDER BY id DESC LIMIT 1").get();
  console.log('MVP DB row:', mvp);
  const bets = db.prepare('SELECT * FROM match_bets ORDER BY id DESC LIMIT 3').all();
  console.log('BETS DB:', bets);
  db.close();

  const names = events.map(e => e.ev);
  console.log('EVENTS SEEN:', JSON.stringify(names));
  console.log('AWARDS EV:', JSON.stringify(events.find(e => e.ev === 'match:awards') && events.find(e => e.ev === 'match:awards')!.d)?.slice(0, 600));
  const settled = events.find(e => e.ev === 'bet:settled');
  console.log('BET SETTLED:', JSON.stringify(settled?.d));

  tv.disconnect();
  socks.forEach(s => s.disconnect());
  process.exit(0);
}

main().catch(e => { console.error('E2E FAIL:', e); process.exit(1); });
