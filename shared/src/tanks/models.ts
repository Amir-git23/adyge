/**
 * Модели машин «Танков» — вид сверху. У каждой машины свой силуэт и фирменные детали
 * по смыслу имени: золотая грива у «Аслана», вымпел и полосы ветра у «Ветра», молния
 * у «Шторма», соколиный клюв и дальняя пушка у «Сокола», круглый щит и зелёное знамя
 * у «Нарта», громовые кольца и осадное орудие у «Грома».
 *
 * Цвет корпуса — цвет игрока (в командах — цвет команды), поэтому на поле машину
 * всегда можно узнать; фирменные детали при этом остаются. В гараже и магазине
 * корпус окрашен в «фирменный» цвет машины (design.house).
 *
 * Одна и та же отрисовка работает на ТВ, в гараже на телефоне и в карточках админки.
 */
import { seeded, shade, withAlpha } from './mapArt.ts';
import type { CamoPattern, CamoSpec } from '../../../games/tanks/catalog.ts';

export interface TankDesign {
  id: string;
  /** звание машины: показывается в гараже и на карточках */
  title: string;
  /** чем машина отличается внешне */
  feature: string;
  /** цвет фирменных деталей */
  accent: string;
  /** цвет корпуса в гараже, магазине и админке */
  house: string;
}

export const TANK_DESIGNS: Record<string, TankDesign> = {
  aslan: { id: 'aslan', title: 'Царь зверей', feature: 'Золотая грива по краю башни и надёжная пушка', accent: '#fbbf24', house: '#b9893c' },
  veter: { id: 'veter', title: 'Быстрее ветра', feature: 'Антенна с вымпелом и полосы ветра на броне', accent: '#a5f3fc', house: '#3a91a6' },
  shtorm: { id: 'shtorm', title: 'Гроза флангов', feature: 'Молния на бортах, рваные экраны и топливные баки', accent: '#c084fc', house: '#4b589b' },
  sokol: { id: 'sokol', title: 'Бьёт без промаха', feature: 'Длинная снайперская пушка и соколиный клюв', accent: '#fde68a', house: '#676c76' },
  nart: { id: 'nart', title: 'Герой эпоса', feature: 'Круглый щит на башне и зелёное знамя', accent: '#f59e0b', house: '#7c5330' },
  // v5.1
  kometa: { id: 'kometa', title: 'Ракета на ходу', feature: 'Пусковая труба вместо пушки и красные полосы', accent: '#f87171', house: '#5b4a5a' },
  vulkan: { id: 'vulkan', title: 'Залп из-за холма', feature: 'Миномётная плита на корме и пороховые бочки', accent: '#fb923c', house: '#6b4a2e' },
  iskra: { id: 'iskra', title: 'Слепит и глушит', feature: 'Антенны ЭМИ и молнии на бортах', accent: '#38bdf8', house: '#2f5d7c' },
  val: { id: 'val', title: 'Стена в поле', feature: 'Мешки с песком на бортах и отвал', accent: '#d6b36a', house: '#6e6a4a' },
  grom: { id: 'grom', title: 'Удар с небес', feature: 'Громовые кольца и осадная гаубица', accent: '#fb7185', house: '#5e3d48' },
};

export function tankDesign(tankId: string): TankDesign {
  return TANK_DESIGNS[tankId] || TANK_DESIGNS.aslan;
}

export interface ModelOpts {
  /** время в мс — для живых деталей (вымпел, угли обломка) */
  t?: number;
  /** остов уничтоженной машины */
  dead?: boolean;
  /** 0 — эскиз для мелких превью, 1 — бой, 2 — крупный план */
  detail?: 0 | 1 | 2;
  /** камуфляж из гаража: рисунок поверх корпуса, цвет игрока просвечивает; null — без рисунка */
  camo?: CamoSpec | null;
}

// ─── Камуфляж ───────────────────────────────────────────────────────────────────

/** Названия рисунков для интерфейса гаража */
export const CAMO_PATTERN_LABELS: Record<CamoPattern, string> = {
  stripes: 'Полосы', spots: 'Пятна', winter: 'Зима', desert: 'Пустыня', forest: 'Лес', digital: 'Цифра', tiger: 'Тигр',
};
export const CAMO_PATTERNS: ReadonlyArray<{ pattern: CamoPattern; label: string }> = (['stripes', 'spots', 'winter', 'desert', 'forest', 'digital', 'tiger'] as CamoPattern[])
  .map(pattern => ({ pattern, label: CAMO_PATTERN_LABELS[pattern] }));

const HEX = /^#[0-9a-f]{6}$/i;
/** Только корректные цвета (#rrggbb, 2–4 шт.) — иначе рисунок не рисуем */
function camoColors(camo: CamoSpec): string[] | null {
  const cs = Array.isArray(camo?.colors) ? camo.colors.filter(c => typeof c === 'string' && HEX.test(c)).slice(0, 4) : [];
  return cs.length >= 2 ? cs : null;
}
/** Рисунок одного камуфляжа всегда одинаков: seed из его имени и цветов */
function camoSeed(camo: CamoSpec): number {
  const s = `${camo.pattern}:${Array.isArray(camo.colors) ? camo.colors.join(',') : ''}`;
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}

