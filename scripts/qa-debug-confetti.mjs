// Диагностика конфетти: есть ли частицы в DOM, где они, какой computed style
import { createRequire } from 'node:module';
const reqGlobal = createRequire('/home/z/.npm-global/lib/noop.js');
const { chromium } = reqGlobal('playwright');
const sleep = ms => new Promise(r => setTimeout(r, ms));

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 420, height: 820 } });
// Авторизация через API + кука, как в qa-visual-shots
const login = await fetch('http://localhost:3000/api/auth/login', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ nickname: 'QA_Игрок', pin: '1234', deviceId: 'qa-device-1' }),
});
const ck = {};
for (const c of (login.headers.getSetCookie?.() || [])) {
  const [pair] = c.split(';'); const i = pair.indexOf('=');
  ck[pair.slice(0, i)] = pair.slice(i + 1);
}
if (!ck['adyge_session']) throw new Error('нет сессии: ' + login.status + ' ' + JSON.stringify(ck));
await ctx.addCookies([{ name: 'adyge_session', value: ck['adyge_session'], url: 'http://localhost:5174' }]);
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push(String(e).slice(0, 300)));
await page.goto('http://localhost:5174/play/#cc-test', { waitUntil: 'domcontentloaded' });
await sleep(3500);
const modalOpen = await page.evaluate(() => !!document.body.innerText.includes('КОЛЛЕКТИВНЫЙ КЕЙС ОТКРЫТ'));
const info = await page.evaluate(() => {
  const styleTags = [...document.querySelectorAll('style')].map(s => s.textContent.slice(0, 60));
  const hasKeyframes = styleTags.some(t => t.includes('aul-confetti'));
  // все элементы с анимацией
  const all = [...document.querySelectorAll('div')];
  const anim = all.filter(d => (getComputedStyle(d).animationName || '') === 'aul-confetti');
  const sample = anim.slice(0, 4).map(d => {
    const cs = getComputedStyle(d);
    const r = d.getBoundingClientRect();
    return {
      tx: cs.getPropertyValue('--tx'), rot: cs.getPropertyValue('--rot'),
      animDur: cs.animationDuration, animDelay: cs.animationDelay,
      opacity: cs.opacity, transform: cs.transform.slice(0, 60),
      rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
      bg: cs.backgroundColor,
    };
  });
  return { hasKeyframes, count: anim.length, sample, errors: window.__errs || null };
});
console.log(JSON.stringify({ modalOpen, info, pageErrors: errors }, null, 2));
await browser.close();
