// Продолжение визуального прогона r23: play (церемония, лотерея) + админка (кейсы).
import { createRequire } from 'node:module';

const reqGlobal = createRequire('/home/z/.npm-global/lib/noop.js');
const { chromium } = reqGlobal('playwright');

const BASE = 'http://localhost:3000';
const SHOTS = '/home/z/my-project/adyge/data/shots';

const log = (...a) => console.log('[shots2]', ...a);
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
  const admin = await apiLogin('/api/admin/login', { nickname: 'admin', pin: '4321' });
  const player = await apiLogin('/api/auth/login', { nickname: 'QA_Игрок', pin: '1234', deviceId: 'qa-device-1' });
  const adminToken = admin.cookies['adyge_admin'];
  const playerToken = player.cookies['adyge_session'];

  const browser = await chromium.launch();

  /* ==================== PLAY ==================== */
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

  await p.getByText('Аульский кейс', { exact: false }).first().click();
  await sleep(1100);
  await p.screenshot({ path: `${SHOTS}/r23-play-case-detail.png` });
  log('r23-play-case-detail OK');

  // Церемония кейса: тряска 850мс → лента 4200мс → приз
  await p.locator('button:has-text("Открыть за 1 ключ")').first().click();
  await sleep(500);
  await p.screenshot({ path: `${SHOTS}/r23-play-ceremony-open.png` });
  await sleep(2200);
  await p.screenshot({ path: `${SHOTS}/r23-play-ceremony-spin.png` });
  await sleep(2800);
  await p.screenshot({ path: `${SHOTS}/r23-play-ceremony-reveal.png` });
  log('r23-play-ceremony OK');
  await p.locator('button:has-text("Забрать")').first().click();
  await sleep(700);
  await p.locator('button:has-text("← Назад")').first().click();
  await sleep(700);

  // Лотерея: тряска 850 + рулетка 2400 → reveal ~3.3с
  await p.getByText('Лотерея аула', { exact: false }).first().click();
  await sleep(1000);
  await p.locator('button:has-text("Купить билет и открыть")').first().click();
  await sleep(1900);
  await p.screenshot({ path: `${SHOTS}/r23-play-lottery-roulette.png` });
  await sleep(1900);
  await p.screenshot({ path: `${SHOTS}/r23-play-lottery-reveal.png` });
  log('r23-play-lottery OK');
  await p.locator('button:has-text("Забрать")').first().click().catch(() => {});
  await phone.close();

  /* ==================== ADMIN ==================== */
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
  await sleep(1800);
  await a.screenshot({ path: `${SHOTS}/r23-admin-simulator.png` });
  log('r23-admin-simulator OK');

  // Редактор шагов
  await a.locator('button:has-text("Редактор")').first().click();
  await sleep(900);
  await a.screenshot({ path: `${SHOTS}/r23-admin-editor.png` });
  await a.evaluate(() => window.scrollBy(0, 900));
  await sleep(500);
  await a.screenshot({ path: `${SHOTS}/r23-admin-editor-scrolled.png` });
  log('r23-admin-editor OK');

  await acx.close();
  await browser.close();
  log('ALL R23-2 SHOTS DONE');
}

main().catch(e => { console.error('SHOTS2 FAIL:', e); process.exit(1); });
