// Контрольный съезд ТВ после правок: итог (сортировка целей) + финал (заголовок разбора).
import { createRequire } from 'node:module';
const reqGlobal = createRequire('/home/z/.npm-global/lib/noop.js');
const { chromium } = reqGlobal('playwright');
const SHOTS = '/home/z/my-project/adyge/data/shots';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = (...a) => console.log('[check]', ...a);

async function waitForText(page, text, timeoutMs = 420000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if (await page.getByText(text, { exact: false }).first().isVisible()) return true; } catch {}
    await sleep(1000);
  }
  return false;
}

async function main() {
  const browser = await chromium.launch();
  const tv = await browser.newContext({ viewport: { width: 1440, height: 810 } });
  const t = await tv.newPage();
  await t.goto('http://localhost:5173/tv/', { waitUntil: 'networkidle', timeout: 45000 });
  await sleep(2000);

  if (await waitForText(t, 'РАСКЛАД ГОЛОСОВ')) {
    await sleep(900);
    await t.screenshot({ path: `${SHOTS}/r23b-tv-vote-result.png` });
    log('result OK');
  } else log('!! нет итога');

  if (await waitForText(t, 'РАЗБОР МАТЧА', 120000)) {
    await sleep(1600);
    await t.screenshot({ path: `${SHOTS}/r23b-tv-final.png` });
    log('final OK');
  } else log('!! нет финала');
  await tv.close();
  await browser.close();
}
main().catch(e => { console.error('CHECK FAIL', e); process.exit(1); });