/**
 * Рисунок камуфляжа по площади [-1.1r .. 1.1r]² в координатах корпуса (тот же масштаб, что и корпус
 * машины). Вызывающий сам ограничивает рисунок контуром (clip) — корпус или квадратик-образец в гараже.
 * Полупрозрачно (0.55), поэтому цвет игрока остаётся виден. Детерминирован: случайность — от seed.
 */
export function drawCamoOverlay(ctx: CanvasRenderingContext2D, r: number, camo: CamoSpec, seed = 1): void {
  const cs = camoColors(camo);
  if (!cs || !(r > 0)) return;
  const rnd = seeded(seed);
  const a0 = typeof ctx.globalAlpha === 'number' && ctx.globalAlpha >= 0 ? ctx.globalAlpha : 1;
  ctx.globalAlpha = a0 * 0.55;
  const X = 1.1 * r;
  switch (camo.pattern) {
    case 'stripes': {
      // косые полосы
      const w = 0.26 * r;
      ctx.save(); ctx.rotate(-Math.PI / 4);
      for (let x = -2.2 * r, i = 0; x < 2.2 * r; x += w, i++) { ctx.fillStyle = cs[i % cs.length]; ctx.fillRect(x, -2.2 * r, w, 4.4 * r); }
      ctx.restore();
      break;
    }
    case 'spots': {
      // россыпь овалов
      for (let i = 0; i < 18; i++) {
        const rx = (0.11 + rnd() * 0.13) * r, ry = rx * (0.6 + rnd() * 0.5);
        ctx.fillStyle = cs[Math.floor(rnd() * cs.length)];
        ctx.beginPath(); ctx.ellipse((rnd() * 2 - 1) * X, (rnd() * 2 - 1) * X, rx, ry, rnd() * Math.PI, 0, Math.PI * 2); ctx.fill();
      }
      break;
    }
    case 'winter': {
      // бледная база и белые пятна снега
      ctx.fillStyle = withAlpha(cs[0], 0.75); ctx.fillRect(-X, -X, 2 * X, 2 * X);
      ctx.fillStyle = cs[1];
      for (let i = 0; i < 12; i++) { const rr = (0.14 + rnd() * 0.16) * r; ctx.beginPath(); ctx.ellipse((rnd() * 2 - 1) * X, (rnd() * 2 - 1) * X, rr, rr * (0.6 + rnd() * 0.5), rnd() * Math.PI, 0, Math.PI * 2); ctx.fill(); }
      break;
    }
    case 'desert': {
      // волны барханов вдоль корпуса
      const h = 0.3 * r, ph = rnd() * 6;
      for (let i = -2; i < 4; i++) {
        const y0 = i * h;
        ctx.fillStyle = cs[(i + 2) % cs.length];
        ctx.beginPath(); ctx.moveTo(-X, y0 + Math.sin(ph + i) * 0.06 * r);
        for (let x = -X; x <= X; x += 0.2 * r) ctx.lineTo(x, y0 + Math.sin(x / r * 3 + ph + i * 1.7) * 0.07 * r);
        for (let x = X; x >= -X; x -= 0.2 * r) ctx.lineTo(x, y0 + h + Math.sin(x / r * 3 + ph + i * 1.7) * 0.07 * r);
        ctx.closePath(); ctx.fill();
      }
      break;
    }
    case 'forest': {
      // зелёная база, поверх — бурые и тёмно-зелёные кроны
      ctx.fillStyle = withAlpha(cs[0], 0.8); ctx.fillRect(-X, -X, 2 * X, 2 * X);
      for (let i = 0; i < 14; i++) {
        const rr = (0.16 + rnd() * 0.16) * r;
        ctx.fillStyle = cs[1 + (i % (cs.length - 1))];
        ctx.beginPath(); ctx.ellipse((rnd() * 2 - 1) * X, (rnd() * 2 - 1) * X, rr, rr * (0.7 + rnd() * 0.4), rnd() * Math.PI, 0, Math.PI * 2); ctx.fill();
      }
      break;
    }
    case 'digital': {
      // мелкие квадраты «пиксельного» камуфляжа
      const s = 0.16 * r;
      for (let y = -X; y < X; y += s) for (let x = -X; x < X; x += s) {
        if (rnd() < 0.42) continue;
        ctx.fillStyle = cs[Math.floor(rnd() * cs.length)];
        ctx.fillRect(x, y, s, s);
      }
      break;
    }
    case 'tiger': {
      // тёмные волнистые полосы поперёк корпуса, рядом — тонкая вторая
      const wave = (color: string, lw: number, dx: number) => {
        ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.lineCap = 'butt';
        for (let x = -1.0 * r + dx; x <= 1.1 * r; x += 0.26 * r) {
          const ph = rnd() * 6;
          ctx.beginPath();
          for (let y = -X; y <= X + 0.001; y += 0.1 * r) { const px = x + Math.sin(y / r * 4 + ph) * 0.08 * r; if (y === -X) ctx.moveTo(px, y); else ctx.lineTo(px, y); }
          ctx.stroke();
        }
      };
      wave(cs[0], 0.1 * r, 0); wave(cs[1] || cs[0], 0.04 * r, 0.09 * r);
      break;
    }
  }
  ctx.globalAlpha = a0;
}

const TRACK = '#0e1218';
const STEEL = '#2b3543';

