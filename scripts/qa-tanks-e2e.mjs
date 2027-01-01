// Сквозная проверка «Танков»: гараж (покупки через API) → комната → матч с настоящим сервером:
// телефоны в браузере (джойстики), ТВ-экран, боты через socket.io, скриншоты. Запуск при
// поднятом сервере и собранных клиентах: node scripts/qa-tanks-e2e.mjs [outdir] [base]
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const OUT = path.resolve(process.argv[2] || 'data/shots/tanks');
const BASE = process.argv[3] || 'http://localhost:3000';
fs.mkdirSync(OUT, { recursive: true });
let chromium, io;
for (const p of ['/home/z/.npm-global/lib/noop.js', import.meta.url, path.resolve('server/package.json'), path.resolve('package.json')]) {
  try { ({ chromium } = createRequire(p)('playwright')); } catch {}
  try { ({ io } = createRequire(p)('socket.io-client')); } catch {}
}
if (!chromium || !io) { console.error('нужны playwright и socket.io-client'); process.exit(2); }

const log = (...a) => console.log('[tanks-e2e]', ...a);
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
// каждый прогон — новые игроки (гараж у них чистый): суффикс по времени
const SUF = String(Date.now()).slice(-5);
const NAMES = ['QA_Танк_А_', 'QA_Танк_Б_', 'QA_Танк_В_'].map(n => n + SUF);
let passed = 0, failed = 0;
const ok = (name, cond, extra) => { if (cond) { passed++; log('  ✓', name); } else { failed++; log('  ✗', name, extra !== undefined ? JSON.stringify(extra) : ''); } };

