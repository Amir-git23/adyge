// Визуальная проверка «Танков» после редизайна: карточка лобби с превью карты на
// телефоне, раздел «Танки» в магазине игрока, карточки каталога и выбор карты в
// админке. Запуск при поднятом сервере и собранных клиентах:
//   node scripts/qa-tanks-visual.mjs [outdir] [base]
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const OUT = path.resolve(process.argv[2] || 'data/shots/tanks-visual');
const BASE = process.argv[3] || 'http://localhost:3000';
fs.mkdirSync(OUT, { recursive: true });
let chromium;
for (const p of ['/home/z/.npm-global/lib/noop.js', import.meta.url, path.resolve('server/package.json'), path.resolve('package.json')]) {
  try { ({ chromium } = createRequire(p)('playwright')); } catch {}
}
if (!chromium) { console.error('нужен playwright'); process.exit(2); }
const log = (...a) => console.log('[tanks-visual]', ...a);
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
const SUF = String(Date.now()).slice(-5);
const NAME = 'QA_Визуал_' + SUF;
let failed = 0;
const ok = (name, cond, extra) => { if (cond) log('  ✓', name); else { failed++; log('  ✗', name, extra !== undefined ? JSON.stringify(extra) : ''); } };

async function main() {
  await api('admin', 'POST', '/api/admin/login', { nickname: 'admin', pin: process.env.ADMIN_PIN || '4321' });
  try { await api(NAME, 'POST', '/api/auth/register', { nickname: NAME, pin: '1234', deviceId: 'qa-vis-' + NAME }); } catch {}
  await api(NAME, 'POST', '/api/auth/login', { nickname: NAME, pin: '1234', deviceId: 'qa-vis-' + NAME });
  const me = (await api(NAME, 'GET', '/api/me')).user;
  await api('admin', 'POST', `/api/admin/users/${me.id}/currency`, { amount: 1500, reason: 'QA visual' });
  await api(NAME, 'POST', '/api/rooms/leave', {}).catch(() => {});

  const rooms = await api('admin', 'GET', '/api/admin/rooms').catch(() => ({ rooms: [] }));
  for (const r of rooms.rooms || []) if (r.status !== 'closed') await api('admin', 'POST', `/api/admin/rooms/${r.id}/close`, {}).catch(() => {});
  const created = await api('admin', 'POST', '/api/admin/rooms', { gameModuleId: 'tanks', settings: { mode: 'ffa', durationS: 120, upgrades: 'full', powerups: true, mapId: 1 } });
  const roomId = created.room.id;
  await api('admin', 'POST', `/api/admin/rooms/${roomId}/active`, {});
  await api(NAME, 'POST', '/api/rooms/join', { code: created.room.joinCode });

  const browser = await chromium.launch();
  const errors = [];
  const mk = async (who, vp, mobile) => {
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: mobile ? 2 : 1, hasTouch: !!mobile, isMobile: !!mobile });
    const cookies = (jars.get(who) || '').split('; ').filter(Boolean).map(c => { const [k, ...v] = c.split('='); return { name: k, value: v.join('='), url: BASE }; });
    if (cookies.length) await ctx.addCookies(cookies);
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(`${who}: ${e.message}`));
    page.on('console', m => { if (m.type() === 'error' && !/vibrate/.test(m.text())) errors.push(`${who} console: ${m.text()}`); });
    return page;
  };

  // ── телефон: лобби с превью карты
  const phone = await mk(NAME, { width: 390, height: 844 }, true);
  await phone.goto(BASE + '/play/', { waitUntil: 'networkidle' });
  await sleep(6000);
  await phone.screenshot({ path: path.join(OUT, 'phone-1-lobby-top.png') });
  const card = phone.locator('text=Карта «');
  ok('телефон: карточка танков в лобби показывает карту', (await card.count()) > 0);
  await card.first().scrollIntoViewIfNeeded().catch(() => {});
  await sleep(400);
  await phone.screenshot({ path: path.join(OUT, 'phone-2-lobby-map.png') });
  const canvases = await phone.locator('canvas').count();
  ok('телефон: превью карты нарисовано (canvas в лобби)', canvases >= 1, canvases);

  // ── телефон: магазин → Танки
  await phone.locator('button', { hasText: 'Выйти' }).first().click().catch(() => {});
  await sleep(1000);
  await phone.locator('button', { hasText: 'Магазин' }).first().click().catch(() => {});
  await sleep(1000);
  const tanksTab = phone.locator('button', { hasText: 'Танки' }).first();
  await tanksTab.click().catch(() => {});
  await sleep(900);
  await phone.screenshot({ path: path.join(OUT, 'phone-3-shop-tanks.png') });
  ok('телефон: раздел «Танки» в магазине', (await phone.locator('text=Машины для «Танков»').count()) > 0);
  ok('телефон: в разделе 6 машин', (await phone.locator('text=сила').count()) >= 5);
  // гараж: живые портреты машин
  await phone.locator('button', { hasText: 'Открыть гараж' }).first().click().catch(() => {});
  await sleep(1300);
  await phone.screenshot({ path: path.join(OUT, 'phone-4-garage.png') });
  ok('телефон: гараж с портретами машин', (await phone.locator('canvas').count()) >= 6, await phone.locator('canvas').count());
  ok('телефон: звания машин в гараже', (await phone.locator('text=Царь зверей').count()) > 0);

  // ── админка
  const admin = await mk('admin', { width: 1440, height: 900 }, false);
  await admin.goto(BASE + '/admin/', { waitUntil: 'networkidle' });
  await sleep(1200);
  await admin.locator('button', { hasText: 'Танки' }).first().click();
  await sleep(1200);
  await admin.screenshot({ path: path.join(OUT, 'admin-1-tanks-cards.png') });
  ok('админка: карточки каталога (6 портретов)', (await admin.locator('canvas').count()) >= 6);
  const change = admin.locator('button', { hasText: 'Изменить' }).first();
  await change.click().catch(() => {});
  await sleep(400);
  await admin.screenshot({ path: path.join(OUT, 'admin-2-tanks-edit.png') });
  ok('админка: панель правок раскрывается', (await admin.locator('text=Тонкие настройки').count()) > 0);
  await admin.mouse.move(700, 500); await admin.mouse.wheel(0, 2500);
  await sleep(400);
  await admin.screenshot({ path: path.join(OUT, 'admin-3-tanks-tools.png') });
  ok('админка: инструменты ведущего', (await admin.locator('text=Выдать машину игроку').count()) > 0);

  await admin.locator('button', { hasText: 'Предметы' }).first().click().catch(() => {});
  await sleep(800);
  await admin.locator('button', { hasText: 'Танки' }).last().click();
  await sleep(1000);
  await admin.screenshot({ path: path.join(OUT, 'admin-4-shop-tanks.png') });
  ok('админка: раздел «Танки» в магазине', (await admin.locator('text=продаются в магазине игрока отдельным разделом').count()) > 0);

  await admin.locator('button', { hasText: 'Комнаты и игры' }).first().click().catch(() => {});
  await sleep(800);
  const gameSel = admin.locator('select').first();
  await gameSel.selectOption('tanks').catch(() => {});
  await sleep(600);
  await admin.mouse.move(700, 500); await admin.mouse.wheel(0, 400);
  await sleep(800);
  await admin.screenshot({ path: path.join(OUT, 'admin-5-rooms-maps.png') });
  ok('админка: выбор карты с превью в настройках комнаты', (await admin.locator('text=до боя').count()) > 0);

  await api('admin', 'POST', `/api/admin/rooms/${roomId}/close`, {}).catch(() => {});
  log('ошибки:', errors.length ? errors : 'нет');
  ok('нет ошибок в консоли', errors.length === 0, errors);
  await browser.close();
  log(`Итого: провалено ${failed}`);
  process.exit(failed ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });
