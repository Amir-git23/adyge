// Прогон матча для скриншотов запроса 23: 6 игроков (альмаст, лекарь, тамада),
// аул побеждает в день 1 изгнанием альмаста. В голосовании игроки шлют эмодзи —
// для скриншота живых реакций на ТВ. Держит финал (с разбором матча) для скриншотов.
import { createRequire } from 'node:module';
import { io } from 'socket.io-client';
const require2 = createRequire('/home/z/my-project/adyge/server/package.json');
const Database = require2('better-sqlite3');

const BASE = 'http://localhost:3000';
let cookieJar: Record<string, string> = {};
function cookieHeader(): string { return Object.entries(cookieJar).map(([k, v]) => `${k}=${v}`).join('; '); }
function absorbCookies(res: any): void {
  const raw = res.headers.getSetCookie?.() || [];
  for (const c of raw) { const [pair] = c.split(';'); const i = pair.indexOf('='); cookieJar[pair.slice(0, i)] = pair.slice(i + 1); }
}
async function api(path: string, opts: RequestInit = {}): Promise<any> {
  const res = await fetch(`${BASE}${path}`, { ...opts, headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(), ...(opts.headers || {}) } });
  absorbCookies(res);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${path}: ${res.status} ${JSON.stringify(data)}`);
  return data;
}
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
function setCookie(ck: string): void { cookieJar = {}; for (const pair of ck.split('; ')) { const i = pair.indexOf('='); cookieJar[pair.slice(0, i)] = pair.slice(i + 1); } }
function wsConnect(cookie: string, onSock?: (s: any) => void): Promise<any> {
  return new Promise((resolve, reject) => {
    const s = io(BASE, { transports: ['websocket'], extraHeaders: { cookie } });
    s.on('connect', () => { onSock?.(s); resolve(s); });
    s.on('connect_error', reject);
    setTimeout(() => reject(new Error('ws timeout')), 8000);
  });
}
function emit(s: any, ev: string, payload: any): Promise<any> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout ${ev}`)), 6000);
    s.emit(ev, payload, (r: any) => { clearTimeout(t); r?.ok === false ? reject(new Error(r?.error?.message || 'ws error')) : resolve(r); });
  });
}

async function main() {
  const dbPath = process.env.DB_PATH || '/home/z/my-project/adyge/data/adyge.db';
  const db = new Database(dbPath);
  db.pragma('foreign_keys = OFF');
  const users = db.prepare("SELECT id FROM users WHERE nickname LIKE 'БТ%'").all();
  for (const u of users) {
    for (const t of ['match_bets', 'match_awards', 'device_accounts', 'user_achievements', 'transactions', 'wallets', 'room_players', 'match_players', 'user_sessions', 'user_equipped', 'user_inventory', 'users']) {
      try { db.prepare('DELETE FROM ' + t + ' WHERE user_id=?').run(u.id); } catch {}
    }
  }
  db.prepare("UPDATE rooms SET status='closed', is_active=0 WHERE status IN ('lobby','playing','finished')").run();
  db.pragma('foreign_keys = ON');
  db.close();

  await api('/api/admin/login', { method: 'POST', body: JSON.stringify({ nickname: 'admin', pin: '4321' }) });
  const adminCk = cookieHeader();

  const players: Array<{ nick: string; cookie: string; id: number }> = [];
  for (let i = 1; i <= 6; i++) {
    const nick = `БТ${i}`;
    cookieJar = {};
    try {
      await api('/api/auth/register', { method: 'POST', body: JSON.stringify({ nickname: nick, pin: '1234', deviceId: 'dev-r23-' + i }) });
    } catch {
      await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ nickname: nick, pin: '1234', deviceId: 'dev-r23-' + i }) });
    }
    const me = await api('/api/me');
    players.push({ nick, cookie: cookieHeader(), id: me.user.id });
  }
  console.log('players:', players.map(p => `${p.nick}#${p.id}`).join(', '));

  setCookie(adminCk);
  const created = await api('/api/admin/rooms', {
    method: 'POST',
    body: JSON.stringify({
      gameModuleId: 'mountain_aul',
      settings: {
        mafiaCount: 1, doctorCount: 1, commissarCount: 0, mistressCount: 0, tamadaCount: 1,
        stageSeconds: 14, revealSeconds: 6, morningSeconds: 8,
        speechesEnabled: true, speechSeconds: 8, daySeconds: 45, votingSeconds: 50, voteResultSeconds: 30,
      },
    }),
  });
  const room = created.room;
  console.log('room:', room.joinCode, room.id);

  for (const p of players) {
    setCookie(p.cookie);
    await api('/api/rooms/join', { method: 'POST', body: JSON.stringify({ code: room.joinCode }) });
  }

  setCookie(adminCk);
  await api(`/api/admin/rooms/${room.id}/active`, { method: 'POST', body: JSON.stringify({ active: true }) });
  await api(`/api/admin/rooms/${room.id}/start`, { method: 'POST' });
  console.log('start: ok');

  const socks: any[] = [];
  const privs: Record<number, any> = {};
  for (const p of players) {
    const s = await wsConnect(p.cookie, (sock) => {
      sock.on('game:private', (gp: any) => { privs[p.id] = gp; });
    });
    socks.push(s);
  }
  await sleep(1200);
  const S = (id: number) => socks[players.findIndex(p => p.id === id)];
  for (const p of players) await emit(S(p.id), 'game:action', { action: 'acknowledge' }).catch(() => {});
  await sleep(800);

  const mafia = players.find(p => privs[p.id]?.myRole === 'mafia');
  const doctor = players.find(p => privs[p.id]?.myRole === 'doctor');
  const tamada = players.find(p => privs[p.id]?.myRole === 'tamada');
  console.log('mafia:', mafia?.nick, 'doctor:', doctor?.nick, 'tamada:', tamada?.nick);

  // Ночь: альмаст выбирает жертву, лекарь лечит другого
  if (mafia) {
    const victim = players.find(p => p.id !== mafia.id && p.id !== doctor?.id)!;
    await emit(S(mafia.id), 'game:action', { action: 'night_action', data: { targetId: victim.id } }).catch(e => console.log('night warn:', e.message));
  }
  if (doctor) {
    const heal = players.find(p => p.id !== mafia.id && p.id !== doctor.id)!;
    await emit(S(doctor.id), 'game:action', { action: 'night_action', data: { targetId: heal.id } }).catch(e => console.log('doctor warn:', e.message));
  }
  await sleep(20000); // ночь по стадиям

  // Ждём голосования
  for (let i = 0; i < 150; i++) {
    await sleep(1000);
    const phases = Object.values(privs).map((p: any) => p?.phase);
    if (phases.includes('voting')) break;
  }
  console.log('voting phase');

  // Эмодзи-реакции в начале голосования (для скриншота пузырей на ТВ)
  for (const [idx, p] of players.entries()) {
    await emit(S(p.id), 'emote:send', { emoteId: ['👍', '🔥', '😂'][idx % 3] }).catch(() => {});
    await sleep(300);
  }

  // Голоса: четверо за альмаста, один за другого, один воздержался.
  // Итог: альмаст изгнан → победа аула в день 1.
  const others = players.filter(p => p.id !== mafia?.id);
  const secondTarget = others.find(p => p.id !== doctor?.id) || others[0];
  let voted = 0;
  for (const p of players) {
    if (p.id === mafia?.id) { await emit(S(p.id), 'game:action', { action: 'vote', data: { targetId: secondTarget.id } }).catch(e => console.log('vote warn', e.message)); continue; }
    if (voted < 4) { await emit(S(p.id), 'game:action', { action: 'vote', data: { targetId: mafia!.id } }).catch(e => console.log('vote warn', e.message)); voted++; }
    else { await emit(S(p.id), 'game:action', { action: 'vote', data: { targetId: null } }).catch(e => console.log('abstain warn', e.message)); }
    await sleep(900);
  }

  // Вторая волна эмодзи — на финальную фазу
  setTimeout(async () => {
    for (const [idx, p] of players.entries()) {
      await emit(S(p.id), 'emote:send', { emoteId: ['😱', '👏'][idx % 2] }).catch(() => {});
      await sleep(250);
    }
  }, 40000);

  // Ждём финал
  for (let i = 0; i < 60; i++) {
    await sleep(1000);
    if (Object.values(privs).some((p: any) => p?.phase === 'finished' || p?.winner)) break;
  }
  console.log('final screen — держим 300с для скриншотов');
  await sleep(300000);
  console.log('done');
  process.exit(0);
}
main().catch(e => { console.error('FAIL', e); process.exit(1); });