function rrect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath(); ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr); ctx.arcTo(x + w, y + h, x, y + h, rr); ctx.arcTo(x, y + h, x, y, rr); ctx.arcTo(x, y, x + w, y, rr); ctx.closePath();
}
function poly(ctx: CanvasRenderingContext2D, pts: Array<[number, number]>): void {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}
function circle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath(); ctx.arc(x, y, Math.max(0, r), 0, Math.PI * 2);
}

/** Контур корпуса модели (путь без заливки): им заливают цвет игрока и обрезают камуфляж */
type BodyPath = (ctx: CanvasRenderingContext2D, r: number) => void;
const bodyAslan: BodyPath = (ctx, r) => rrect(ctx, -0.86 * r, -0.5 * r, 1.72 * r, r, 0.14 * r);
const bodyVeter: BodyPath = (ctx, r) => poly(ctx, [[-0.82 * r, -0.4 * r], [0.42 * r, -0.44 * r], [0.95 * r, 0], [0.42 * r, 0.44 * r], [-0.82 * r, 0.4 * r]]);
const bodyShtorm: BodyPath = (ctx, r) => rrect(ctx, -0.88 * r, -0.42 * r, 1.76 * r, 0.84 * r, 0.12 * r);
const bodySokol: BodyPath = (ctx, r) => poly(ctx, [[-0.95 * r, -0.46 * r], [0.3 * r, -0.42 * r], [0.9 * r, 0], [0.3 * r, 0.42 * r], [-0.95 * r, 0.46 * r]]);
const bodyNart: BodyPath = (ctx, r) => rrect(ctx, -0.82 * r, -0.5 * r, 1.64 * r, r, 0.16 * r);
const bodyGrom: BodyPath = (ctx, r) => rrect(ctx, -0.84 * r, -0.54 * r, 1.68 * r, 1.08 * r, 0.14 * r);

/** Камуфляж поверх корпуса: рисунок обрезан контуром корпуса; на остове сгорает.
 *  После restore() текущий путь — не корпус (путь не входит в состояние canvas), поэтому контур строится заново */
function camoOver(ctx: CanvasRenderingContext2D, r: number, o: ModelOpts, body: BodyPath): void {
  const camo = o.camo;
  if (!camo || o.dead) return;
  ctx.save();
  body(ctx, r); ctx.clip();
  drawCamoOverlay(ctx, r, camo, camoSeed(camo));
  ctx.restore();
  body(ctx, r);
}

/** Градиент корпуса со светом из верхнего левого угла экрана (не крутится вместе с машиной) */
function bodyGrad(ctx: CanvasRenderingContext2D, r: number, rot: number, c: string, k0 = 1.32, k1 = 0.62): CanvasGradient {
  // экранное направление «верхний левый угол» переводим в повёрнутые координаты корпуса
  const cs = Math.cos(rot), sn = -Math.sin(rot);
  const L = 0.85 * r;
  const g = ctx.createLinearGradient(-L * cs + L * sn, -L * sn - L * cs, L * cs - L * sn, L * sn + L * cs);
  g.addColorStop(0, shade(c, k0)); g.addColorStop(0.55, c); g.addColorStop(1, shade(c, k1));
  return g;
}

function track(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, dead: boolean): void {
  ctx.fillStyle = dead ? '#14171c' : TRACK; rrect(ctx, x, y, w, h, h * 0.36); ctx.fill();
  ctx.fillStyle = dead ? 'rgba(255,255,255,0.04)' : 'rgba(255,255,255,0.11)'; ctx.fillRect(x + 2, y + 1.5, w - 4, h * 0.26);
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  for (let lx = x + 4; lx < x + w - 3; lx += h * 0.5) ctx.fillRect(lx, y + 2, 1.5, h - 4);
}

function wheel(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, dead: boolean): void {
  ctx.fillStyle = dead ? '#14171c' : '#151a21'; circle(ctx, x, y, r); ctx.fill();
  ctx.fillStyle = dead ? '#2a2e35' : STEEL; circle(ctx, x, y, r * 0.55); ctx.fill();
  ctx.fillStyle = dead ? '#3a3f47' : '#4a5668'; circle(ctx, x, y, r * 0.22); ctx.fill();
}

/** Кольцо треугольных «локонов» — грива */
function mane(ctx: CanvasRenderingContext2D, r0: number, r1: number, n: number, color: string): void {
  ctx.fillStyle = color;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, w = Math.PI / n * 0.62;
    poly(ctx, [[Math.cos(a - w) * r0, Math.sin(a - w) * r0], [Math.cos(a) * r1, Math.sin(a) * r1], [Math.cos(a + w) * r0, Math.sin(a + w) * r0]]); ctx.fill();
  }
}

function barrel(ctx: CanvasRenderingContext2D, x0: number, len: number, w: number, c: string, brake?: { len: number; w: number }, extra?: (tip: number) => void): number {
  ctx.fillStyle = c; rrect(ctx, x0, -w / 2, len, w, w * 0.25); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.fillRect(x0 + 2, -w / 2 + 1, len - 4, w * 0.28);
  const tip = x0 + len;
  if (brake) {
    ctx.fillStyle = shade(c, 1.25); rrect(ctx, tip - brake.len, -brake.w / 2, brake.len, brake.w, 2); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(tip - brake.len * 0.62, -brake.w / 2 + 1, brake.len * 0.16, brake.w - 2); ctx.fillRect(tip - brake.len * 0.3, -brake.w / 2 + 1, brake.len * 0.16, brake.w - 2);
  }
  extra?.(tip);
  return tip;
}

