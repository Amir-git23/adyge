// QA-скриншоты запроса 23: ТВ (стрелки голосования, итог, разбор матча, эмодзи-пузыри),
// play (церемония кейса, рулетка лотереи), админка (кейсы: карточка, редактор, симулятор).
// Запуск: сервер + 3 vite должны быть на :3000/:5173/:5174/:5175, драйвер матча в фоне.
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

async function waitForText(page, text, timeoutMs = 300000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      if (await page.getByText(text, { exact: false }).first().isVisible()) return true;
    } catch {}
    await sleep(1000);
  }
  return false;
}

async function main() {
  const admin = await apiLogin('/api/admin/login', { nickname: 'admin', pin: '4321' });
  const player = await apiLogin('/api/auth/login', { nickname: 'QA_Игрок', pin: '1234', deviceId: 'qa-device-1' });
  const adminToken = admin.cookies['adyge_admin'];
  const playerToken = player.cookies['adyge_session'];
  if (!adminToken || !playerToken) throw new Error('куки не получены: ' + JSON.stringify({ admin: Object.keys(admin.cookies), player: Object.keys(player.cookies) }));

  const browser = await chromium.launch();

  /* ==================== ТВ: голосование стрелками → итог → разбор ==================== */
  const tv = await browser.newContext({ viewport: { width: 1440, height: 810 } });
  const t = await tv.newPage();
  t.on('pageerror', e => log('TV pageerror:', String(e).slice(0, 200)));
  await t.goto('http://localhost:5173/tv/', { waitUntil: 'networkidle', timeout: 45000 });
  await sleep(2500);
  await t.screenshot({ path: `${SHOTS}/r23-tv-lobby.png` });
  log('r23-tv-lobby OK');

  // Стрелки: живое голосование (рано — есть «думает…»)
  if (await waitForText(t, 'КТО ЗА КОГО', 420000)) {
    await sleep(1200);
    await t.screenshot({ path: `${SHOTS}/r23-tv-voting-early.png` });
    log('r23-tv-voting-early OK');
    // Стрелки с накопившимися голосами
    await sleep(7000);
    await t.screenshot({ path: `${SHOTS}/r23-tv-voting-arrows.png` });
    log('r23-tv-voting-arrows OK');
    // Живые эмодзи-пузыри (вторая волна приходит от драйвера в голосовании)
    await sleep(4000);
    await t.screenshot({ path: `${SHOTS}/r23-tv-emotes.png` });
    log('r23-tv-emotes OK');
  } else { log('!! голосование не дождались'); }

  // Чистый экран ИТОГО ГОЛОСОВАНИЯ
  if (await waitForText(t, 'ИТОГ ГОЛОСОВАНИЯ', 90000)) {
    await sleep(800);
    await t.screenshot({ path: `${SHOTS}/r23-tv-vote-result.png` });
    log('r23-tv-vote-result OK');
  } else { log('!! итог не дождались'); }

  // Финал: победитель + разбор матча
  if (await waitForText(t, 'РАЗБОР МАТЧА', 120000)) {
    await sleep(1500);
    await t.screenshot({ path: `${SHOTS}/r23-tv-final.png` });
    log('r23-tv-final OK');
    await sleep(11000); // прокрутка разбора уехала вниз
    await t.screenshot({ path: `${SHOTS}/r23-tv-final-scrolled.png` });
    log('r23-tv-final-scrolled OK');
  } else { log('!! финал не дождались'); }
  await tv.close();

  /* ==================== PLAY: церемония кейса и лотереи ==================== */
  const phone = await browser.newContext({ viewport: { width: 420, height: 820 } });
  await phone.addCookies([{ name: 'adyge_session', value: playerToken, url: 'http://localhost:5174' }]);
  const p = await phone.newPage();
  p.on('pageerror', e => log('PLAY pageerror:', String(e).slice(0, 200)));

  await p.goto('http://localhost:5174/play/', { waitUntil: 'networkidle', timeout: 45000 });
  await sleep(1800);
  await p.locator('button:has-text("Инвентарь")').first().click();
  await sleep(900);
  await p.locator('button:has-text("Кейсы и ключи")').first().click();
  await sleep(900);
  await p.screenshot({ path: `${SHOTS}/r23-play-cases-list.png` });
  log('r23-play-cases-list OK');

  const caseCard = p.locator('button:has-text("Аульский кейс"), div:has-text("Аульский кейс")').first();
  await caseCard.click();
  await sleep(1100);
  await p.screenshot({ path: `${SHOTS}/r23-play-case-detail.png` });
  log('r23-play-case-detail OK');

  // Церемония: тряска → лента → приз (новые тайминги: 850мс тряска, 4200мс лента)
  await p.locator('button:has-text("Открыть за 1 ключ")').first().click();
  await sleep(500);
  await p.screenshot({ path: `${SHOTS}/r23-play-ceremony-open.png` });
  await sleep(2200);
  await p.screenshot({ path: `${SHOTS}/r23-play-ceremony-spin.png` });
  await sleep(2600);
  await p.screenshot({ path: `${SHOTS}/r23-play-ceremony-reveal.png` });
  log('r23-play-ceremony OK');
  await p.locator('button:has-text("Забрать")').first().click();
  await sleep(700);
  await p.locator('button:has-text("← Назад")').first().click();
  await sleep(700);

  // Лотерея: рулетка по кругу (тряска 850 + лента 2400 → reveal ~3.3с)
  await p.locator('button:has-text("Лотерея аула")').first().click();
  await sleep(1000);
  await p.locator('button:has-text("Купить билет и открыть")').first().click();
  await sleep(1900);
  await p.screenshot({ path: `${SHOTS}/r23-play-lottery-roulette.png` });
  await sleep(1900);
  await p.screenshot({ path: `${SHOTS}/r23-play-lottery-reveal.png` });
  log('r23-play-lottery OK');
  await p.locator('button:has-text("Забрать")').first().click().catch(() => {});
  await phone.close();

  /* ==================== ADMIN: кейсы — карточка, редактор, симулятор ==================== */
  const acx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  await acx.addCookies([{ name: 'adyge_admin', value: adminToken, url: 'http://localhost:5175' }]);
  const a = await acx.newPage();
  a.on('pageerror', e => log('ADMIN pageerror:', String(e).slice(0, 200)));

  await a.goto('http://localhost:5175/admin/', { waitUntil: 'networkidle', timeout: 45000 });
  await sleep(1500);
  await a.locator('button:has-text("Кейсы")').filter({ hasNotText: 'Коллективные' }).first().click();
  await sleep(900);
  await a.screenshot({ path: `${SHOTS}/r23-admin-cases.png` });
  log('r23-admin-cases OK');

  // Симулятор-гистограмма
  await a.locator('button:has-text("Наудачу")').first().click();
  await sleep(700);
  await a.locator('button:has-text("Открыть ×1")').first().click();
  await sleep(1600);
  await a.screenshot({ path: `${SHOTS}/r23-admin-simulator.png` });
  log('r23-admin-simulator OK');

  // Редактор (шаги 1-4)
  await a.locator('button:has-text("Редактор")').first().click();
  await sleep(900);
  await a.screenshot({ path: `${SHOTS}/r23-admin-editor.png` });
  await a.evaluate(() => window.scrollBy(0, 900));
  await sleep(500);
  await a.screenshot({ path: `${SHOTS}/r23-admin-editor-scrolled.png` });
  log('r23-admin-editor OK');

  // Форма нового кейса
  await a.locator('button:has-text("Закрыть")').first().click().catch(() => {});
  await sleep(600);
  await a.locator('button:has-text("+ Создать кейс")').first().click();
  await sleep(900);
  await a.screenshot({ path: `${SHOTS}/r23-admin-new-case.png` });
  log('r23-admin-new-case OK');
  await acx.close();

  await browser.close();
  log('ALL R23 SHOTS DONE');
}

main().catch(e => { console.error('SHOTS FAIL:', e); process.exit(1); });
