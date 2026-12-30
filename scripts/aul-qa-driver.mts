/**
 * QA-драйвер: живой турнир «Тайна горного аула» для скриншотов турнирного эфира на ТВ.
 *   pnpm --filter server exec tsx ../scripts/aul-qa-driver.mts [--n 8]
 * Регистрирует игроков, создаёт турнир (формат «таблица»), добавляет всех, стартует,
 * подключает сокеты (автопересадка за стол), все подтверждают карту роли,
 * затем ночь: роли с ночным действием выбирают цель. Держит сокеты открытыми —
 * в это время откройте ТВ и делайте скриншоты. Переменные окружения: BASE, ADMIN_PIN.
 */
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { io } = require('../clients/tv/node_modules/socket.io-client') as typeof import('socket.io-client');

const BASE = process.env.BASE || 'http://127.0.0.1:3000';
const ADMIN_PIN = process.env.ADMIN_PIN || '0000';
const N = Number(process.env.N || 8);
const NAMES = ['Нарт', 'Ляна', 'Камболат', 'Амина', 'Беслан', 'Джанэ', 'Мадина', 'Руслан', 'Ащэмэз', 'Гошир', 'Зарина', 'Тималь'];
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const jars = new Map();
async function api(name, path, opts = {}) {
  const headers = { 'Content-Type': 'application/json', ...(jars.get(name) ? { Cookie: jars.get(name) } : {}) };
  const res = await fetch(BASE + path, { ...opts, headers });
  const sc = res.headers.getSetCookie?.() || [];
  if (sc.length) jars.set(name, sc.map(c => c.split(';')[0]).join('; '));
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  if (!res.ok) throw new Error(`${path}: ${res.status} ${text.slice(0, 200)}`);
  return data;
}
function connect(name) {
  return new Promise((resolve, reject) => {
    const s = io(BASE, { extraHeaders: { Cookie: jars.get(name) }, transports: ['websocket', 'polling'], reconnection: false, timeout: 10000 });
    const t = setTimeout(() => reject(new Error('socket timeout ' + name)), 12000);
    s.on('connect', () => { clearTimeout(t); resolve(s); });
    s.on('connect_error', (e) => { clearTimeout(t); reject(e); });
  });
}
const emit = (s, ev, payload) => new Promise(r => s.emit(ev, payload, r));

await api('admin', '/api/admin/login', { method: 'POST', body: JSON.stringify({ nickname: 'admin', pin: ADMIN_PIN }) });
const users = [];
for (let i = 0; i < N; i++) {
  const n = NAMES[i];
  // ник может быть занят прошлыми прогонами — тогда вход с тем же ПИКом
  try { await api(n, '/api/auth/register', { method: 'POST', body: JSON.stringify({ nickname: n, pin: '1111', deviceId: 'qa-aul-' + i }) }); }
  catch (e) { await api(n, '/api/auth/login', { method: 'POST', body: JSON.stringify({ nickname: n, pin: '1111', deviceId: 'qa-aul-' + i }) }); }
  const me = await api(n, '/api/me');
  users.push({ name: n, id: me.user.id });
}
const t = await api('admin', '/api/admin/tournaments', {
  method: 'POST',
  body: JSON.stringify({
    name: 'Тайна аула · вечерний турнир', gameModuleId: 'mountain_aul', roundsPlanned: 3, format: 'rounds',
    settings: { revealSeconds: 60, stageSeconds: 90, speechSeconds: 30, daySeconds: 240, votingSeconds: 120, speechesEnabled: false },
  }),
});
for (const u of users) await api('admin', `/api/admin/tournaments/${t.id}/participants`, { method: 'POST', body: JSON.stringify({ userId: u.id }) });
await api('admin', `/api/admin/tournaments/${t.id}/start`, { method: 'POST' });
console.log('[aul-qa] tournament', t.id, 'started with', users.length, 'players');

for (const u of users) {
  u.sock = await connect(u.name);
  u.priv = null;
  u.sock.on('game:private', (gp) => { u.priv = gp; });
  u.sock.on('game:event', (ev) => { if (['finished', 'error'].includes(ev?.type)) console.log('[aul-qa]', u.name, ev.type, JSON.stringify(ev.data || {}).slice(0, 100)); });
}
await sleep(1500);
for (const u of users) {
  const r = await emit(u.sock, 'game:action', { action: 'acknowledge', data: {} });
  if (!r?.ok) console.log('[aul-qa] ack', u.name, JSON.stringify(r).slice(0, 120));
}
console.log('[aul-qa] all acknowledged → night');
await sleep(1500);
for (const u of users) {
  const role = u.priv?.myRole;
  if (!role || !['mafia', 'doctor', 'commissar', 'mistress'].includes(role)) continue;
  // цель: первый живой другой игрок (лекарь — себя)
  const alive = (u.priv?.players || u.priv?.alive || []).filter(p => p.userId !== u.id && p.alive !== false);
  const target = role === 'doctor' ? u.id : (alive[0]?.userId ?? users.find(x => x.id !== u.id).id);
  const r = await emit(u.sock, 'game:action', { action: 'night_action', data: { targetId: target } });
  console.log('[aul-qa]', u.name, role, '→', target, r?.ok ? 'ok' : JSON.stringify(r).slice(0, 100));
}
console.log('[aul-qa] holding sockets; roles:', users.map(u => `${u.name}:${u.priv?.myRole || '?'}`).join(' '));
setInterval(() => {}, 1 << 30);