// ─── Модели: корпус в координатах корпуса (+x — нос), башня — в координатах башни ──

type Hull = (ctx: CanvasRenderingContext2D, r: number, c: string, d: TankDesign, o: ModelOpts, rot: number) => (ctx: CanvasRenderingContext2D, r: number, c: string, d: TankDesign, o: ModelOpts) => number;

const aslan: Hull = (ctx, r, c, d, o, rot) => {
  const dead = !!o.dead, acc = dead ? '#3a3f47' : d.accent;
  track(ctx, -0.9 * r, -0.76 * r, 1.8 * r, 0.27 * r, dead); track(ctx, -0.9 * r, 0.49 * r, 1.8 * r, 0.27 * r, dead);
  ctx.fillStyle = bodyGrad(ctx, r, rot, c); bodyAslan(ctx, r); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = Math.max(1, 0.045 * r); ctx.stroke();
  camoOver(ctx, r, o, bodyAslan);
  // лобовая плита и золотой шеврон
  ctx.fillStyle = 'rgba(255,255,255,0.13)'; poly(ctx, [[0.5 * r, -0.42 * r], [0.84 * r, -0.32 * r], [0.84 * r, 0.32 * r], [0.5 * r, 0.42 * r]]); ctx.fill();
  ctx.strokeStyle = acc; ctx.lineWidth = 0.07 * r; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(0.54 * r, -0.3 * r); ctx.lineTo(0.7 * r, 0); ctx.lineTo(0.54 * r, 0.3 * r); ctx.stroke();
  // выхлопные патрубки
  ctx.fillStyle = dead ? '#20242a' : '#1c222b'; rrect(ctx, -0.86 * r, -0.27 * r, 0.14 * r, 0.12 * r, 2); ctx.fill(); rrect(ctx, -0.86 * r, 0.15 * r, 0.14 * r, 0.12 * r, 2); ctx.fill();
  if (o.detail !== 0 && !dead) { ctx.fillStyle = 'rgba(255,120,60,0.7)'; circle(ctx, -0.82 * r, -0.21 * r, 0.025 * r); ctx.fill(); circle(ctx, -0.82 * r, 0.21 * r, 0.025 * r); ctx.fill(); }
  return (t, tr, tc, td, to) => {
    const dc = !!to.dead;
    mane(t, 0.52 * tr, 0.72 * tr, 16, dc ? '#3a3f47' : td.accent);
    const dome = t.createRadialGradient(-0.18 * tr, -0.18 * tr, 0.04 * tr, 0, 0, 0.56 * tr);
    dome.addColorStop(0, shade(tc, 1.45)); dome.addColorStop(0.6, tc); dome.addColorStop(1, shade(tc, 0.7));
    t.fillStyle = dome; circle(t, 0, 0, 0.54 * tr); t.fill();
    t.strokeStyle = 'rgba(0,0,0,0.6)'; t.lineWidth = Math.max(1, 0.045 * tr); t.stroke();
    t.strokeStyle = dc ? '#4a4f57' : td.accent; t.lineWidth = 0.05 * tr; circle(t, 0, 0, 0.46 * tr); t.stroke();
    t.fillStyle = 'rgba(255,255,255,0.28)'; circle(t, -0.1 * tr, -0.1 * tr, 0.15 * tr); t.fill();
    t.strokeStyle = 'rgba(0,0,0,0.35)'; t.lineWidth = 1; t.stroke();
    return barrel(t, 0.3 * tr, 0.92 * tr, 0.16 * tr, dc ? '#2a2e35' : '#1d242e', { len: 0.16 * tr, w: 0.25 * tr });
  };
};

