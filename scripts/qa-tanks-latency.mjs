// Измеряет «мгновенность управления» «Танков» с настоящим сервером: как быстро вход с телефона
// попадает в следующий снимок арены (ТВ) и в приватный снимок телефона, и с какой частотой
// приходят снимки. Запуск при поднятом сервере: node scripts/qa-tanks-latency.mjs [base]
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const BASE = process.argv[2] || 'http://127.0.0.1:3000';
let io;
for (const p of [import.meta.url, path.resolve('server/package.json'), path.resolve('package.json')]) {
  try { ({ io } = createRequire(p)('socket.io-client')); } catch {}
}
if (!io) { console.error('нужен socket.io-client'); process.exit(2); }

// вывод — синхронно в файл и в консоль: при остановке процесса ничего не теряется
const OUTLOG = process.env.QA_LOG || '';
const log = (...a) => { const line = '[tanks-latency] ' + a.join(' '); console.log(line); if (OUTLOG) fs.appendFileSync(OUTLOG, line + '\n'); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const jars = new Map();
async function api(who, method, url, body) {
  const res = await fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json', ...(jars.get(who) ? { Cookie: jars.get(who) } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  const sc = res.headers.getSetCookie?.() || [];
  if (sc.length) jars.set(who, sc.map(c => c.split(';')[0]).join('; '));
  if (!res.ok) throw Object.assign(new Error(`${method} ${url}: ${res.status} ${JSON.stringify(data)}`), { status: res.status, data });
  return data;
}
const stat = arr => {
  const s = [...arr].sort((a, b) => a - b);
  const avg = arr.reduce((a, b) => a + b, 0) / Math.max(1, arr.length);
  return `среднее ${avg.toFixed(1)} мс · медиана ${s[Math.floor(s.length / 2)]?.toFixed(1)} · 95% ${s[Math.floor(s.length * 0.95)]?.toFixed(1)} · макс ${s[s.length - 1]?.toFixed(1)}`;
};

async function main() {
  await api('admin', 'POST', '/api/admin/login', { nickname: 'admin', pin: process.env.ADMIN_PIN || '0000' });
  const before = await api('admin', 'GET', '/api/admin/rooms').catch(() => ({ rooms: [] }));
  for (const r of before.rooms || []) if (r.status !== 'closed') await api('admin', 'POST', `/api/admin/rooms/${r.id}/close`, {}).catch(() => {});

  const SUF = String(Date.now()).slice(-5);
  const NAMES = ['QA_Пинг_А_', 'QA_Пинг_Б_'].map(n => n + SUF);
  for (const n of NAMES) {
    try { await api(n, 'POST', '/api/auth/register', { nickname: n, pin: '1234', deviceId: 'qa-lat-' + n }); } catch {}
    await api(n, 'POST', '/api/auth/login', { nickname: n, pin: '1234', deviceId: 'qa-lat-' + n });
    await api(n, 'GET', '/api/me');
  }
  const created = await api('admin', 'POST', '/api/admin/rooms', { gameModuleId: 'tanks', settings: { mode: 'ffa', durationS: 40, upgrades: 'off', powerups: false, mapId: 0 } });
  const roomId = created.room.id;
  for (const n of NAMES) await api(n, 'POST', '/api/rooms/join', { code: created.room.joinCode });

  const phone = io(BASE, { withCredentials: true, transports: ['polling', 'websocket'], extraHeaders: { Cookie: jars.get(NAMES[0]) } });
  const tv = io(BASE, { withCredentials: true, transports: ['polling', 'websocket'], extraHeaders: { Cookie: jars.get('admin') } });
  let tvFrames = 0, phoneFrames = 0, slimFrames = 0, lastTv = null, lastPriv = null;
  tv.on('game:public', g => { tvFrames++; lastTv = g; });
  phone.on('game:public', () => { slimFrames++; });
  phone.on('game:private', p => { phoneFrames++; lastPriv = p; });
  // «connect» мог сработать раньше подписки — ждём с запасом по времени, а не только событие
  const ready = s => Promise.race([new Promise(r => s.on('connect', r)), sleep(3000)]);
  await ready(tv);
  tv.emit('tv:subscribe', { roomId });
  await ready(phone);

  await api('admin', 'POST', `/api/admin/rooms/${roomId}/start`, {});
  // ждём начала боя (отсчёт 3 с)
  for (let i = 0; i < 40 && !(lastPriv && lastPriv.status === 'playing'); i++) await sleep(250);
  if (!lastPriv || lastPriv.status !== 'playing') throw new Error('бой не начался: ' + JSON.stringify(lastPriv && lastPriv.status));
  const me = lastPriv.you;

  // частота снимков за 4 секунды
  tvFrames = 0; phoneFrames = 0; slimFrames = 0;
  await sleep(4000);
  log(`снимки за 4 с: ТВ ${(tvFrames / 4).toFixed(1)} Гц · телефон private ${(phoneFrames / 4).toFixed(1)} Гц · телефон slim public ${(slimFrames / 4).toFixed(1)} Гц`);

  // задержка «вход → первый снимок после него»: по serverNow снимка (та же машина, что и сервер)
  const toTv = [], toPhone = [];
  let applied = 0;
  for (let i = 0; i < 24; i++) {
    const dir = i % 2 ? 1 : -1;
    const t0 = performance.now();
    const sentAt = Date.now();
    phone.emit('game:input', { input: { move: { x: dir, y: 0 }, aim: 0, fire: false } });
    await new Promise(resolve => {
      let gotTv = false, gotPhone = false;
      const onTv = g => {
        if (g.serverNow < sentAt || gotTv) return;
        gotTv = true; toTv.push(performance.now() - t0);
        // вход применён, если в первом же снимке после него машина уже разгоняется в заданную сторону
        const mine = g.players.find(p => p.id === me);
        if (mine && mine.alive && Math.sign(mine.vx) === dir) applied++;
        if (gotPhone) finish();
      };
      const onPriv = p => {
        if (p.serverNow < sentAt || gotPhone) return;
        gotPhone = true; toPhone.push(performance.now() - t0);
        if (gotTv) finish();
      };
      const finish = () => { tv.off('game:public', onTv); phone.off('game:private', onPriv); resolve(); };
      tv.on('game:public', onTv); phone.on('game:private', onPriv);
      setTimeout(finish, 1000);
    });
    await sleep(400);
  }
  log(`вход → снимок ТВ:        ${stat(toTv)}  (${toTv.length} замеров)`);
  log(`вход → снимок телефона:  ${stat(toPhone)}  (${toPhone.length} замеров)`);
  log('вход применён к машине уже в первом снимке:', applied, 'из', toTv.length);

  await api('admin', 'POST', `/api/admin/rooms/${roomId}/close`, {}).catch(() => {});
  phone.disconnect(); tv.disconnect();
  const okAll = toTv.length >= 20 && toTv.reduce((a, b) => a + b, 0) / toTv.length <= 40 && tvFrames / 4 >= 40;
  log(okAll ? 'ИТОГ: управление мгновенное (вход в снимке ТВ в среднем ≤ 40 мс, ТВ ≥ 40 Гц)' : 'ИТОГ: проверка не пройдена');
  process.exitCode = okAll ? 0 : 1;
}
main().catch(e => { log('ОШИБКА', e && e.stack ? e.stack : String(e)); process.exitCode = 1; });