async function main() {
  await api('admin', 'POST', '/api/admin/login', { nickname: 'admin', pin: process.env.ADMIN_PIN || '4321' });
  const users = [];
  for (const n of NAMES) {
    try { await api(n, 'POST', '/api/auth/register', { nickname: n, pin: '1234', deviceId: 'qa-tanks-' + n }); } catch {}
    await api(n, 'POST', '/api/auth/login', { nickname: n, pin: '1234', deviceId: 'qa-tanks-' + n });
    users.push((await api(n, 'GET', '/api/me')).user);
    await api(n, 'POST', '/api/rooms/leave', {}).catch(() => {});
  }
  const [u1, u2, u3] = users;

  log('== Гараж через API ==');
  const cat = await api('anon', 'GET', '/api/tanks/catalog');
  ok('каталог: 6 машин', cat.catalog.length === 6);
  const g0 = await api(u1.nickname, 'GET', '/api/tanks/garage');
  ok('стартер «Аслан» выбран', g0.selected === 'aslan' && g0.tanks.find(t => t.id === 'aslan').owned);
  const poor = await api(u1.nickname, 'POST', '/api/tanks/buy', { tankId: 'veter' }).catch(e => e);
  ok('без денег — 400 INSUFFICIENT_FUNDS', poor.status === 400 && poor.data?.error?.code === 'INSUFFICIENT_FUNDS', poor.data);
  await api('admin', 'POST', `/api/admin/users/${u1.id}/currency`, { amount: 2000, reason: 'QA tanks' });
  const buy = await api(u1.nickname, 'POST', '/api/tanks/buy', { tankId: 'veter' });
  ok('купил «Ветер» (баланс 1650)', buy.balance === 1650, buy);
  const again = await api(u1.nickname, 'POST', '/api/tanks/buy', { tankId: 'veter' }).catch(e => e);
  ok('повторно — 422 ALREADY_OWNED', again.status === 422 && again.data?.error?.code === 'ALREADY_OWNED');
  const up = await api(u1.nickname, 'POST', '/api/tanks/upgrade', { tankId: 'veter', line: 'gun' });
  ok('улучшение «Орудие» 1 ур. за 58', up.level === 1 && up.balance === 1592, up);
  await api(u1.nickname, 'POST', '/api/tanks/select', { tankId: 'veter' });
  await api('admin', 'POST', '/api/admin/tanks/grant', { userId: u2.id, tankId: 'sokol' });
  await api(u2.nickname, 'POST', '/api/tanks/select', { tankId: 'sokol' });
  const g1 = await api(u1.nickname, 'GET', '/api/tanks/garage');
  ok('гараж: «Ветер» выбран, орудие 1', g1.selected === 'veter' && g1.tanks.find(t => t.id === 'veter').upgrades.gun === 1 && g1.details.find(d => d.id === 'veter').next.find(n => n.line === 'gun').cost === 87);

  log('== Матч ==');
  // предыдущую активную комнату закрыть
  const roomsBefore = await api('admin', 'GET', '/api/admin/rooms').catch(() => ({ rooms: [] }));
  for (const r of roomsBefore.rooms || []) if (r.status !== 'closed') await api('admin', 'POST', `/api/admin/rooms/${r.id}/close`, {}).catch(() => {});
  const created = await api('admin', 'POST', '/api/admin/rooms', { gameModuleId: 'tanks', settings: { mode: 'ffa', durationS: 45, upgrades: 'full', powerups: true, mapId: 0 } });
  const roomId = created.room.id;
  ok('комната танков создана', created.room.gameModuleId === 'tanks');
  await api('admin', 'POST', `/api/admin/rooms/${roomId}/active`, {});
  for (const u of users) await api(u.nickname, 'POST', '/api/rooms/join', { code: created.room.joinCode });
  const odd = await api('admin', 'PATCH', `/api/admin/rooms/${roomId}/settings`, { settings: { mode: 'teams', durationS: 45 } });
  await api('admin', 'POST', `/api/admin/rooms/${roomId}/start`, {}).then(() => ok('команды с 3 игроками — старт должен быть отклонён', false)).catch(e => ok('команды с 3 игроками — старт отклонён (validateStart)', e.status === 422, e.data));
  await api('admin', 'PATCH', `/api/admin/rooms/${roomId}/settings`, { settings: { mode: 'ffa', durationS: 45, upgrades: 'full', powerups: true, mapId: 0 } });
  await api('admin', 'POST', `/api/admin/rooms/${roomId}/start`, {});
  ok('матч запущен', true);

  // боты через сокет для игроков 2 и 3: едут к ближайшему и стреляют
  const sockets = [];
  const bot = (name, idx) => {
    const s = io(BASE, { withCredentials: true, transports: ['polling', 'websocket'], extraHeaders: { Cookie: jars.get(name) } });
    let latest = null;
    s.on('game:public', g => { latest = g; });
    const timer = setInterval(() => {
      if (!latest) return;
      const me = latest.players[idx];
      const foe = latest.players.filter(p => p.alive && p.id !== me.id).sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y))[0];
      if (!foe || !me.alive) return;
      const dx = foe.x - me.x, dy = foe.y - me.y, d = Math.hypot(dx, dy) || 1;
      s.emit('game:input', { input: { move: { x: dx / d, y: dy / d }, aim: Math.atan2(dy, dx), fire: d < 650 } });
    }, 50);
    sockets.push({ s, timer });
  };
  bot(NAMES[1], 1); bot(NAMES[2], 2);

  const browser = await chromium.launch();
  const errors = [];
  const mk = async (who, path_, vp, mobile) => {
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: mobile ? 2 : 1, hasTouch: !!mobile, isMobile: !!mobile });
    const cookies = (jars.get(who) || '').split('; ').filter(Boolean).map(c => { const [k, ...v] = c.split('='); return { name: k, value: v.join('='), url: BASE }; });
    if (cookies.length) await ctx.addCookies(cookies);
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(`${who}: ${e.message}`));
    page.on('console', m => { if (m.type() === 'error' && !/vibrate/.test(m.text())) errors.push(`${who} console: ${m.text()}`); });
    return page;
  };
  const tv = await mk('anon', '/tv/', { width: 1920, height: 1080 }, false);
  const phone = await mk(NAMES[0], '/play/', { width: 390, height: 844 }, true);
  await tv.goto(BASE + '/tv/#nointro', { waitUntil: 'networkidle' });
  await phone.goto(BASE + '/play/', { waitUntil: 'networkidle' });
  await sleep(6000); // заставка телефона
  await phone.screenshot({ path: path.join(OUT, 'phone-1-screen.png') });
  const onGame = await phone.locator('text=Приготовьтесь,').count().catch(() => 0);
  // если телефон не в игре (заставка/экран партии), подёргаем джойстики
  const sticks = phone.locator('[role="application"]');
  const cnt = await sticks.count();
  ok('телефон: экран танков с джойстиками', cnt === 2, cnt);
  if (cnt === 2) {
    const a = await sticks.nth(0).boundingBox(), b = await sticks.nth(1).boundingBox();
    await phone.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await phone.mouse.down(); await phone.mouse.move(a.x + a.width / 2 + 45, a.y + a.height / 2 - 20, { steps: 6 }); await phone.mouse.up();
    await phone.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await phone.mouse.down(); await phone.mouse.move(b.x + b.width / 2 + 55, b.y + b.height / 2 - 35, { steps: 6 });
  }
  await sleep(2500);
  await tv.screenshot({ path: path.join(OUT, 'tv-1-battle.png') });
  await sleep(4000);
  await tv.screenshot({ path: path.join(OUT, 'tv-2-battle.png') });
  await phone.screenshot({ path: path.join(OUT, 'phone-2-battle.png') });
  // гараж из лобби недоступен во время матча — открываем через быстрые действия после боя

  // esperar конца (45 с) — ускорять нечем, ждём с ботами
  let finished = false;
  for (let i = 0; i < 60 && !finished; i++) {
    await sleep(1000);
    const st = await api('admin', 'GET', '/api/admin/rooms').catch(() => null);
    const r = (st?.rooms || []).find(x => x.id === roomId);
    if (r && r.status === 'finished') finished = true;
  }
  ok('бой дошёл до конца (status finished)', finished);
  await tv.screenshot({ path: path.join(OUT, 'tv-3-finish.png') });
  const tvText = await tv.locator('text=Бой окончен').count();
  ok('ТВ: экран итогов', tvText > 0, tvText);
  for (const b of sockets) { clearInterval(b.timer); b.s.disconnect(); }

  log('== Гараж на телефоне ==');
  await sleep(1500);
  await phone.screenshot({ path: path.join(OUT, 'phone-3-finished.png') });
  ok('телефон: итоги боя с местами', (await phone.locator('text=#1').count()) > 0);
  await phone.locator('button', { hasText: 'На главную' }).first().click().catch(() => {});
  await sleep(1500);
  await phone.locator('button', { hasText: 'Танки' }).first().click();
  await sleep(1200);
  await phone.screenshot({ path: path.join(OUT, 'phone-3-garage.png') });
  ok('телефон: гараж открывается', (await phone.locator('text=Гараж танков').count()) > 0);
  await phone.locator('text=Ветер').first().click().catch(() => {}); await sleep(600);
  await phone.screenshot({ path: path.join(OUT, 'phone-4-garage-tank.png') });

  log('== Админка ==');
  const admin = await mk('admin', '/admin/', { width: 1440, height: 900 }, false);
  await admin.goto(BASE + '/admin/', { waitUntil: 'networkidle' });
  await sleep(1500);
  await admin.locator('button', { hasText: 'Танки' }).first().click();
  await sleep(1200);
  await admin.screenshot({ path: path.join(OUT, 'admin-tanks.png') });
  ok('админка: вкладка Танки', (await admin.locator('text=Каталог машин для гаража').count()) > 0);

  log('ошибки:', errors.length ? errors : 'нет');
  ok('нет ошибок в консоли', errors.length === 0, errors);
  await browser.close();
  log(`Итого: ${passed} пройдено, ${failed} провалено`);
  process.exit(failed ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });
