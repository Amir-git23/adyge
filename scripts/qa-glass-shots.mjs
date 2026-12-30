// Визуальный QA «жидкого стекла»: скриншоты телефона, ТВ и админки со стеклом и без него.
// Запуск при поднятом сервере (pnpm start) и собранных клиентах (pnpm build):
//   node scripts/qa-glass-shots.mjs [outdir] [base]
// Скриншоты: <outdir>/{play,tv,admin}-*.png. В конце профили стекла восстанавливаются.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const OUT = path.resolve(process.argv[2] || 'data/shots/glass');
const BASE = process.argv[3] || 'http://localhost:3000';
fs.mkdirSync(OUT, { recursive: true });

let chromium;
for (const p of ['/home/z/.npm-global/lib/noop.js', import.meta.url, path.resolve('server/package.json'), path.resolve('package.json')]) {
  try { ({ chromium } = createRequire(p)('playwright')); break; } catch {}
}
if (!chromium) { console.error('playwright не найден: npm i -g playwright && npx playwright install chromium'); process.exit(2); }

const log = (...a) => console.log('[glass]', ...a);
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function api(method, url, body, cookie) {
  const res = await fetch(BASE + url, {
    method, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${url}: ${res.status} ${JSON.stringify(data)}`);
  const cookies = {};
  for (const c of (res.headers.getSetCookie?.() || [])) { const [pair] = c.split(';'); const i = pair.indexOf('='); cookies[pair.slice(0, i)] = pair.slice(i + 1); }
  return { data, cookies };
}

async function main() {
  const admin = await api('POST', '/api/admin/login', { nickname: 'admin', pin: process.env.ADMIN_PIN || '4321' });
  let player;
  try { player = await api('POST', '/api/auth/login', { nickname: 'QA_Стекло', pin: '1234', deviceId: 'qa-glass-device' }); }
  catch { player = await api('POST', '/api/auth/register', { nickname: 'QA_Стекло', pin: '1234', deviceId: 'qa-glass-device' }); }
  const cookie = (name, value, path = '/') => ({ name, value, url: BASE.replace(/\/$/, '') + path });
  const browser = await chromium.launch();
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  await ctx.addCookies([cookie('adyge_session', player.cookies.adyge_session, '/play')]);
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(`play: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') errors.push(`play console: ${m.text()}`); });

  const appearance = async (patch) => (await api('PATCH', '/api/admin/settings/appearance', patch, `adyge_admin=${admin.cookies.adyge_admin}`)).glass;

  async function shot(name) { await page.screenshot({ path: path.join(OUT, name + '.png') }); log('shot', name); }

  // ---------- Телефон ----------
  await page.goto(BASE + '/play/', { waitUntil: 'networkidle' });
  await sleep(4500); // заставка
  await shot('play-main');
  const tap = async (label) => {
    const b = page.locator('nav button', { hasText: label }).first();
    if (await b.count()) { await b.click(); await sleep(900); return true; }
    log('  (нет вкладки', label, ')'); return false;
  };
  if (await tap('Магазин')) await shot('play-shop');
  if (await tap('Инвентарь')) await shot('play-inventory');
  if (await tap('Профиль')) await shot('play-profile');
  const state = await page.evaluate(() => ({
    lg: document.querySelectorAll('.lg').length, html: document.documentElement.getAttribute('data-lg'),
    backdrop: getComputedStyle(document.documentElement).getPropertyValue('--lg-backdrop').trim(),
    quality: getComputedStyle(document.documentElement).getPropertyValue('--lg-quality').trim(),
    defs: !!document.getElementById('lg-defs'), style: !!document.getElementById('lg-style'),
  }));
  log('play state', JSON.stringify(state));

  // ---------- ТВ ----------
  const tv = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  tv.on('pageerror', e => errors.push(`tv: ${e.message}`));
  tv.on('console', m => { if (m.type() === 'error') errors.push(`tv console: ${m.text()}`); });
  const skipIntro = async (p) => {
    await sleep(1200);
    const skip = p.locator('text=Пропустить').first();
    if (await skip.count()) { await skip.click().catch(() => {}); }
    await sleep(2500);
  };
  await tv.goto(BASE + '/tv/', { waitUntil: 'networkidle' });
  await skipIntro(tv);
  await tv.screenshot({ path: path.join(OUT, 'tv-lobby.png') }); log('shot tv-lobby');
  const tvState = await tv.evaluate(() => ({
    lg: document.querySelectorAll('.lg').length, backdrop: getComputedStyle(document.documentElement).getPropertyValue('--lg-backdrop').trim(),
    quality: getComputedStyle(document.documentElement).getPropertyValue('--lg-quality').trim(),
  }));
  log('tv state', JSON.stringify(tvState));
  // FPS на ТВ (headless без GPU — только индикатор относительной нагрузки, не показатель ноутбука)
  const fps = async (p) => p.evaluate(() => new Promise(r => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(f); else r(Math.round(n / 2)); }; requestAnimationFrame(f); }));
  log('tv fps (headless, high)', await fps(tv));

  // ---------- Админка ----------
  const actx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await actx.addCookies([cookie('adyge_admin', admin.cookies.adyge_admin, '/admin')]);
  const ap = await actx.newPage();
  ap.on('pageerror', e => errors.push(`admin: ${e.message}`));
  ap.on('console', m => { if (m.type() === 'error') errors.push(`admin console: ${m.text()}`); });
  await ap.goto(BASE + '/admin/', { waitUntil: 'networkidle' });
  await sleep(2000);
  await ap.screenshot({ path: path.join(OUT, 'admin-overview-light.png') }); log('shot admin-overview-light');
  const settings = ap.locator('button', { hasText: 'Настройки' }).first();
  if (await settings.count()) { await settings.click(); await sleep(1200); }
  await ap.screenshot({ path: path.join(OUT, 'admin-settings-light.png'), fullPage: false }); log('shot admin-settings-light');
  const glassSection = ap.locator('text=Жидкое стекло').first();
  if (await glassSection.count()) { await glassSection.scrollIntoViewIfNeeded(); await sleep(800); await ap.screenshot({ path: path.join(OUT, 'admin-glass-settings.png') }); log('shot admin-glass-settings'); }
  // тёмная тема «вечер»
  const themeBtn = ap.locator('button[aria-label="Переключить тему"]').first();
  if (await themeBtn.count()) { await themeBtn.click(); await sleep(1200); }
  await ap.screenshot({ path: path.join(OUT, 'admin-glass-dark.png') }); log('shot admin-glass-dark');
  const adminState = await ap.evaluate(() => ({
    lg: document.querySelectorAll('.lg').length, backdrop: getComputedStyle(document.documentElement).getPropertyValue('--lg-backdrop').trim(),
    quality: getComputedStyle(document.documentElement).getPropertyValue('--lg-quality').trim(),
  }));
  log('admin state', JSON.stringify(adminState));

  // ---------- Стекло выключено (сравнение) ----------
  await appearance({ play: { enabled: false }, tv: { enabled: false }, admin: { enabled: false } });
  await page.reload({ waitUntil: 'networkidle' }); await sleep(3500); await shot('play-main-off');
  await tv.reload({ waitUntil: 'networkidle' }); await skipIntro(tv); await tv.screenshot({ path: path.join(OUT, 'tv-lobby-off.png') }); log('shot tv-lobby-off');
  await ap.reload({ waitUntil: 'networkidle' }); await sleep(2000); await ap.screenshot({ path: path.join(OUT, 'admin-off.png') }); log('shot admin-off');

  // ---------- Пресет «Хрусталь» на ТВ — линза ----------
  await appearance({ play: { enabled: true }, tv: { enabled: true, preset: 'crystal' }, admin: { enabled: true } });
  await tv.reload({ waitUntil: 'networkidle' }); await skipIntro(tv); await tv.screenshot({ path: path.join(OUT, 'tv-lobby-crystal.png') }); log('shot tv-lobby-crystal');
  log('tv fps (headless, crystal)', await fps(tv));

  // восстановить исходные профили
  await appearance({ play: { preset: 'default' }, tv: { preset: 'default' }, admin: { preset: 'default' } });
  log('errors:', errors.length ? errors : 'нет');
  await browser.close();
}

main().catch(e => { console.error(e); process.exit(1); });
