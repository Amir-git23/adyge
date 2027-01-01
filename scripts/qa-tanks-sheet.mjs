// Лист моделей «Танков» для визуальной проверки: все машины крупно (в фирменном цвете
// и в цвете игрока), обломок и превью всех карт на одном листе. Нужен запущенный
// vite dev сервер клиента ТВ (порт 5173): node scripts/qa-tanks-sheet.mjs [out.png] [url]
import { createRequire } from 'node:module';
import path from 'node:path';

const OUT = path.resolve(process.argv[2] || 'data/shots/tanks-sheet.png');
const URL0 = process.argv[3] || 'http://127.0.0.1:5173/tv/#nointro';
let chromium;
for (const p of ['/home/z/.npm-global/lib/noop.js', import.meta.url, path.resolve('package.json')]) {
  try { ({ chromium } = createRequire(p)('playwright')); } catch {}
}
if (!chromium) { console.error('нужен playwright'); process.exit(2); }
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1800, height: 1500 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(URL0, { waitUntil: 'networkidle' });
await page.waitForTimeout(1500);
const ROOT = path.resolve(new URL('.', import.meta.url).pathname, '..');
const info = await page.evaluate(async (base) => {
  const fs = (rel) => import(document.baseURI.replace(/(\/tv\/).*|\/$/, '$1') + '@fs' + rel);
  const M = await fs(base + '/shared/src/tanks/models.ts');
  const A = await fs(base + '/shared/src/tanks/mapArt.ts');
  const P = await fs(base + '/shared/src/tanks/mapPreview.ts');
  const C = await fs(base + '/games/tanks/catalog.ts');
  const cv = document.createElement('canvas'); cv.width = 1800; cv.height = 1500;
  cv.style.cssText = 'position:fixed;left:0;top:0;z-index:99999';
  document.body.appendChild(cv);
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#0d1119'; ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.font = '600 15px system-ui, sans-serif';
  const tanks = C.TANK_CATALOG;
  // ряд 1: фирменный цвет; ряд 2: цвет игрока; ряд 3: остов + вид в бою (мелко)
  const colors = ['#38bdf8', '#f472b6', '#facc15', '#4ade80', '#fb923c', '#a78bfa'];
  tanks.forEach((t, i) => {
    const x = 60 + i * 290, d = M.TANK_DESIGNS[t.id];
    const tile = (y, color, extra) => {
      ctx.save(); ctx.translate(x + 110, y + 110);
      ctx.fillStyle = 'rgba(255,255,255,0.03)'; ctx.beginPath(); ctx.roundRect(-125, -125, 250, 250, 18); ctx.fill();
      ctx.translate(6, 8); ctx.rotate(-Math.PI / 2); ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.beginPath(); ctx.roundRect(-72, -58, 144, 116, 22); ctx.fill(); ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.save(); ctx.translate(x + 110, y + 110);
      M.drawTankModel(ctx, t.id, 84, -Math.PI / 2, -Math.PI / 2 + (extra?.sweep ?? 0.4), color, { t: 1200, detail: 2, dead: !!extra?.dead });
      ctx.restore();
      ctx.fillStyle = d.accent; ctx.font = '700 17px system-ui, sans-serif'; ctx.fillText(`${t.name} — ${d.title}`, x - 5, y + 258);
      ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.font = '500 13px system-ui, sans-serif'; ctx.fillText(d.feature, x - 5, y + 278);
      ctx.restore();
    };
    tile(40, d.house, {});
    tile(350, colors[i], { sweep: -0.3 });
    // остов и «боевой» размер
    ctx.save(); ctx.translate(x + 60, 700); ctx.fillStyle = 'rgba(255,255,255,0.03)'; ctx.beginPath(); ctx.roundRect(-55, -55, 110, 110, 12); ctx.fill();
    M.drawTankShadow(ctx, t.stats.radius, 0.3); M.drawTankModel(ctx, t.id, t.stats.radius, 0.3, 0.9, colors[i], { t: 500, detail: 1 }); ctx.restore();
    ctx.save(); ctx.translate(x + 170, 700); ctx.fillStyle = 'rgba(255,255,255,0.03)'; ctx.beginPath(); ctx.roundRect(-55, -55, 110, 110, 12); ctx.fill();
    M.drawTankModel(ctx, t.id, t.stats.radius, -0.4, 2.4, colors[i], { t: 500, detail: 1, dead: true }); ctx.restore();
  });
  ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.font = '600 13px system-ui, sans-serif';
  ctx.fillText('фирменный цвет (гараж, магазин, админка)', 60, 30); ctx.fillText('цвет игрока (бой)', 60, 340); ctx.fillText('в бою (боевой размер) и остов', 60, 628);
  // карты
  const maps = A.mapById(0) ? [0, 1, 2, 3, 4] : [0];
  for (let i = 0; i < maps.length; i++) {
    const c = document.createElement('canvas'); c.width = 640; c.height = 360;
    P.drawMapPreview(c, maps[i], { spawns: i % 2 ? 'teams' : 'ffa' });
    ctx.drawImage(c, 40 + (i % 3) * 590, 800 + Math.floor(i / 3) * 350, 560, 315);
    const sm = A.mapSummary(maps[i]);
    ctx.fillStyle = '#fff'; ctx.font = '700 16px system-ui, sans-serif'; ctx.fillText(`${sm.name} · ${sm.theme}`, 50 + (i % 3) * 590, 790 + Math.floor(i / 3) * 350);
  }
  return { tanks: tanks.length, maps: Object.keys(A.MAP_PALETTES).length };
}, ROOT);
await page.screenshot({ path: OUT });
console.log(JSON.stringify({ info, errors, out: OUT }));
await browser.close();