const veter: Hull = (ctx, r, c, d, o, rot) => {
  const dead = !!o.dead, acc = dead ? '#3a3f47' : d.accent;
  wheel(ctx, 0.46 * r, -0.58 * r, 0.19 * r, dead); wheel(ctx, -0.48 * r, -0.58 * r, 0.19 * r, dead); wheel(ctx, 0.46 * r, 0.58 * r, 0.19 * r, dead); wheel(ctx, -0.48 * r, 0.58 * r, 0.19 * r, dead);
  ctx.fillStyle = bodyGrad(ctx, r, rot, c, 1.38, 0.6);
  bodyVeter(ctx, r); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = Math.max(1, 0.04 * r); ctx.stroke();
  camoOver(ctx, r, o, bodyVeter);
  // борта в фирменный цвет и полосы ветра
  ctx.fillStyle = withAlpha(acc, dead ? 0.2 : 0.75); ctx.fillRect(-0.74 * r, -0.42 * r, 1.1 * r, 0.07 * r); ctx.fillRect(-0.74 * r, 0.35 * r, 1.1 * r, 0.07 * r);
  if (o.detail !== 0) {
    ctx.strokeStyle = `rgba(255,255,255,${dead ? 0.12 : 0.5})`; ctx.lineWidth = 0.04 * r; ctx.lineCap = 'round';
    for (const [y0, y1] of [[-0.22, -0.14], [-0.06, -0.02], [0.12, 0.08]]) { ctx.beginPath(); ctx.moveTo(-0.66 * r, y0 * r); ctx.quadraticCurveTo(-0.2 * r, (y0 - 0.1) * r, 0.26 * r, y1 * r); ctx.stroke(); }
  }
  // антенна с вымпелом
  const t = o.t || 0, wave = Math.sin(t / 140) * 0.05 * r;
  ctx.strokeStyle = dead ? '#3a3f47' : '#c9d3df'; ctx.lineWidth = Math.max(1, 0.03 * r); ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-0.74 * r, -0.3 * r); ctx.lineTo(-1.3 * r, -0.52 * r); ctx.stroke();
  ctx.fillStyle = acc; poly(ctx, [[-1.3 * r, -0.52 * r], [-1.06 * r, -0.46 * r + wave], [-1.28 * r, -0.38 * r]]); ctx.fill();
  return (tc, tr, tcc, td, to) => {
    const dc = !!to.dead;
    // угловатая башенка-шестигранник
    const pts: Array<[number, number]> = [];
    for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + (i / 6) * Math.PI * 2; pts.push([Math.cos(a) * 0.37 * tr - 0.04 * tr, Math.sin(a) * 0.37 * tr]); }
    const g = tc.createLinearGradient(-0.3 * tr, -0.3 * tr, 0.3 * tr, 0.3 * tr); g.addColorStop(0, shade(tcc, 1.35)); g.addColorStop(1, shade(tcc, 0.7));
    tc.fillStyle = g; poly(tc, pts); tc.fill(); tc.strokeStyle = 'rgba(0,0,0,0.6)'; tc.lineWidth = Math.max(1, 0.04 * tr); tc.stroke();
    tc.fillStyle = dc ? '#2a2e35' : td.accent; poly(tc, pts.slice(2, 5)); tc.globalAlpha = 0.35; tc.fill(); tc.globalAlpha = 1;
    tc.fillStyle = 'rgba(255,255,255,0.3)'; circle(tc, -0.1 * tr, -0.08 * tr, 0.1 * tr); tc.fill();
    return barrel(tc, 0.22 * tr, 0.98 * tr, 0.1 * tr, dc ? '#2a2e35' : '#1d242e');
  };
};

const shtorm: Hull = (ctx, r, c, d, o, rot) => {
  const dead = !!o.dead, acc = dead ? '#3a3f47' : d.accent;
  track(ctx, -0.84 * r, 0.5 * r, 1.68 * r, 0.18 * r, dead); track(ctx, -0.84 * r, -0.68 * r, 1.68 * r, 0.18 * r, dead);
  ctx.fillStyle = bodyGrad(ctx, r, rot, c, 1.3, 0.62); bodyShtorm(ctx, r); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = Math.max(1, 0.04 * r); ctx.stroke();
  camoOver(ctx, r, o, bodyShtorm);
  // рваные экраны
  ctx.fillStyle = shade(c, 0.78);
  for (const sg of [-1, 1]) {
    const pts: Array<[number, number]> = [[-0.8 * r, sg * 0.4 * r]];
    for (let i = 0; i <= 5; i++) pts.push([-0.8 * r + (i / 5) * 1.6 * r, sg * (i % 2 ? 0.56 : 0.47) * r]);
    pts.push([0.8 * r, sg * 0.4 * r]); poly(ctx, pts); ctx.fill();
  }
  // молния
  const B: Array<[number, number]> = [[-0.66, -0.26], [-0.46, -0.03], [-0.55, -0.03], [-0.42, 0.24], [-0.62, 0.01], [-0.53, 0.01]];
  if (!dead) { poly(ctx, B.map(([x, y]) => [x * r, y * r] as [number, number])); ctx.fillStyle = d.accent; ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = Math.max(0.6, 0.02 * r); ctx.stroke(); }
  // топливные баки
  for (const sg of [-1, 1]) { ctx.fillStyle = dead ? '#20242a' : STEEL; circle(ctx, -0.93 * r, sg * 0.2 * r, 0.13 * r); ctx.fill(); ctx.fillStyle = dead ? '#2a2e35' : '#b23b3b'; circle(ctx, -0.93 * r, sg * 0.2 * r, 0.05 * r); ctx.fill(); }
  return (tc, tr, tcc, td, to) => {
    const dc = !!to.dead;
    const pts: Array<[number, number]> = [];
    for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + (i / 8) * Math.PI * 2; pts.push([Math.cos(a) * 0.45 * tr, Math.sin(a) * 0.45 * tr]); }
    const g = tc.createLinearGradient(-0.4 * tr, -0.4 * tr, 0.4 * tr, 0.4 * tr); g.addColorStop(0, shade(tcc, 1.3)); g.addColorStop(1, shade(tcc, 0.75));
    tc.fillStyle = g; poly(tc, pts); tc.fill(); tc.strokeStyle = 'rgba(0,0,0,0.6)'; tc.lineWidth = Math.max(1, 0.045 * tr); tc.stroke();
    tc.strokeStyle = dc ? '#4a4f57' : td.accent; tc.lineWidth = 0.05 * tr; poly(tc, pts.map(([x, y]) => [x * 0.78, y * 0.78] as [number, number])); tc.stroke();
    tc.fillStyle = 'rgba(0,0,0,0.35)'; circle(tc, -0.1 * tr, 0.05 * tr, 0.14 * tr); tc.fill(); tc.fillStyle = 'rgba(255,255,255,0.22)'; circle(tc, -0.12 * tr, 0.03 * tr, 0.1 * tr); tc.fill();
    return barrel(tc, 0.3 * tr, 0.76 * tr, 0.15 * tr, dc ? '#2a2e35' : '#1d242e', { len: 0.15 * tr, w: 0.23 * tr });
  };
};

