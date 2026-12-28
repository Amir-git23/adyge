// QA-скриншоты всех новых экранов: админка (редкости/форма/кейсы), play (магазин,
// церемония кейса, рулетка лотереи, коллективная церемония), ТВ (панель голоса).
// Запуск из ОДНОГО shell вместе с сервером и vite: node scripts/qa-visual-shots.mjs
import { createRequire } from 'node:module';

const reqGlobal = createRequire('/home/z/.npm-global/lib/noop.js');
const { chromium } = reqGlobal('playwright');

const BASE = 'http://localhost:3000';
const SHOTS = '/home/z/my-project/adyge/data/shots';
import fs from 'node:fs';
fs.mkdirSync(SHOTS, { recursive: true });

const log = (...a) => console.log('[shots]', ...a);
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function apiLogin(path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${path}: ${res.status} ${JSON.stringify(data)}`);
  const cookies = {};
  for (const c of (res.headers.getSetCookie?.() || [])) {
    const [pair] = c.split(';');
    const i = pair.indexOf('=');
    cookies[pair.slice(0, i)] = pair.slice(i + 1);
  }
  return { data, cookies };
}

async function main() {
  // Куки для инъекции
  const admin = await apiLogin('/api/admin/login', { nickname: 'admin', pin: '4321' });
  const player = await apiLogin('/api/auth/login', { nickname: 'QA_Игрок', pin: '1234', deviceId: 'qa-device-1' });
  const adminToken = admin.cookies['adyge_admin'];
  const playerToken = player.cookies['adyge_session'];
  if (!adminToken || !playerToken) throw new Error('куки не получены: ' + JSON.stringify({ admin: Object.keys(admin.cookies), player: Object.keys(player.cookies) }));

  const browser = await chromium.launch();

  /* ==================== PLAY (телефон) ==================== */
  const phone = await browser.newContext({ viewport: { width: 420, height: 820 } });
  await phone.addCookies([{ name: 'adyge_session', value: playerToken, url: 'http://localhost:5174' }]);
  const p = await phone.newPage();
  p.on('pageerror', e => log('PLAY pageerror:', String(e).slice(0, 200)));

  await p.goto('http://localhost:5174/play/', { waitUntil: 'networkidle', timeout: 45000 });
  await sleep(1800);

  // Магазин: витрина
  await p.locator('button:has-text("Магазин")').first().click();
  await sleep(1200);
  await p.screenshot({ path: `${SHOTS}/play-shop.png` });
  log('play-shop OK');

  // Фильтр по категории
  await p.locator('button:has-text("Эмоции")').first().click();
  await sleep(600);
  await p.screenshot({ path: `${SHOTS}/play-shop-filter.png` });
  log('play-shop-filter OK');
  await p.locator('button:has-text("Всё")').first().click();
  await sleep(500);

  // Инвентарь: предметы (купленные с редкостями)
  await p.locator('button:has-text("Инвентарь")').first().click();
  await sleep(1000);
  await p.screenshot({ path: `${SHOTS}/play-inventory.png` });
  log('play-inventory OK');

  // Кейсы и ключи
  await p.locator('button:has-text("Кейсы и ключи")').first().click();
  await sleep(1000);
  await p.screenshot({ path: `${SHOTS}/play-cases-list.png` });
  log('play-cases-list OK');

  // Детали кейса
  await p.locator('button:has-text("Аульский кейс")').first().click();
  await sleep(1100);
  await p.screenshot({ path: `${SHOTS}/play-case-detail.png` });
  log('play-case-detail OK');

  // Церемония открытия: приоткрытие → лента → приз
  await p.locator('button:has-text("Открыть за 1 ключ")').first().click();
  await sleep(800);
  await p.screenshot({ path: `${SHOTS}/play-ceremony-open.png` });
  await sleep(2200);
  await p.screenshot({ path: `${SHOTS}/play-ceremony-spin.png` });
  await sleep(4200 - 900); // reveal ~5.7–5.8s после клика → снимаем через ~0.5s, конфетти в полёте
  await p.screenshot({ path: `${SHOTS}/play-ceremony-reveal.png` });
  log('play-ceremony OK');
  await p.locator('button:has-text("Забрать")').first().click();
  await sleep(700);
  await p.locator('button:has-text("← Назад")').first().click();
  await sleep(700);

  // Лотерея: рулетка
  await p.locator('button:has-text("Лотерея аула")').first().click();
  await sleep(1100);
  await p.locator('button:has-text("Купить билет и открыть")').first().click();
  await sleep(2100);
  await p.screenshot({ path: `${SHOTS}/play-lottery-roulette.png` });
  await sleep(2600 - 600); // reveal ~3.7–3.8s → снимаем через ~0.4s, конфетти в полёте
  await p.screenshot({ path: `${SHOTS}/play-lottery-reveal.png` });
  log('play-lottery OK');
  await p.locator('button:has-text("Забрать")').first().click();
  await sleep(600);

  // Коллективная церемония (#cc-test) — нужен ПОЛНЫЙ reload, чтобы хук сработал
  await p.goto('http://localhost:5174/play/#cc-test', { waitUntil: 'networkidle' });
  await p.reload({ waitUntil: 'networkidle' });
  await sleep(2800);
  await p.screenshot({ path: `${SHOTS}/play-collective-ceremony.png` });
  log('play-collective OK');
  await phone.close();

  /* ==================== ADMIN ==================== */
  const acx = await browser.newContext({ viewport: { width: 1360, height: 860 } });
  await acx.addCookies([{ name: 'adyge_admin', value: adminToken, url: 'http://localhost:5175' }]);
  const a = await acx.newPage();
  a.on('pageerror', e => log('ADMIN pageerror:', String(e).slice(0, 200)));

  await a.goto('http://localhost:5175/admin/', { waitUntil: 'networkidle', timeout: 45000 });
  await sleep(1500);

  // Предметы и редкости → Редкости
  await a.locator('button:has-text("Предметы")').first().click();
  await sleep(900);
  await a.locator('button:has-text("Редкости")').first().click();
  await sleep(800);
  await a.screenshot({ path: `${SHOTS}/admin-rarities.png` });
  log('admin-rarities OK');

  // Форма предмета с быстрым созданием редкости
  await a.locator('button:has-text("Предметы")').last().click();
  await sleep(700);
  await a.locator('button:has-text("+ Новый предмет")').first().click();
  await sleep(700);
  await a.locator('button:has-text("+ Редкость")').first().click();
  await sleep(500);
  await a.screenshot({ path: `${SHOTS}/admin-item-form.png` });
  log('admin-item-form OK');

  // Кейсы (навигация: именно «Кейсы», не «Коллективные кейсы»)
  await a.locator('button:has-text("Кейсы")').filter({ hasNotText: 'Коллективные' }).first().click();
  await sleep(900);
  await a.screenshot({ path: `${SHOTS}/admin-cases.png` });
  log('admin-cases OK');

  // Редактор нового кейса
  await a.locator('button:has-text("+ Создать кейс")').first().click();
  await sleep(800);
  await a.screenshot({ path: `${SHOTS}/admin-case-editor.png` });
  log('admin-case-editor OK');
  await acx.close();

  /* ==================== ТВ ==================== */
  const tv = await browser.newContext({ viewport: { width: 1440, height: 810 } });
  const t = await tv.newPage();
  t.on('pageerror', e => log('TV pageerror:', String(e).slice(0, 200)));
  await t.goto('http://localhost:5173/tv/', { waitUntil: 'networkidle', timeout: 45000 });
  await sleep(2200);
  await t.screenshot({ path: `${SHOTS}/tv-lobby.png` });
  log('tv-lobby OK');

  // Панель озвучки (кнопка «Голос» в шапке ТВ)
  const gear = t.locator('button:has-text("Голос")').first();
  if (await gear.count()) {
    await gear.click();
    await sleep(900);
    await t.screenshot({ path: `${SHOTS}/tv-voice-panel.png` });
    log('tv-voice-panel OK');
  } else {
    log('tv gear not found');
  }
  await tv.close();

  await browser.close();
  log('ALL SHOTS DONE');
}

main().catch(e => { console.error('SHOTS FAIL:', e); process.exit(1); });
