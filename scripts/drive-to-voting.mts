// Быстрый прогон текущего матча до фазы голосования (для скриншота дождя на ТВ)
import { io, type Socket } from 'socket.io-client';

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
function wsConnect(cookie: string, onSocket?: (s: Socket) => void): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const s = io(BASE, { withCredentials: true, transports: ['polling'], extraHeaders: { Cookie: cookie } });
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
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

async function main() {
  const names = ['Аслан', 'Мадина', 'Тимур', 'Динара', 'Нарт', 'Бэзэр', 'БТ1', 'БТ2', 'БТ3', 'БТ4', 'БТ5', 'БТ6'];
  const players: Array<{ nick: string; cookie: string; id: number }> = [];
  for (const nick of names) {
    cookieJar = {};
    try { await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ nickname: nick, pin: '1234', deviceId: 'dev-' + nick }) }); }
    catch { try { await api('/api/auth/register', { method: 'POST', body: JSON.stringify({ nickname: nick, pin: '1234', deviceId: 'dev-' + nick }) }); } catch { continue; } }
    const me = await api('/api/me');
    players.push({ nick, cookie: cookieHeader(), id: me.user.id });
  }
  console.log('players:', players.length);

  const socks: Socket[] = [];
  const privs: Record<number, any> = {};
  for (const p of players) {
    const s = await wsConnect(p.cookie, (sock) => { sock.on('game:private', (gp: any) => { privs[p.id] = gp; }); });
    socks.push(s);
  }
  await sleep(1200);
  const S = (id: number) => socks[players.findIndex(p => p.id === id)];

  // Ознакомление
  for (const p of players) await action(S(p.id), { action: 'acknowledge' }).catch(e => console.log('ack', p.nick, e.message.slice(0, 60)));
  await sleep(600);

  // Ночь: каждая активная роль выбирает живую цель
  const alive = () => (privs[players[0].id]?.alivePlayers || []).map((a: any) => a.userId);
  for (let round = 0; round < 8; round++) {
    let acted = false;
    for (const p of players) {
      const gp = privs[p.id];
      if (!gp) continue;
      if (gp.phase !== 'night' || !gp.myTurn) continue;
      const targets = alive().filter((id: number) => id !== p.id);
      const t = targets[Math.floor(Math.random() * targets.length)];
      try { await action(S(p.id), { action: 'night_action', data: { targetId: t } }); acted = true; } catch (e: any) { /* уже ходит */ }
    }
    if (!acted) break;
    await sleep(700);
  }
  console.log('phase after night:', privs[players[0].id]?.phase, 'day', privs[players[0].id]?.dayNumber);

  // Ждём голосование (утро 12с + день 60с)
  for (let i = 0; i < 100; i++) {
    await sleep(1000);
    const ph = privs[players[0].id]?.phase;
    if (ph === 'voting') { console.log('VOTING started — держим ~40с для скриншота'); await sleep(38000); break; }
    if (ph === 'finished') { console.log('finished — слишком быстро'); break; }
  }
  console.log('final phase:', privs[players[0].id]?.phase);
  socks.forEach(s => s.disconnect());
  process.exit(0);
}
main().catch(e => { console.error('FAIL', e); process.exit(1); });