const sokol: Hull = (ctx, r, c, d, o, rot) => {
  const dead = !!o.dead, acc = dead ? '#3a3f47' : d.accent;
  track(ctx, -0.9 * r, 0.44 * r, 1.76 * r, 0.18 * r, dead); track(ctx, -0.9 * r, -0.62 * r, 1.76 * r, 0.18 * r, dead);
  ctx.fillStyle = bodyGrad(ctx, r, rot, c, 1.3, 0.6);
  bodySokol(ctx, r); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = Math.max(1, 0.04 * r); ctx.stroke();
  camoOver(ctx, r, o, bodySokol);
  // «оперение» на корме
  if (o.detail !== 0) {
    ctx.strokeStyle = `rgba(255,255,255,${dead ? 0.1 : 0.2})`; ctx.lineWidth = Math.max(0.8, 0.03 * r); ctx.lineCap = 'round';
    for (const yy of [-0.3, -0.15, 0, 0.15, 0.3]) { ctx.beginPath(); ctx.moveTo(-0.86 * r, 0); ctx.quadraticCurveTo(-0.66 * r, yy * r * 0.6, -0.42 * r, yy * r); ctx.stroke(); }
  }
  // соколиный клюв
  ctx.strokeStyle = acc; ctx.lineWidth = 0.065 * r; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(0.34 * r, -0.3 * r); ctx.lineTo(0.74 * r, 0); ctx.lineTo(0.34 * r, 0.3 * r); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0.26 * r, -0.2 * r); ctx.lineTo(0.5 * r, 0); ctx.lineTo(0.26 * r, 0.2 * r); ctx.stroke();
  return (tc, tr, tcc, td, to) => {
    const dc = !!to.dead;
    // длинная пушка с эжектором и дульным тормозом
    const tip = barrel(tc, 0.2 * tr, 1.5 * tr, 0.11 * tr, dc ? '#2a2e35' : '#1d242e', { len: 0.18 * tr, w: 0.21 * tr }, (tp) => {
      tc.fillStyle = dc ? '#2a2e35' : '#2b3543'; rrect(tc, tp - 0.78 * tr, -0.085 * tr, 0.2 * tr, 0.17 * tr, 2); tc.fill();
    });
    // поворотный щит с оптикой-«глазом»
    const g = tc.createLinearGradient(-0.3 * tr, -0.25 * tr, 0.3 * tr, 0.25 * tr); g.addColorStop(0, shade(tcc, 1.32)); g.addColorStop(1, shade(tcc, 0.7));
    tc.fillStyle = g; rrect(tc, -0.3 * tr, -0.24 * tr, 0.6 * tr, 0.48 * tr, 0.1 * tr); tc.fill();
    tc.strokeStyle = 'rgba(0,0,0,0.6)'; tc.lineWidth = Math.max(1, 0.045 * tr); tc.stroke();
    tc.fillStyle = dc ? '#20242a' : '#151a21'; rrect(tc, -0.16 * tr, -0.36 * tr, 0.22 * tr, 0.13 * tr, 2); tc.fill();
    tc.fillStyle = dc ? '#3a3f47' : td.accent; circle(tc, 0.02 * tr, -0.295 * tr, 0.04 * tr); tc.fill();
    tc.fillStyle = 'rgba(255,255,255,0.25)'; circle(tc, -0.1 * tr, 0.06 * tr, 0.1 * tr); tc.fill();
    return tip;
  };
};

