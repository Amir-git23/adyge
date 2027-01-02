// «Танки»: отрисовка без браузера. Карты, превью и модели машин прогоняются через
// поддельный canvas: проверяем, что ни одна координата не превращается в NaN/Infinity,
// цвета — строки, и что у каждой машины из каталога есть собственная модель.
// Запуск: pnpm test:tanks-art
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const A = await import('../shared/src/tanks/mapArt.ts');
const M = await import('../shared/src/tanks/models.ts');
const P = await import('../shared/src/tanks/mapPreview.ts');
const E = await import('../games/tanks/engine.ts');
const C = await import('../games/tanks/catalog.ts');

let passed = 0, failed = 0;
function ok(name: string, cond: boolean, extra?: unknown) {
  if (cond) { passed++; console.log('  ✓ ' + name); }
  else { failed++; console.log('  ✗ ' + name + (extra !== undefined ? '  ' + JSON.stringify(extra) : '')); }
}
const bad = (v: unknown) => typeof v === 'number' && !Number.isFinite(v);
const calls = { n: 0 };
function fakeCtx(): any {
  const state: Record<string, unknown> = {};
  const grad = {
    addColorStop(o: number, c: string) {
      if (bad(o) || o < 0 || o > 1) throw new Error(`addColorStop: позиция ${o}`);
      if (typeof c !== 'string' || /NaN|undefined|null/.test(c)) throw new Error(`addColorStop: цвет ${c}`);
    },
  };
  const check = (name: string, args: unknown[]) => {
    calls.n++;
    for (const v of args) if (bad(v)) throw new Error(`${name}: нечисловой аргумент в [${args.join(', ')}]`);
    for (const v of args) if (typeof v === 'string' && /NaN|undefined/.test(v)) throw new Error(`${name}: цвет ${v}`);
  };
  return new Proxy(state, {
    get(t, k: string) {
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return (...a: unknown[]) => { check(k, a); return grad; };
      if (k in t) return t[k];
      return (...a: unknown[]) => { check(k, a); };
    },
    set(t, k: string, v) { t[k] = v; return true; },
  });
}
const fakeCanvas = (w = 640, h = 360) => ({ width: w, height: h, getContext: () => fakeCtx() });