const nart: Hull = (ctx, r, c, d, o, rot) => {
  const dead = !!o.dead, acc = dead ? '#3a3f47' : d.accent;
  track(ctx, -0.8 * r, 0.64 * r, 1.56 * r, 0.17 * r, dead); track(ctx, -0.8 * r, -0.81 * r, 1.56 * r, 0.17 * r, dead);
  ctx.fillStyle = bodyGrad(ctx, r, rot, c, 1.28, 0.64); bodyNart(ctx, r); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = Math.max(1, 0.045 * r); ctx.stroke();
  camoOver(ctx, r, o, bodyNart);
  // экраны и нож
  ctx.fillStyle = shade(c, 0.82); ctx.fillRect(-0.74 * r, -0.66 * r, 1.42 * r, 0.14 * r); ctx.fillRect(-0.74 * r, 0.52 * r, 1.42 * r, 0.14 * r);
  ctx.fillStyle = dead ? '#3a3f47' : '#9aa6b8'; rrect(ctx, 0.7 * r, -0.44 * r, 0.16 * r, 0.88 * r, 3); ctx.fill();
  if (o.detail !== 0) {
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    for (let x = -0.7 * r; x <= 0.6 * r; x += 0.16 * r) { circle(ctx, x, -0.44 * r, 0.022 * r); ctx.fill(); circle(ctx, x, 0.44 * r, 0.022 * r); ctx.fill(); }
  }
  // знамя на древке
  const t = o.t || 0, wave = Math.sin(t / 170) * 0.03 * r;
  ctx.strokeStyle = dead ? '#3a3f47' : '#5b4430'; ctx.lineWidth = Math.max(1, 0.035 * r); ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-0.68 * r, 0.28 * r); ctx.lineTo(-1.12 * r, 0.52 * r); ctx.stroke();
  ctx.fillStyle = dead ? '#2a2e35' : '#1d8a4b';
  poly(ctx, [[-1.12 * r, 0.52 * r], [-1.12 * r - 0.34 * r, 0.52 * r + 0.04 * r + wave], [-1.12 * r - 0.3 * r, 0.52 * r + 0.3 * r + wave], [-1.12 * r, 0.52 * r + 0.26 * r]]); ctx.fill();
  if (o.detail !== 0 && !dead) {
    ctx.fillStyle = '#fbbf24';
    for (let i = 0; i < 4; i++) { circle(ctx, -1.14 * r - i * 0.075 * r, 0.56 * r + wave - 0.0 * r, 0.014 * r); ctx.fill(); }
    ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = Math.max(0.6, 0.014 * r); ctx.beginPath(); ctx.moveTo(-1.3 * r, 0.6 * r + wave); ctx.lineTo(-1.19 * r, 0.72 * r + wave); ctx.moveTo(-1.19 * r, 0.6 * r + wave); ctx.lineTo(-1.3 * r, 0.72 * r + wave); ctx.stroke();
  }
  return (tc, tr, tcc, td, to) => {
    const dc = !!to.dead;
    const dome = tc.createRadialGradient(-0.2 * tr, -0.2 * tr, 0.05 * tr, 0, 0, 0.6 * tr);
    dome.addColorStop(0, shade(tcc, 1.4)); dome.addColorStop(0.6, tcc); dome.addColorStop(1, shade(tcc, 0.68));
    tc.fillStyle = dome; circle(tc, 0, 0, 0.58 * tr); tc.fill(); tc.strokeStyle = 'rgba(0,0,0,0.6)'; tc.lineWidth = Math.max(1, 0.05 * tr); tc.stroke();
    // круглый щит наартов
    tc.strokeStyle = dc ? '#4a4f57' : td.accent; tc.lineWidth = 0.06 * tr; circle(tc, -0.04 * tr, 0.02 * tr, 0.3 * tr); tc.stroke();
    tc.fillStyle = dc ? '#20242a' : '#1f3d2a'; circle(tc, -0.04 * tr, 0.02 * tr, 0.24 * tr); tc.fill();
    tc.fillStyle = dc ? '#3a3f47' : '#fbbf24'; circle(tc, -0.04 * tr, 0.02 * tr, 0.08 * tr); tc.fill();
    tc.fillStyle = 'rgba(255,255,255,0.22)'; circle(tc, 0.26 * tr, -0.26 * tr, 0.1 * tr); tc.fill();
    return barrel(tc, 0.4 * tr, 0.62 * tr, 0.22 * tr, dc ? '#2a2e35' : '#1d242e', { len: 0.14 * tr, w: 0.31 * tr });
  };
};

const grom: Hull = (ctx, r, c, d, o, rot) => {
  const dead = !!o.dead;
  track(ctx, -0.8 * r, 0.62 * r, 1.6 * r, 0.19 * r, dead); track(ctx, -0.8 * r, -0.81 * r, 1.6 * r, 0.19 * r, dead);
  ctx.fillStyle = bodyGrad(ctx, r, rot, c, 1.26, 0.64); bodyGrom(ctx, r); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = Math.max(1, 0.045 * r); ctx.stroke();
  camoOver(ctx, r, o, bodyGrom);
  // полосы на корме
  ctx.lineCap = 'round';
  for (let i = 0; i < 2; i++) { ctx.strokeStyle = `rgba(255,255,255,${dead ? 0.06 : 0.14 - i * 0.05})`; ctx.lineWidth = 0.035 * r; ctx.beginPath(); ctx.moveTo(-0.76 * r, (-0.12 + i * 0.24) * r); ctx.lineTo(-0.6 * r, (-0.12 + i * 0.24) * r); ctx.stroke(); }
  // выхлопные патрубки
  for (const sg of [-1, 1]) { ctx.fillStyle = dead ? '#20242a' : '#1c222b'; rrect(ctx, -0.86 * r, sg * 0.36 * r - 0.05 * r, 0.18 * r, 0.1 * r, 2); ctx.fill(); ctx.fillStyle = dead ? '#2a2e35' : '#59657a'; ctx.fillRect(-0.86 * r, sg * 0.36 * r - 0.05 * r, 0.05 * r, 0.1 * r); }
  return (tc, tr, tcc, td, to) => {
    const dc = !!to.dead;
    // осадная гаубица с тормозом и противооткатными цилиндрами
    const tip = barrel(tc, 0.3 * tr, 0.98 * tr, 0.2 * tr, dc ? '#2a2e35' : '#1d242e', { len: 0.24 * tr, w: 0.31 * tr }, (tp) => {
      tc.fillStyle = 'rgba(255,255,255,0.14)'; tc.fillRect(0.34 * tr, -0.075 * tr, 0.62 * tr, 0.03 * tr); tc.fillRect(0.34 * tr, 0.045 * tr, 0.62 * tr, 0.03 * tr);
      tc.fillStyle = 'rgba(0,0,0,0.5)'; tc.fillRect(tp - 0.2 * tr, -0.155 * tr, 0.04 * tr, 0.31 * tr); tc.fillRect(tp - 0.12 * tr, -0.155 * tr, 0.04 * tr, 0.31 * tr);
    });
    // массивная вращающаяся рубка
    const g = tc.createLinearGradient(-0.5 * tr, -0.4 * tr, 0.4 * tr, 0.4 * tr); g.addColorStop(0, shade(tcc, 1.3)); g.addColorStop(0.55, tcc); g.addColorStop(1, shade(tcc, 0.66));
    tc.fillStyle = g; rrect(tc, -0.52 * tr, -0.4 * tr, 0.92 * tr, 0.8 * tr, 0.1 * tr); tc.fill();
    tc.strokeStyle = 'rgba(0,0,0,0.6)'; tc.lineWidth = Math.max(1, 0.05 * tr); tc.stroke();
    tc.fillStyle = 'rgba(255,255,255,0.12)'; tc.fillRect(-0.46 * tr, -0.34 * tr, 0.8 * tr, 0.06 * tr);
    tc.fillStyle = dc ? '#20242a' : '#151a21'; rrect(tc, -0.42 * tr, -0.14 * tr, 0.2 * tr, 0.28 * tr, 3); tc.fill();
    // громовые кольца на крыше рубки
    for (let i = 0; i < 3; i++) { tc.strokeStyle = i === 2 ? (dc ? '#4a4f57' : td.accent) : `rgba(255,255,255,${(dc ? 0.08 : 0.34) - i * 0.09})`; tc.lineWidth = 0.045 * tr; tc.beginPath(); tc.arc(-0.16 * tr, 0, (0.09 + i * 0.075) * tr, 0, Math.PI * 2); tc.stroke(); }
    return tip;
  };
};

const MODELS: Record<string, Hull> = { aslan, veter, shtorm, sokol, nart, grom, kometa: shtorm, vulkan: grom, iskra: veter, val: nart };

/**
 * Рисует машину с центром в (0, 0) текущей системы координат. `r` — радиус машины
 * (из характеристик), `hullAngle` — куда повёрнут корпус, `turretAngle` — куда смотрит
 * башня. Возвращает расстояние от центра до кончика ствола — туда рисуют вспышку выстрела.
 */
export function drawTankModel(ctx: CanvasRenderingContext2D, tankId: string, r: number, hullAngle: number, turretAngle: number, color: string, opts: ModelOpts = {}): number {
  const d = tankDesign(tankId);
  const c = opts.dead ? '#2b2f36' : color;
  const model = MODELS[d.id] || aslan;
  const detail = opts.detail ?? 1;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.rotate(hullAngle);
  const turret = model(ctx, r, c, d, { ...opts, detail }, hullAngle);
  ctx.restore();
  ctx.save();
  ctx.rotate(turretAngle);
  const tip = turret(ctx, r, c, d, { ...opts, detail });
  ctx.restore();
  if (opts.dead) {
    // угли на остове
    const t = opts.t || 0;
    ctx.fillStyle = `rgba(255,110,50,${0.35 + 0.25 * Math.sin(t / 120)})`;
    circle(ctx, 0.2 * r, -0.1 * r, 0.06 * r); ctx.fill(); circle(ctx, -0.3 * r, 0.2 * r, 0.045 * r); ctx.fill(); circle(ctx, -0.1 * r, -0.3 * r, 0.035 * r); ctx.fill();
  }
  return tip * r;
}

/** Тень под машиной (в экранных координатах, до поворота) */
export function drawTankShadow(ctx: CanvasRenderingContext2D, r: number, hullAngle: number): void {
  ctx.save(); ctx.rotate(hullAngle);
  ctx.fillStyle = 'rgba(0,0,0,0.38)'; rrect(ctx, -1.0 * r + 6, -0.78 * r + 9, 2.0 * r, 1.56 * r, 0.3 * r); ctx.fill();
  ctx.restore();
}

/**
 * Портрет машины для гаража, магазина и админки: корпус смотрит вверх, башня плавно
 * «осматривается» (зависит от t), снизу — мягкое пятно фирменного цвета.
 */
export function paintTankPortrait(canvas: HTMLCanvasElement, tankId: string, opts: { t?: number; color?: string; sweep?: boolean; camo?: CamoSpec | null } = {}): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const d = tankDesign(tankId);
  const W = canvas.width, H = canvas.height;
  const s = Math.min(W, H);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  const cx = W / 2, cy = H / 2 + s * 0.02;
  // подсветка-пьедестал
  const g = ctx.createRadialGradient(cx, cy, s * 0.05, cx, cy, s * 0.5);
  g.addColorStop(0, withAlpha(d.house, 0.45)); g.addColorStop(0.6, withAlpha(d.house, 0.12)); g.addColorStop(1, withAlpha(d.house, 0));
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const t = opts.t ?? 800;
  const sweep = opts.sweep === false ? 0 : Math.sin(t / 900) * 0.55;
  const r = s * 0.3;
  ctx.translate(cx, cy);
  ctx.save(); ctx.translate(s * 0.03, s * 0.045); ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = 'rgba(0,0,0,0.45)'; rrect(ctx, -1.0 * r, -0.8 * r, 2.0 * r, 1.6 * r, 0.3 * r); ctx.fill();
  ctx.restore();
  drawTankModel(ctx, tankId, r, -Math.PI / 2, -Math.PI / 2 + sweep, opts.color || d.house, { t, detail: 2, camo: opts.camo ?? null });
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}