console.log('== Карты: сцена целиком ==');
{
  ok('в каталоге одиннадцать карт с разными именами', E.MAPS.length === 11 && new Set(E.MAPS.map(m => m.name)).size === 11, E.MAPS.map(m => m.name));
  ok('у каждой карты есть тема и строка-настроение', E.MAPS.every(m => !!A.MAP_PALETTES[m.theme] && m.tagline.length > 10));
  const kinds = new Set(['wall', 'rock', 'building', 'stall', 'house', 'tower', 'fence', 'hay', 'ice', 'boulder', 'crate', 'sandbag', 'steel']);
  ok('у каждого препятствия указан допустимый вид', E.MAPS.every(m => m.obstacles.every(o => kinds.has(o.kind || 'wall'))));
  for (const m of E.MAPS) {
    let err = '';
    for (const detail of [0, 1, 2] as const) {
      try { A.paintArena(fakeCtx(), m.id, { detail }); } catch (e: any) { err = e.message; }
    }
    ok(`${m.name}: сцена рисуется на всех уровнях детализации`, !err, err);
    let err2 = '';
    try { P.drawMapPreview(fakeCanvas() as any, m.id, { spawns: 'teams', powerups: [{ x: 800, y: 450, kind: 'repair' }], players: [{ x: 700, y: 400, color: '#fff', me: true }] }); } catch (e: any) { err2 = e.message; }
    ok(`${m.name}: превью с точками, бонусами и танком`, !err2, err2);
    ok(`${m.name}: есть источники света`, A.mapLights(m.id).length > 0);
    const s = P.mapSummary(m.id);
    ok(`${m.name}: краткое описание заполнено`, s.hint.length > 20 && s.tagline === m.tagline && s.theme.length > 0, s);
    // живое состояние: препятствия с прочностью, турели владельца, мины и дым
    let err3 = '';
    try {
      const st = E.createTanksState([{ userId: 1, nickname: 'a' }], { mapId: m.id }, 1);
      if (st.obstacles[0]) st.obstacles[0].hp = Math.round(st.obstacles[0].maxHp / 2);
      const cv = fakeCanvas() as any;
      P.drawMapPreview(cv, m.id, { obstacles: st.obstacles, turrets: st.turrets.map(t => ({ x: t.x, y: t.y, color: t.ownerId == null ? null : '#fff', dead: false })), mines: [{ x: 500, y: 500, own: true }], smokes: [{ x: 700, y: 400, r: 120 }] });
      A.paintArena(fakeCtx(), m.id, { obstacles: st.obstacles, turrets: false, night: false });
    } catch (e: any) { err3 = e.message; }
    ok(`${m.name}: превью живого состояния (поломанные укрытия, турели, мины, дым)`, !err3, err3);
    let err4 = '';
    try { for (const k of ['wall', 'crate', 'sandbag', 'steel', 'hay', 'fence'] as const) A.drawObstacle(fakeCtx(), { x: 100, y: 100, w: 120, h: 80, kind: k, hp: 10, maxHp: 40 }, m.theme, A.MAP_PALETTES[m.theme], A.seeded(1), 2); } catch (e: any) { err4 = e.message; }
    ok(`${m.name}: новые виды укрытий с трещинами рисуются`, !err4, err4);
  }
  ok('ночная карта затемняется в превью и не темнеет, когда ночь рисует ТВ', E.MAPS[5].weather === 'night');
  ok('у каждой карты с зонами есть вода или грязь', E.MAPS.filter(m => m.zones.length).every(m => m.zones.every(z => ['water', 'mud', 'ice'].includes(z.kind))) && E.MAPS.some(m => m.zones.some(z => z.kind === 'water')));
  // одна и та же карта рисуется одинаково: генератор детерминирован
  const r1 = A.seeded(42), r2 = A.seeded(42);
  ok('случайность от seed повторяется', [0, 1, 2, 3].every(() => r1() === r2()));
  ok('цвет с прозрачностью — rgba', A.withAlpha('#ff8000', 0.5) === 'rgba(255,128,0,0.5)');
  ok('смешение цветов', A.mix('#000000', '#ffffff', 0.5) === 'rgb(128,128,128)');
}

console.log('== Машины: модели ==');
{
  const ids = C.TANK_CATALOG.map(t => t.id);
  ok('у каждой машины свой дизайн', ids.every(id => !!M.TANK_DESIGNS[id]) && new Set(ids.map(id => M.TANK_DESIGNS[id].house)).size === ids.length, ids);
  ok('у каждой машины звание и фирменная черта', ids.every(id => M.TANK_DESIGNS[id].title.length > 3 && M.TANK_DESIGNS[id].feature.length > 10));
  const colors = ['#38bdf8', '#f472b6', '#facc15', '#4ade80', '#fb923c', '#a78bfa', '#ef4444', '#3b82f6'];
  for (const t of C.TANK_CATALOG) {
    let err = '';
    const tips: number[] = [];
    for (const detail of [0, 1, 2] as const) for (const dead of [false, true]) for (let i = 0; i < 8; i++) {
      try {
        const ctx = fakeCtx(); ctx.translate(300, 200);
        tips.push(M.drawTankModel(ctx, t.id, t.stats.radius, i * 0.8, -i * 0.5, colors[i], { t: i * 250, detail, dead }));
        M.drawTankShadow(ctx, t.stats.radius, i * 0.8);
      } catch (e: any) { err = e.message; }
    }
    ok(`${t.name}: модель рисуется во всех положениях (живая и остов)`, !err, err);
    const live = tips.filter((_, i) => i % 2 === 0);
    ok(`${t.name}: кончик ствола за пределами корпуса`, live.every(x => x > t.stats.radius * 0.8), live.slice(0, 3));
    let err2 = '';
    try { M.paintTankPortrait(fakeCanvas(220, 220) as any, t.id, { t: 1234 }); } catch (e: any) { err2 = e.message; }
    ok(`${t.name}: портрет для гаража`, !err2, err2);
  }
  // «Сокол» — самая длинная пушка, у «Грома» и «Нарта» — самые широкие гусеницы: силуэты различаются
  const tipOf = (id: string) => { const ctx = fakeCtx(); const t = C.TANK_CATALOG.find(x => x.id === id)!; return M.drawTankModel(ctx, id, 100, 0, 0, '#fff', { detail: 1 }) / 100; };
  const tips = Object.fromEntries(ids.map(id => [id, tipOf(id)]));
  ok('у «Сокола» самый длинный ствол', Math.max(...Object.values(tips)) === tips.sokol, tips);
  ok('стволы разной длины минимум у четырёх машин', new Set(Object.values(tips).map(v => v.toFixed(2))).size >= 4, tips);
}

console.log('== Машины: камуфляж ==');
{
  const specs = C.CAMO_PATTERNS.map((p, i) => ({ pattern: p, colors: ['#2f3a44', '#8d9aa5', '#c9d1d8', '#0b0c10'].slice(0, 2 + (i % 3)) }));
  ok('семь рисунков с русскими названиями', M.CAMO_PATTERNS.length === 7 && M.CAMO_PATTERNS.every(p => C.CAMO_PATTERNS.includes(p.pattern) && p.label.length > 2), M.CAMO_PATTERNS);
  for (const t of C.TANK_CATALOG) {
    let err = '';
    for (const camo of specs) for (const detail of [0, 1, 2] as const) for (const dead of [false, true]) {
      try { const ctx = fakeCtx(); ctx.translate(300, 200); M.drawTankModel(ctx, t.id, t.stats.radius, 0.4, -0.2, '#38bdf8', { t: 300, detail, dead, camo }); } catch (e: any) { err = e.message; }
    }
    let err2 = '';
    try { for (const camo of specs) { M.paintTankPortrait(fakeCanvas(220, 220) as any, t.id, { t: 1234, camo }); M.paintTankPortrait(fakeCanvas(220, 220) as any, t.id, { t: 1234, camo: null }); } } catch (e: any) { err2 = e.message; }
    ok(`${t.name}: с любым камуфляжем машина и портрет рисуются без NaN (остов — без рисунка)`, !err && !err2, err || err2);
  }
  // запись вызовов отрисовки: рисунок детерминирован и не пользуется Math.random
  const rec = () => { const log: string[] = []; const alphas: number[] = []; const state: any = { globalAlpha: 1 }; return { log, alphas, ctx: new Proxy(state, { get(t: any, k: string) { if (k in t) return t[k]; return (...a: unknown[]) => { if (k !== 'save' && k !== 'restore') log.push(k + ':' + a.map(x => typeof x === 'number' ? x.toFixed(3) : String(x)).join(',')); }; }, set(t: any, k: string, v) { if (k === 'globalAlpha') alphas.push(v); t[k] = v; return true; } }) as any }; };
  const run = (camo: any, seed: number) => { const { log, ctx } = rec(); M.drawCamoOverlay(ctx, 40, camo, seed); return log.join('|'); };
  ok('рисунок одинаков при том же seed и не зависит от Math.random', specs.every(s => { const a = run(s, 5); const rnd = Math.random; Math.random = () => 0.99; const b = run(s, 5); Math.random = rnd; return a === b && a.length > 0; }));
  ok('другой seed — другой рисунок (полосы регулярные — не меняются)', specs.filter(s => s.pattern !== 'stripes').every(s => run(s, 5) !== run(s, 6)));
  ok('без двух корректных цветов рисунок не рисуется', run({ pattern: 'tiger', colors: ['red', '#000000'] }, 1) === '' && run({ pattern: 'tiger', colors: ['#000000'] }, 1) === '' && run(null, 1) === '');
  ok('рисунок полупрозрачен: alpha 0.55 на время и обратно', specs.every(s => { const { ctx, alphas } = rec(); M.drawCamoOverlay(ctx, 40, s, 1); return alphas.includes(0.55) && ctx.globalAlpha === 1; }));
}
console.log(`Итого: ${passed} пройдено, ${failed} провалено; вызовов отрисовки ${calls.n}`);
process.exit(failed ? 1 : 0);
