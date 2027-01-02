/**
 * Оформление карт «Танков»: палитры тем и отрисовка арены — земля вокруг стен, пол
 * с текстурой, разметка, стены и препятствия «в объёме». Одна и та же отрисовка
 * работает на ТВ (бой), в превью на телефоне и при выборе карты в админке, поэтому
 * игрок видит до боя ровно ту карту, на которой будет сражаться.
 *
 * Все случайные элементы идут от seed по номеру карты — картинка всегда одинаковая.
 */
import { ARENA_W, ARENA_H, MAPS, SPAWN_POINTS, TEAM_SPAWNS, OBSTACLE_MATERIAL, type TankMap, type Obstacle, type ObstacleDef, type ObstacleKind, type MapTheme, type Zone } from '../../../games/tanks/engine.ts';

/** поля вокруг арены, которые занимает окружение (совпадают с отступами ТВ-экрана под HUD) */
export const MARGIN_X = 250;
export const MARGIN_Y = 95;
/** толщина стены по периметру арены (в единицах арены) */
export const WALL = 16;

export type ParticleKind = 'ember' | 'dust' | 'haze' | 'leaf' | 'snow';

export interface MapPalette {
  /** название стиля */
  label: string;
  /** земля вокруг арены и её второй тон */
  ground: string;
  ground2: string;
  /** пол арены, его вариации и цвет швов */
  floor: string;
  floor2: string;
  floor3: string;
  seam: string;
  /** стены и препятствия «по умолчанию» */
  wall: string;
  wallTop: string;
  wallEdge: string;
  /** акцент темы: подсветка рамки, разметка */
  accent: string;
  /** тёплый или холодный свет источников на карте */
  light: string;
  /** фон экрана (виньетка): центр и края */
  sky: [string, string];
  /** «погода» над ареной */
  particle: ParticleKind;
  particleColor: string;
  /** что рисовать на полу в центре */
  emblem: 'star' | 'spiral' | 'medallion' | 'stars12' | 'snowflake';
}

export const MAP_PALETTES: Record<MapTheme, MapPalette> = {
  stone: {
    label: 'каменные стены', ground: '#14231a', ground2: '#1b2f22', floor: '#2a3344', floor2: '#303a4d', floor3: '#252d3c', seam: 'rgba(8,12,20,0.55)',
    wall: '#4c566a', wallTop: '#78859c', wallEdge: '#262d3a', accent: '#6ea8ff', light: 'rgba(255,176,88,', sky: ['#16203a', '#070a12'], particle: 'ember', particleColor: '#ffb35c', emblem: 'star',
  },
  canyon: {
    label: 'красные скалы', ground: '#241912', ground2: '#2f2017', floor: '#3a2a1f', floor2: '#443123', floor3: '#31231a', seam: 'rgba(20,10,5,0.35)',
    wall: '#6e4c33', wallTop: '#9a714d', wallEdge: '#3a2719', accent: '#fb923c', light: 'rgba(255,200,120,', sky: ['#2a1c14', '#0b0806'], particle: 'dust', particleColor: '#e8c9a0', emblem: 'spiral',
  },
  plaza: {
    label: 'вечерняя площадь', ground: '#161b23', ground2: '#1d242e', floor: '#272e3c', floor2: '#2e3646', floor3: '#222835', seam: 'rgba(6,9,15,0.6)',
    wall: '#3b4557', wallTop: '#5a6880', wallEdge: '#1a202b', accent: '#2dd4bf', light: 'rgba(200,235,255,', sky: ['#13202b', '#070a10'], particle: 'haze', particleColor: '#bfe9ff', emblem: 'medallion',
  },
  aul: {
    label: 'горный аул', ground: '#1b2618', ground2: '#24331e', floor: '#3a2d21', floor2: '#46372a', floor3: '#30251b', seam: 'rgba(14,9,5,0.4)',
    wall: '#6a6660', wallTop: '#8c877d', wallEdge: '#35322d', accent: '#f5a524', light: 'rgba(255,196,110,', sky: ['#1d2218', '#0a0b08'], particle: 'leaf', particleColor: '#b7c26a', emblem: 'stars12',
  },
  snow: {
    label: 'снежный перевал', ground: '#1a2632', ground2: '#22323f', floor: '#33455b', floor2: '#3a4d65', floor3: '#2b3b4f', seam: 'rgba(10,16,28,0.4)',
    wall: '#8fb6d0', wallTop: '#d6ecfa', wallEdge: '#3a5a74', accent: '#9cc8ff', light: 'rgba(190,215,255,', sky: ['#1a2840', '#080b12'], particle: 'snow', particleColor: '#ffffff', emblem: 'snowflake',
  },
  steel: {
    label: 'ночной завод', ground: '#101319', ground2: '#171b23', floor: '#2a2f38', floor2: '#313741', floor3: '#252a32', seam: 'rgba(6,8,12,0.65)',
    wall: '#5c6675', wallTop: '#8c99ab', wallEdge: '#262c36', accent: '#fb923c', light: 'rgba(255,140,60,', sky: ['#0c0f15', '#04050a'], particle: 'ember', particleColor: '#ff9a4a', emblem: 'star',
  },
  field: {
    label: 'открытая степь', ground: '#22301a', ground2: '#2c3d20', floor: '#55602f', floor2: '#5f6b36', floor3: '#4a552a', seam: 'rgba(30,36,14,0.35)',
    wall: '#8c7a4e', wallTop: '#bfa876', wallEdge: '#4a3f2a', accent: '#facc15', light: 'rgba(255,230,150,', sky: ['#2b3620', '#0c1008'], particle: 'dust', particleColor: '#e9d8a6', emblem: 'spiral',
  },
  marsh: {
    label: 'туманный затон', ground: '#141f1a', ground2: '#1b2b23', floor: '#3b4533', floor2: '#455039', floor3: '#313a2b', seam: 'rgba(10,15,8,0.5)',
    wall: '#5c6e5c', wallTop: '#8da58c', wallEdge: '#2d3a2e', accent: '#34d399', light: 'rgba(170,255,200,', sky: ['#131d1a', '#060a09'], particle: 'haze', particleColor: '#bfe9d8', emblem: 'medallion',
  },
};

export function mapById(id: number | unknown): TankMap {
  return MAPS[Number(id) || 0] || MAPS[0];
}

/** Палитра карты (по номеру или по теме) */
export function mapTheme(idOrTheme: number | MapTheme | undefined): MapPalette {
  const key = typeof idOrTheme === 'number' || typeof idOrTheme === 'undefined' ? mapById(idOrTheme).theme : idOrTheme;
  return MAP_PALETTES[key] || MAP_PALETTES.stone;
}

export const THEME_LABELS: Record<MapTheme, string> = { stone: 'Крепость', canyon: 'Ущелье', plaza: 'Площадь', aul: 'Аул', snow: 'Перевал', steel: 'Завод', field: 'Степь', marsh: 'Затон' };

/** Краткое описание карты для лобби и настроек */
export function mapSummary(mapId: number): { name: string; theme: string; tagline: string; blocks: number; hint: string } {
  const map = mapById(mapId);
  const hints: Record<number, string> = {
    0: 'Башни по центру и кирпичные стены по углам, вал посередине ломается; 2 турели фланкируют вал',
    1: 'Узкие коридоры между скалами: от них рикошетят скользящие снаряды; заборы перекрывают боковые проходы; 4 турели',
    2: 'Два больших здания и лавки сверху и снизу, дождь — машины скользят; 4 турели по углам площади',
    3: 'Дома по углам, башня в центре, разрушаемые заборы и стога; 2 турели у башни',
    4: 'Лёд гасит не каждый снаряд, снег замедляет ход; глыбы по углам и скала в центре; 4 турели',
    5: 'Ночь: стальные цеха сузили коридоры — раздолье для тяжёлых машин; ящики в проходах придётся разнести; 4 турели',
    6: 'Открытое поле для дальних дуэлей: единственное укрытие — низкие стены и стоги, и их можно разрушить; 5 турелей',
    7: 'Озеро с дамбой посередине, грязь на подходах, туман — дальность короче; турели на берегах простреливают переправу',
    8: 'Контейнеры и стальные блоки под дождём — машины скользят; вода у причалов замедляет; 4 турели в центре простреливают площадку',
    9: 'Замёрзшее озеро в центре — лёд несёт машину, снегопад замедляет ход; глыбы и ящики на берегах; 4 турели',
    10: 'Ночное поле с вышкой в центре и четырьмя ангарами: видно далеко, спрятаться почти негде; 4 турели',
  };
  // новые карты пользуются готовыми палитрами, но называются по-своему
  const themeNames: Record<number, string> = { 8: 'стальной порт', 9: 'ледяное озеро', 10: 'ночной аэродром' };
  return { name: map.name, theme: themeNames[map.id] || MAP_PALETTES[map.theme].label, tagline: map.tagline, blocks: map.obstacles.length, hint: hints[map.id] || '' };
}

// ─── Мелочи ─────────────────────────────────────────────────────────────────────

/** Детерминированный генератор: одна и та же карта рисуется одинаково */
export function seeded(seed: number): () => number {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function withAlpha(hex: string, a: number): string {
  const m = hex.match(/^#([0-9a-f]{6})$/i);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/** Осветлить (k > 1) или затемнить (k < 1) цвет */
export function shade(hex: string, k: number): string {
  const m = hex.match(/^#([0-9a-f]{6})$/i);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(v * k)));
  return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

/** Смешать два цвета (t = 0 → a, 1 → b) */
export function mix(a: string, b: string, t: number): string {
  const pa = a.match(/^#([0-9a-f]{6})$/i), pb = b.match(/^#([0-9a-f]{6})$/i);
  if (!pa || !pb) return a;
  const na = parseInt(pa[1], 16), nb = parseInt(pb[1], 16);
  const c = (sh: number) => Math.round(((na >> sh) & 255) * (1 - t) + ((nb >> sh) & 255) * t);
  return `rgb(${c(16)},${c(8)},${c(0)})`;
}

function rrect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath(); ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr); ctx.arcTo(x + w, y + h, x, y + h, rr); ctx.arcTo(x, y + h, x, y, rr); ctx.arcTo(x, y, x + w, y, rr); ctx.closePath();
}

function poly(ctx: CanvasRenderingContext2D, pts: Array<[number, number]>): void {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}

function ellipse(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, rot = 0): void {
  ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
}

// ─── Окружение за стенами ────────────────────────────────────────────────────────

function paintSurroundings(ctx: CanvasRenderingContext2D, map: TankMap, th: MapPalette, R: () => number, detail: number): void {
  const x0 = -MARGIN_X - 40, y0 = -MARGIN_Y - 40, w = ARENA_W + 2 * (MARGIN_X + 40), h = ARENA_H + 2 * (MARGIN_Y + 40);
  ctx.fillStyle = th.ground; ctx.fillRect(x0, y0, w, h);
  // мягкие пятна второго тона
  for (let i = 0; i < 46; i++) {
    ctx.fillStyle = withAlpha(th.ground2, 0.35 + R() * 0.35);
    ellipse(ctx, x0 + R() * w, y0 + R() * h, 50 + R() * 150, 30 + R() * 90, R() * Math.PI); ctx.fill();
  }
  const outside = (x: number, y: number, pad: number) => x < -WALL - pad || x > ARENA_W + WALL + pad || y < -WALL - pad || y > ARENA_H + WALL + pad;
  let guard = 0;
  const scatter = (n: number, pad: number, draw: (x: number, y: number) => void) => {
    for (let i = 0, placed = 0; i < n * 6 && placed < n; i++) {
      const x = x0 + R() * w, y = y0 + R() * h;
      if (!outside(x, y, pad) && ++guard < 5000) { draw(x, y); placed++; }
    }
  };
  const tree = (x: number, y: number, r: number, leaf: string, leaf2: string) => {
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; ellipse(ctx, x + 6, y + 8, r, r * 0.9); ctx.fill();
    ctx.fillStyle = leaf; ellipse(ctx, x, y, r, r * 0.92); ctx.fill();
    ctx.fillStyle = leaf2; ellipse(ctx, x - r * 0.3, y - r * 0.3, r * 0.5, r * 0.45); ctx.fill();
  };
  switch (map.theme) {
    case 'stone': {
      // луг с тропой вокруг крепости
      ctx.strokeStyle = withAlpha(th.ground2, 0.9); ctx.lineWidth = 26;
      ctx.strokeRect(-WALL - 20, -WALL - 20, ARENA_W + 2 * WALL + 40, ARENA_H + 2 * WALL + 40);
      scatter(detail > 2 ? 0 : 260 * detail, 34, (x, y) => {
        ctx.strokeStyle = R() > 0.5 ? '#2d4a33' : '#3a5c3f'; ctx.lineWidth = 2; ctx.lineCap = 'round';
        const n = 3;
        for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + (i - 1) * 0.5 + (R() - 0.5) * 0.3; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * 10, y + Math.sin(a) * 10); ctx.stroke(); }
      });
      scatter(14, 60, (x, y) => tree(x, y, 20 + R() * 16, '#1f4a2c', '#2f6a3f'));
      scatter(16, 30, (x, y) => { ctx.fillStyle = '#3d4654'; ellipse(ctx, x, y, 6 + R() * 8, 4 + R() * 6, R()); ctx.fill(); });
      break;
    }
    case 'canyon': {
      scatter(detail > 2 ? 0 : 120 * detail, 30, (x, y) => {
        ctx.strokeStyle = 'rgba(255,205,150,0.10)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 14 + R() * 18, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
      });
      scatter(18, 50, (x, y) => {
        const r = 14 + R() * 22;
        ctx.fillStyle = 'rgba(0,0,0,0.35)'; ellipse(ctx, x + 6, y + 8, r, r * 0.7); ctx.fill();
        ctx.fillStyle = '#5a3d28'; ellipse(ctx, x, y, r, r * 0.72, R()); ctx.fill();
        ctx.fillStyle = '#7d573a'; ellipse(ctx, x - r * 0.2, y - r * 0.2, r * 0.55, r * 0.4, R()); ctx.fill();
      });
      scatter(6, 70, (x, y) => {
        // кактус
        ctx.fillStyle = '#2f6b3a'; rrect(ctx, x - 5, y - 26, 10, 50, 5); ctx.fill();
        rrect(ctx, x - 20, y - 14, 10, 20, 5); ctx.fill(); rrect(ctx, x - 20, y - 14, 16, 8, 4); ctx.fill();
        rrect(ctx, x + 10, y - 20, 10, 22, 5); ctx.fill(); rrect(ctx, x + 4, y - 20, 16, 8, 4); ctx.fill();
      });
      break;
    }
    case 'plaza': {
      // тротуарная плитка и деревья в кадках
      ctx.strokeStyle = 'rgba(255,255,255,0.045)'; ctx.lineWidth = 1.5;
      const step = 50;
      for (let x = Math.floor(x0 / step) * step; x < x0 + w; x += step) { ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x, y0 + h); ctx.stroke(); }
      for (let y = Math.floor(y0 / step) * step; y < y0 + h; y += step) { ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x0 + w, y); ctx.stroke(); }
      // пешеходная разметка у краёв
      ctx.fillStyle = 'rgba(255,255,255,0.07)';
      for (let i = 0; i < 7; i++) { ctx.fillRect(-150, -70 + i * 26, 110, 14); ctx.fillRect(ARENA_W + 40, -70 + i * 26, 110, 14); }
      scatter(8, 56, (x, y) => {
        ctx.fillStyle = '#2a3140'; rrect(ctx, x - 20, y - 20, 40, 40, 5); ctx.fill();
        ctx.fillStyle = '#1b2029'; rrect(ctx, x - 16, y - 16, 32, 32, 4); ctx.fill();
        tree(x, y, 17 + R() * 6, '#1e5a38', '#2f8250');
      });
      break;
    }
    case 'aul': {
      // огороды, деревья и стога вокруг аула
      scatter(5, 60, (x, y) => {
        ctx.save(); ctx.translate(x, y); ctx.rotate(R() * Math.PI);
        ctx.strokeStyle = 'rgba(120,90,50,0.55)'; ctx.lineWidth = 3;
        for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(-36, i * 11); ctx.lineTo(36, i * 11); ctx.stroke(); }
        ctx.restore();
      });
      scatter(detail > 2 ? 0 : 180 * detail, 30, (x, y) => {
        ctx.strokeStyle = '#33512a'; ctx.lineWidth = 2; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 2, y - 9); ctx.stroke(); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 4, y - 8); ctx.stroke();
      });
      scatter(12, 56, (x, y) => tree(x, y, 22 + R() * 16, '#244d22', '#3b7a37'));
      scatter(5, 60, (x, y) => drawHay(ctx, x, y, 18 + R() * 8));
      break;
    }
    case 'snow': {
      // сугробы и ели
      scatter(40, 20, (x, y) => { ctx.fillStyle = 'rgba(225,240,255,0.10)'; ellipse(ctx, x, y, 60 + R() * 120, 22 + R() * 40, R() * Math.PI); ctx.fill(); });
      scatter(12, 56, (x, y) => {
        const h = 44 + R() * 30;
        ctx.fillStyle = 'rgba(0,0,0,0.3)'; ellipse(ctx, x + 8, y + 6, h * 0.3, h * 0.16); ctx.fill();
        for (let i = 0; i < 3; i++) {
          const yy = y + h * 0.45 - i * h * 0.3, ww = h * (0.46 - i * 0.11);
          poly(ctx, [[x, yy - h * 0.34], [x + ww, yy + h * 0.08], [x - ww, yy + h * 0.08]]); ctx.fillStyle = i === 2 ? '#2b5a3a' : '#1f4a2e'; ctx.fill();
          poly(ctx, [[x, yy - h * 0.34], [x + ww * 0.5, yy - h * 0.1], [x - ww * 0.5, yy - h * 0.1]]); ctx.fillStyle = 'rgba(235,246,255,0.75)'; ctx.fill();
        }
      });
      break;
    }
    case 'steel': {
      // заводской двор: рельсы, бочки, лужи с бликом горнов
      ctx.strokeStyle = 'rgba(120,130,145,0.35)'; ctx.lineWidth = 3;
      for (const yy of [-90, ARENA_H + 90]) { ctx.beginPath(); ctx.moveTo(x0, yy - 8); ctx.lineTo(x0 + w, yy - 8); ctx.moveTo(x0, yy + 8); ctx.lineTo(x0 + w, yy + 8); ctx.stroke(); }
      for (let x = x0; x < x0 + w; x += 36) { ctx.beginPath(); ctx.moveTo(x, -98); ctx.lineTo(x, -74); ctx.moveTo(x, ARENA_H + 74); ctx.lineTo(x, ARENA_H + 98); ctx.stroke(); }
      scatter(10, 40, (x, y) => {
        ctx.fillStyle = 'rgba(0,0,0,0.4)'; ellipse(ctx, x + 6, y + 8, 12, 8); ctx.fill();
        ctx.fillStyle = R() > 0.5 ? '#3b4756' : '#5a3a2a'; rrect(ctx, x - 9, y - 12, 18, 24, 4); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(x - 7, y - 10, 3, 20);
      });
      scatter(8, 50, (x, y) => {
        ctx.fillStyle = 'rgba(255,120,40,0.10)'; ellipse(ctx, x, y, 40 + R() * 40, 14 + R() * 12, 0); ctx.fill();
        ctx.fillStyle = 'rgba(40,70,90,0.35)'; ellipse(ctx, x + 4, y + 2, 26 + R() * 20, 9 + R() * 6, 0); ctx.fill();
      });
      break;
    }
    case 'field': {
      // степь: трава, колки, грунтовая дорога вокруг
      ctx.strokeStyle = 'rgba(120,95,55,0.35)'; ctx.lineWidth = 30;
      ctx.strokeRect(-WALL - 24, -WALL - 24, ARENA_W + 2 * WALL + 48, ARENA_H + 2 * WALL + 48);
      scatter(detail > 2 ? 0 : 260 * detail, 30, (x, y) => {
        ctx.strokeStyle = R() > 0.5 ? '#3f5a2a' : '#5a7336'; ctx.lineWidth = 2; ctx.lineCap = 'round';
        for (let i = 0; i < 3; i++) { const a = -Math.PI / 2 + (i - 1) * 0.45 + (R() - 0.5) * 0.3; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * (9 + R() * 6), y + Math.sin(a) * (9 + R() * 6)); ctx.stroke(); }
      });
      scatter(6, 60, (x, y) => drawHay(ctx, x, y, 16 + R() * 8));
      scatter(5, 60, (x, y) => tree(x, y, 16 + R() * 10, '#2a4a22', '#3f6a33'));
      break;
    }
    case 'marsh': {
      // затон: камыши, лужи, коряги
      scatter(8, 40, (x, y) => { ctx.fillStyle = 'rgba(60,110,100,0.25)'; ellipse(ctx, x, y, 40 + R() * 60, 14 + R() * 16, R()); ctx.fill(); });
      scatter(detail > 2 ? 0 : 120 * detail, 30, (x, y) => {
        ctx.strokeStyle = '#4f6a3a'; ctx.lineWidth = 2; ctx.lineCap = 'round';
        for (let i = 0; i < 3; i++) { const a = -Math.PI / 2 + (R() - 0.5) * 0.6; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * (16 + R() * 14), y + Math.sin(a) * (16 + R() * 14)); ctx.stroke(); }
        ctx.fillStyle = '#6b4f2a'; ellipse(ctx, x, y - 16, 2.5, 6, 0); ctx.fill();
      });
      scatter(5, 56, (x, y) => {
        ctx.strokeStyle = '#2f2a22'; ctx.lineWidth = 4; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(x, y + 10); ctx.lineTo(x, y - 22); ctx.moveTo(x, y - 8); ctx.lineTo(x + 14, y - 22); ctx.moveTo(x, y - 2); ctx.lineTo(x - 12, y - 18); ctx.stroke();
      });
      break;
    }
  }
}

function drawHay(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.fillStyle = 'rgba(0,0,0,0.35)'; ellipse(ctx, x + 5, y + 7, r, r * 0.85); ctx.fill();
  ctx.fillStyle = '#b8923f'; ellipse(ctx, x, y, r, r * 0.9); ctx.fill();
  ctx.strokeStyle = '#d9b45a'; ctx.lineWidth = 1.5;
  for (let i = 1; i <= 3; i++) { ellipse(ctx, x, y, (r * i) / 3.6, (r * i * 0.9) / 3.6); ctx.stroke(); }
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * r * 0.3, y + Math.sin(a) * r * 0.27); ctx.lineTo(x + Math.cos(a) * r * 0.92, y + Math.sin(a) * r * 0.83); ctx.stroke(); }
  ctx.fillStyle = '#e2c470'; ellipse(ctx, x, y, r * 0.22, r * 0.2); ctx.fill();
}

// ─── Пол арены ──────────────────────────────────────────────────────────────────

function paintFloor(ctx: CanvasRenderingContext2D, map: TankMap, th: MapPalette, R: () => number, detail: number): void {
  ctx.fillStyle = th.floor; ctx.fillRect(0, 0, ARENA_W, ARENA_H);
  const cell = 80;
  switch (map.theme) {
    case 'stone': {
      // крупные плиты со смещением швов, сколами и мхом у стен
      for (let row = 0; row * cell < ARENA_H; row++) {
        const off = row % 2 ? cell / 2 : 0;
        for (let col = -1; col * cell < ARENA_W + cell; col++) {
          const x = col * cell + off, y = row * cell;
          ctx.fillStyle = R() > 0.72 ? th.floor2 : R() > 0.8 ? th.floor3 : th.floor;
          ctx.fillRect(x + 2, y + 2, cell - 4, cell - 4);
          if (detail > 0) {
            // фаска: светлая верхняя грань
            ctx.fillStyle = 'rgba(255,255,255,0.05)'; ctx.fillRect(x + 2, y + 2, cell - 4, 5);
            ctx.fillStyle = th.seam; ctx.fillRect(x + 2, y + cell - 5, cell - 4, 3); ctx.fillRect(x + cell - 5, y + 2, 3, cell - 4);
          }
        }
      }
      ctx.strokeStyle = th.seam; ctx.lineWidth = 3;
      for (let y = 0; y <= ARENA_H; y += cell) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(ARENA_W, y); ctx.stroke(); }
      if (detail > 0) {
        for (let i = 0; i < 60; i++) {
          // трещины
          let x = R() * ARENA_W, y = R() * ARENA_H;
          ctx.strokeStyle = 'rgba(5,8,14,0.5)'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(x, y);
          for (let k = 0; k < 4; k++) { x += (R() - 0.5) * 40; y += (R() - 0.5) * 40; ctx.lineTo(x, y); }
          ctx.stroke();
        }
        for (let i = 0; i < 22; i++) {
          const e = R(); const x = e < 0.5 ? R() * 70 : ARENA_W - R() * 70, y = R() * ARENA_H;
          ctx.fillStyle = 'rgba(70,110,60,0.28)'; ellipse(ctx, x, y, 14 + R() * 26, 8 + R() * 16, R() * Math.PI); ctx.fill();
        }
      }
      break;
    }
    case 'canyon': {
      // песок с волнами и камешками
      for (let i = 0; i < 70; i++) { ctx.fillStyle = withAlpha(R() > 0.5 ? th.floor2 : th.floor3, 0.5); ellipse(ctx, R() * ARENA_W, R() * ARENA_H, 40 + R() * 140, 16 + R() * 40, R() * Math.PI); ctx.fill(); }
      if (detail > 0) {
        ctx.strokeStyle = 'rgba(255,215,160,0.09)'; ctx.lineWidth = 2;
        for (let i = 0; i < 90; i++) { const x = R() * ARENA_W, y = R() * ARENA_H; ctx.beginPath(); ctx.arc(x, y, 18 + R() * 26, Math.PI * 1.05, Math.PI * 1.95); ctx.stroke(); }
        for (let i = 0; i < 110; i++) { ctx.fillStyle = R() > 0.5 ? '#2a1c12' : '#5b412a'; ellipse(ctx, R() * ARENA_W, R() * ARENA_H, 2 + R() * 5, 1.5 + R() * 3.5, R() * Math.PI); ctx.fill(); }
        // высохшие трещины земли и кости — следы старых боёв
        ctx.strokeStyle = 'rgba(30,16,8,0.35)'; ctx.lineWidth = 1.5;
        for (let i = 0; i < 26; i++) { let x = R() * ARENA_W, y = R() * ARENA_H; ctx.beginPath(); ctx.moveTo(x, y); for (let k = 0; k < 3; k++) { x += (R() - 0.5) * 50; y += (R() - 0.5) * 50; ctx.lineTo(x, y); } ctx.stroke(); }
        for (let i = 0; i < 7; i++) {
          const x = 120 + R() * (ARENA_W - 240), y = 120 + R() * (ARENA_H - 240), a = R() * Math.PI;
          ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.strokeStyle = 'rgba(235,222,190,0.75)'; ctx.lineWidth = 3; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(-12, 0); ctx.lineTo(12, 0); ctx.stroke(); ctx.fillStyle = 'rgba(235,222,190,0.8)';
          for (const [ex, ey] of [[-14, -3], [-14, 3], [14, -3], [14, 3]]) { ctx.beginPath(); ctx.arc(ex, ey, 3, 0, Math.PI * 2); ctx.fill(); }
          ctx.restore();
        }
      }
      break;
    }
    case 'plaza': {
      for (let row = 0; row * cell < ARENA_H; row++) for (let col = 0; col * cell < ARENA_W; col++) {
        const x = col * cell, y = row * cell, d = Math.hypot(x + 40 - ARENA_W / 2, y + 40 - ARENA_H / 2);
        ctx.fillStyle = d < 260 ? th.floor3 : R() > 0.78 ? th.floor2 : th.floor;
        ctx.fillRect(x + 1.5, y + 1.5, cell - 3, cell - 3);
        // диагональная вставка на каждой второй плитке
        if (detail > 0 && (row + col) % 2 === 0 && d > 300) { ctx.fillStyle = 'rgba(45,212,191,0.05)'; poly(ctx, [[x + 10, y + 10], [x + cell - 10, y + 10], [x + cell - 10, y + cell - 10]]); ctx.fill(); }
      }
      ctx.strokeStyle = th.seam; ctx.lineWidth = 3;
      for (let x = 0; x <= ARENA_W; x += cell) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, ARENA_H); ctx.stroke(); }
      for (let y = 0; y <= ARENA_H; y += cell) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(ARENA_W, y); ctx.stroke(); }
      break;
    }
    case 'aul': {
      // утоптанная земля с булыжной площадкой вокруг башни
      for (let i = 0; i < 80; i++) { ctx.fillStyle = withAlpha(R() > 0.5 ? th.floor2 : th.floor3, 0.45); ellipse(ctx, R() * ARENA_W, R() * ARENA_H, 30 + R() * 120, 14 + R() * 40, R() * Math.PI); ctx.fill(); }
      if (detail > 0) {
        ctx.save(); ctx.beginPath(); ctx.arc(ARENA_W / 2, ARENA_H / 2, 300, 0, Math.PI * 2); ctx.clip();
        ctx.fillStyle = '#4a453d'; ctx.fillRect(0, 0, ARENA_W, ARENA_H);
        for (let i = 0; i < 420; i++) {
          const a = R() * Math.PI * 2, d = Math.sqrt(R()) * 300;
          ctx.fillStyle = R() > 0.5 ? '#5a554b' : '#403b34';
          ellipse(ctx, ARENA_W / 2 + Math.cos(a) * d, ARENA_H / 2 + Math.sin(a) * d, 7 + R() * 6, 5 + R() * 5, R() * Math.PI); ctx.fill();
        }
        ctx.restore();
        ctx.strokeStyle = 'rgba(20,14,8,0.5)'; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(ARENA_W / 2, ARENA_H / 2, 300, 0, Math.PI * 2); ctx.stroke();
        // колеи дорог к башне
        ctx.strokeStyle = 'rgba(25,18,10,0.35)'; ctx.lineWidth = 9; ctx.setLineDash([26, 14]);
        for (const [ax, ay] of [[0, ARENA_H / 2], [ARENA_W, ARENA_H / 2], [ARENA_W / 2, 0], [ARENA_W / 2, ARENA_H]]) {
          ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ARENA_W / 2, ARENA_H / 2); ctx.stroke();
        }
        ctx.setLineDash([]);
      }
      break;
    }
    case 'snow': {
      for (let i = 0; i < 60; i++) { ctx.fillStyle = withAlpha(R() > 0.5 ? th.floor2 : th.floor3, 0.4); ellipse(ctx, R() * ARENA_W, R() * ARENA_H, 60 + R() * 160, 22 + R() * 50, R() * Math.PI); ctx.fill(); }
      if (detail > 0) {
        // наст: блики и ветреные гребни
        for (let i = 0; i < 260; i++) { ctx.fillStyle = `rgba(255,255,255,${0.15 + R() * 0.4})`; const s = 0.8 + R() * 1.6; ctx.fillRect(R() * ARENA_W, R() * ARENA_H, s, s); }
        ctx.strokeStyle = 'rgba(255,255,255,0.10)'; ctx.lineWidth = 2;
        for (let i = 0; i < 50; i++) { const x = R() * ARENA_W, y = R() * ARENA_H; ctx.beginPath(); ctx.moveTo(x - 40, y); ctx.quadraticCurveTo(x, y - 12, x + 40, y); ctx.stroke(); }
      }
      break;
    }
    case 'steel': {
      // бетонные плиты, жёлтая разметка, масляные пятна
      for (let row = 0; row * cell < ARENA_H; row++) for (let col = 0; col * cell < ARENA_W; col++) {
        const x = col * cell, y = row * cell;
        ctx.fillStyle = R() > 0.8 ? th.floor2 : R() > 0.86 ? th.floor3 : th.floor;
        ctx.fillRect(x + 2, y + 2, cell - 4, cell - 4);
      }
      ctx.strokeStyle = th.seam; ctx.lineWidth = 3;
      for (let x = 0; x <= ARENA_W; x += cell) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, ARENA_H); ctx.stroke(); }
      for (let y = 0; y <= ARENA_H; y += cell) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(ARENA_W, y); ctx.stroke(); }
      if (detail > 0) {
        ctx.setLineDash([26, 16]); ctx.strokeStyle = 'rgba(250,200,60,0.35)'; ctx.lineWidth = 4;
        ctx.strokeRect(60, 60, ARENA_W - 120, ARENA_H - 120); ctx.setLineDash([]);
        for (let i = 0; i < 26; i++) { ctx.fillStyle = `rgba(5,8,12,${0.25 + R() * 0.3})`; ellipse(ctx, R() * ARENA_W, R() * ARENA_H, 20 + R() * 50, 10 + R() * 24, R()); ctx.fill(); }
        for (let i = 0; i < 12; i++) { ctx.fillStyle = 'rgba(255,255,255,0.05)'; ctx.fillRect(R() * ARENA_W, R() * ARENA_H, 10 + R() * 30, 2); }
        // решётки стока и стрелки-указатели по полу
        for (let i = 0; i < 8; i++) { const x = 60 + R() * (ARENA_W - 140), y = 60 + R() * (ARENA_H - 140); ctx.fillStyle = 'rgba(10,14,20,0.5)'; rrect(ctx, x, y, 36, 18, 2); ctx.fill(); ctx.strokeStyle = 'rgba(140,153,171,0.5)'; ctx.lineWidth = 1.5; for (let k = 5; k < 36; k += 6) { ctx.beginPath(); ctx.moveTo(x + k, y + 2); ctx.lineTo(x + k, y + 16); ctx.stroke(); } }
        ctx.fillStyle = 'rgba(250,200,60,0.22)';
        for (const [ax, ay, rot] of [[420, 562, 0], [1580, 562, Math.PI], [1000, 170, Math.PI / 2], [1000, 955, -Math.PI / 2]]) { ctx.save(); ctx.translate(ax, ay); ctx.rotate(rot); ctx.beginPath(); ctx.moveTo(-30, -14); ctx.lineTo(10, -14); ctx.lineTo(10, -24); ctx.lineTo(34, 0); ctx.lineTo(10, 24); ctx.lineTo(10, 14); ctx.lineTo(-30, 14); ctx.closePath(); ctx.fill(); ctx.restore(); }
      }
      break;
    }
    case 'field': {
      for (let i = 0; i < 90; i++) { ctx.fillStyle = withAlpha(R() > 0.5 ? th.floor2 : th.floor3, 0.45); ellipse(ctx, R() * ARENA_W, R() * ARENA_H, 40 + R() * 150, 16 + R() * 40, R() * Math.PI); ctx.fill(); }
      if (detail > 0) {
        // колеи двух дорог — крестом через поле
        ctx.strokeStyle = 'rgba(110,85,50,0.35)'; ctx.lineWidth = 22;
        ctx.beginPath(); ctx.moveTo(0, ARENA_H / 2); ctx.lineTo(ARENA_W, ARENA_H / 2); ctx.moveTo(ARENA_W / 2, 0); ctx.lineTo(ARENA_W / 2, ARENA_H); ctx.stroke();
        ctx.strokeStyle = 'rgba(255,235,160,0.14)'; ctx.lineWidth = 2;
        for (let i = 0; i < 700; i++) { const x = R() * ARENA_W, y = R() * ARENA_H; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (R() - 0.5) * 6, y - 5 - R() * 6); ctx.stroke(); }
        // полевые цветы: маки, васильки, ромашки — куртинами
        const flowers: Array<[string, string]> = [['#ef4444', '#fecaca'], ['#3b82f6', '#bfdbfe'], ['#facc15', '#fef9c3'], ['#f8fafc', '#fde68a']];
        for (let c = 0; c < 26; c++) {
          const fx = R() * ARENA_W, fy = R() * ARENA_H, [col, core] = flowers[Math.floor(R() * flowers.length)];
          for (let i = 0; i < 6 + R() * 10; i++) { const x = fx + (R() - 0.5) * 90, y = fy + (R() - 0.5) * 60; ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y, 2.2, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = core; ctx.beginPath(); ctx.arc(x, y, 0.9, 0, Math.PI * 2); ctx.fill(); }
        }
      }
      break;
    }
    case 'marsh': {
      for (let i = 0; i < 80; i++) { ctx.fillStyle = withAlpha(R() > 0.5 ? th.floor2 : th.floor3, 0.45); ellipse(ctx, R() * ARENA_W, R() * ARENA_H, 30 + R() * 110, 12 + R() * 36, R() * Math.PI); ctx.fill(); }
      if (detail > 0) {
        for (let i = 0; i < 30; i++) { ctx.fillStyle = 'rgba(70,120,110,0.25)'; ellipse(ctx, R() * ARENA_W, R() * ARENA_H, 18 + R() * 40, 6 + R() * 14, R()); ctx.fill(); }
        for (let i = 0; i < 160; i++) { ctx.fillStyle = R() > 0.5 ? '#4f6a3a' : '#6b7a3e'; ctx.fillRect(R() * ARENA_W, R() * ARENA_H, 2, 6 + R() * 8); }
      }
      break;
    }
  }
  // мягкое центральное свечение и затемнение к углам — арена «дышит» светом
  const g = ctx.createRadialGradient(ARENA_W / 2, ARENA_H / 2, 120, ARENA_W / 2, ARENA_H / 2, ARENA_W * 0.62);
  g.addColorStop(0, withAlpha(th.accent, 0.10)); g.addColorStop(0.6, withAlpha(th.accent, 0.02)); g.addColorStop(1, 'rgba(0,0,0,0.30)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, ARENA_W, ARENA_H);
}

/** Разметка: точки возрождения, стороны команд и эмблема в центре */
function paintMarkings(ctx: CanvasRenderingContext2D, map: TankMap, th: MapPalette, detail: number): void {
  if (detail === 0) return;
  // стороны команд (едва заметные полосы)
  const lg = ctx.createLinearGradient(0, 0, 170, 0); lg.addColorStop(0, 'rgba(239,68,68,0.16)'); lg.addColorStop(1, 'rgba(239,68,68,0)');
  ctx.fillStyle = lg; ctx.fillRect(0, 0, 170, ARENA_H);
  const rg = ctx.createLinearGradient(ARENA_W, 0, ARENA_W - 170, 0); rg.addColorStop(0, 'rgba(59,130,246,0.16)'); rg.addColorStop(1, 'rgba(59,130,246,0)');
  ctx.fillStyle = rg; ctx.fillRect(ARENA_W - 170, 0, 170, ARENA_H);
  // точки возрождения
  ctx.setLineDash([10, 8]); ctx.lineWidth = 3;
  for (const p of [...SPAWN_POINTS, ...TEAM_SPAWNS.red, ...TEAM_SPAWNS.blue]) {
    ctx.strokeStyle = withAlpha(th.accent, 0.35); ctx.beginPath(); ctx.arc(p.x, p.y, 44, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = withAlpha(th.accent, 0.07); ctx.fill();
  }
  ctx.setLineDash([]);
  // эмблема в центре
  const cx = ARENA_W / 2, cy = ARENA_H / 2;
  ctx.save(); ctx.translate(cx, cy);
  ctx.strokeStyle = withAlpha(th.accent, 0.22); ctx.fillStyle = withAlpha(th.accent, 0.10); ctx.lineWidth = 4;
  ctx.beginPath(); ctx.arc(0, 0, 120, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(0, 0, 104, 0, Math.PI * 2); ctx.stroke();
  if (map.theme === 'stone' || map.theme === 'snow') {
    const n = map.theme === 'snow' ? 6 : 8;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * 96, Math.sin(a) * 96); ctx.stroke();
      if (map.theme === 'snow') { ctx.beginPath(); ctx.moveTo(Math.cos(a) * 52 + Math.cos(a + 0.5) * 22, Math.sin(a) * 52 + Math.sin(a + 0.5) * 22); ctx.lineTo(Math.cos(a) * 52, Math.sin(a) * 52); ctx.lineTo(Math.cos(a) * 52 + Math.cos(a - 0.5) * 22, Math.sin(a) * 52 + Math.sin(a - 0.5) * 22); ctx.stroke(); }
      else { ctx.beginPath(); ctx.arc(Math.cos(a) * 72, Math.sin(a) * 72, 5, 0, Math.PI * 2); ctx.fill(); }
    }
    if (map.theme === 'stone') poly(ctx, [[0, -34], [34, 0], [0, 34], [-34, 0]]); else ctx.beginPath(); ctx.arc(0, 0, 18, 0, Math.PI * 2);
    ctx.fill();
  } else if (map.theme === 'canyon') {
    ctx.beginPath();
    for (let a = 0; a < Math.PI * 6; a += 0.12) { const r = 6 + a * 5.2; const x = Math.cos(a) * r, y = Math.sin(a) * r; if (a === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
    ctx.stroke();
  } else if (map.theme === 'plaza') {
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; poly(ctx, [[Math.cos(a) * 84, Math.sin(a) * 84], [Math.cos(a + 0.2) * 62, Math.sin(a + 0.2) * 62], [Math.cos(a + 0.4) * 84, Math.sin(a + 0.4) * 84], [Math.cos(a + 0.2) * 100, Math.sin(a + 0.2) * 100]]); ctx.fill(); }
    ctx.beginPath(); ctx.arc(0, 0, 40, 0, Math.PI * 2); ctx.stroke();
  } else {
    // двенадцать звёзд — как на флаге Адыгэ
    for (let i = 0; i < 12; i++) { const a = Math.PI * 1.12 + (i / 11) * Math.PI * 0.76; star(ctx, Math.cos(a) * 74, Math.sin(a) * 74, 9); ctx.fill(); }
    ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(-30, -26); ctx.lineTo(30, 26); ctx.moveTo(30, -26); ctx.lineTo(-30, 26); ctx.moveTo(0, -34); ctx.lineTo(0, 30); ctx.stroke();
  }
  ctx.restore();
}

function star(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.45 : r; ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
  ctx.closePath();
}

// ─── Зоны земли: вода, грязь, лёд ───────────────────────────────────────────────

/** Участки с особым сцеплением. Рисуются поверх пола, до разметки и препятствий */
export function paintZones(ctx: CanvasRenderingContext2D, zones: Zone[], R: () => number, detail: number): void {
  for (const z of zones) {
    ctx.save();
    rrect(ctx, z.x, z.y, z.w, z.h, 18); ctx.clip();
    if (z.kind === 'water') {
      const g = ctx.createLinearGradient(z.x, z.y, z.x, z.y + z.h);
      g.addColorStop(0, '#1f5a66'); g.addColorStop(1, '#173f52');
      ctx.fillStyle = g; ctx.fillRect(z.x, z.y, z.w, z.h);
      if (detail > 0) {
        for (let i = 0; i < (z.w * z.h) / 900; i++) {
          ctx.strokeStyle = `rgba(170,235,230,${0.12 + R() * 0.18})`; ctx.lineWidth = 1.5;
          const x = z.x + R() * z.w, y = z.y + R() * z.h, len = 14 + R() * 30;
          ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + len / 2, y - 4, x + len, y); ctx.stroke();
        }
        for (let i = 0; i < (z.w * z.h) / 12000; i++) { ctx.fillStyle = 'rgba(52,211,153,0.35)'; ellipse(ctx, z.x + R() * z.w, z.y + R() * z.h, 6 + R() * 6, 4 + R() * 4, R()); ctx.fill(); }
        // кувшинки: зелёные «пирожки» с вырезом и редкие белые цветы
        for (let i = 0; i < (z.w * z.h) / 26000; i++) {
          const x = z.x + 14 + R() * (z.w - 28), y = z.y + 14 + R() * (z.h - 28), r = 7 + R() * 6, a = R() * Math.PI * 2;
          ctx.fillStyle = 'rgba(0,0,0,0.25)'; ellipse(ctx, x + 2, y + 3, r, r * 0.75, a); ctx.fill();
          ctx.fillStyle = R() > 0.5 ? '#3f7a3a' : '#4c8a44'; ellipse(ctx, x, y, r, r * 0.75, a); ctx.fill();
          ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r * 0.75); ctx.lineTo(x + Math.cos(a + 0.5) * r * 0.3, y + Math.sin(a + 0.5) * r * 0.3); ctx.closePath(); ctx.fill();
          if (R() > 0.72) { ctx.fillStyle = '#f1f5f9'; for (let k = 0; k < 5; k++) { const b = (k / 5) * Math.PI * 2; ellipse(ctx, x + Math.cos(b) * 4, y + Math.sin(b) * 3, 3, 2, b); ctx.fill(); } ctx.fillStyle = '#facc15'; ctx.beginPath(); ctx.arc(x, y, 2, 0, Math.PI * 2); ctx.fill(); }
        }
        // блики: светлые штрихи под углом
        ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.lineWidth = 2;
        for (let i = 0; i < (z.w * z.h) / 18000; i++) { const x = z.x + R() * z.w, y = z.y + R() * z.h; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 18 + R() * 22, y); ctx.stroke(); }
      }
    } else if (z.kind === 'mud') {
      ctx.fillStyle = '#3d2d1c'; ctx.fillRect(z.x, z.y, z.w, z.h);
      if (detail > 0) {
        for (let i = 0; i < (z.w * z.h) / 1500; i++) { ctx.fillStyle = `rgba(90,62,36,${0.4 + R() * 0.3})`; ellipse(ctx, z.x + R() * z.w, z.y + R() * z.h, 14 + R() * 26, 8 + R() * 12, R()); ctx.fill(); }
        for (let i = 0; i < (z.w * z.h) / 6000; i++) { ctx.fillStyle = 'rgba(160,120,70,0.25)'; ctx.beginPath(); ctx.arc(z.x + R() * z.w, z.y + R() * z.h, 2 + R() * 3, 0, Math.PI * 2); ctx.fill(); }
      }
    } else {
      ctx.fillStyle = 'rgba(190,230,255,0.55)'; ctx.fillRect(z.x, z.y, z.w, z.h);
      if (detail > 0) {
        ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 1.5;
        for (let i = 0; i < (z.w * z.h) / 4000; i++) { const x = z.x + R() * z.w, y = z.y + R() * z.h; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (R() - 0.5) * 60, y + (R() - 0.5) * 40); ctx.stroke(); }
      }
    }
    ctx.restore();
    ctx.strokeStyle = z.kind === 'water' ? 'rgba(125,211,252,0.55)' : z.kind === 'mud' ? 'rgba(160,120,70,0.5)' : 'rgba(220,240,255,0.6)';
    ctx.lineWidth = 2.5; rrect(ctx, z.x + 1, z.y + 1, z.w - 2, z.h - 2, 18); ctx.stroke();
  }
}

// ─── Стена по периметру ─────────────────────────────────────────────────────────

function paintBorder(ctx: CanvasRenderingContext2D, map: TankMap, th: MapPalette, R: () => number, detail: number): void {
  const x0 = -WALL, y0 = -WALL, w = ARENA_W + 2 * WALL, h = ARENA_H + 2 * WALL;
  ctx.save();
  ctx.beginPath(); ctx.rect(x0, y0, w, h); ctx.rect(0, 0, ARENA_W, ARENA_H); ctx.clip('evenodd');
  ctx.fillStyle = th.wall; ctx.fillRect(x0, y0, w, h);
  ctx.restore();
  // тень стены на пол
  ctx.save(); ctx.beginPath(); ctx.rect(0, 0, ARENA_W, ARENA_H); ctx.clip();
  const sh = ctx.createLinearGradient(0, 0, 0, 30); sh.addColorStop(0, 'rgba(0,0,0,0.45)'); sh.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = sh; ctx.fillRect(0, 0, ARENA_W, 30);
  const sh2 = ctx.createLinearGradient(0, 0, 30, 0); sh2.addColorStop(0, 'rgba(0,0,0,0.45)'); sh2.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = sh2; ctx.fillRect(0, 0, 30, ARENA_H);
  ctx.restore();
  switch (map.theme) {
    case 'stone': {
      // кладка и зубцы крепостной стены
      if (detail > 0) {
        ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 1.5;
        for (let x = 0; x < ARENA_W; x += 40) { ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x, 0); ctx.stroke(); ctx.beginPath(); ctx.moveTo(x + 20, ARENA_H); ctx.lineTo(x + 20, y0 + h); ctx.stroke(); }
        for (let y = 0; y < ARENA_H; y += 40) { ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(0, y); ctx.stroke(); ctx.beginPath(); ctx.moveTo(ARENA_W, y + 20); ctx.lineTo(x0 + w, y + 20); ctx.stroke(); }
      }
      ctx.fillStyle = shade(th.wallTop, 1.1);
      for (let x = 10; x < ARENA_W - 20; x += 64) { ctx.fillRect(x, y0 - 9, 34, 11); ctx.fillRect(x, ARENA_H + WALL - 2, 34, 11); }
      for (let y = 10; y < ARENA_H - 20; y += 64) { ctx.fillRect(x0 - 9, y, 11, 34); ctx.fillRect(ARENA_W + WALL - 2, y, 11, 34); }
      // жаровни на углах стены: чаша с углями (свет над ними мерцает — mapLights)
      for (const [bx, by] of [[70, 70], [ARENA_W - 70, 70], [70, ARENA_H - 70], [ARENA_W - 70, ARENA_H - 70]]) {
        ctx.fillStyle = '#1f2530'; ctx.beginPath(); ctx.arc(bx + 3, by + 4, 12, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#3b4452'; ctx.beginPath(); ctx.arc(bx, by, 12, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ff9a3c'; ctx.beginPath(); ctx.arc(bx, by, 7, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffd166'; ctx.beginPath(); ctx.arc(bx - 2, by - 2, 3, 0, Math.PI * 2); ctx.fill();
      }
      break;
    }
    case 'canyon': {
      // рваная кромка обрыва
      ctx.fillStyle = shade(th.wall, 0.75);
      for (let x = 0; x < ARENA_W; x += 26) { const d = 6 + R() * 12; poly(ctx, [[x, y0], [x + 13, y0 - d], [x + 26, y0]]); ctx.fill(); poly(ctx, [[x, y0 + h], [x + 13, y0 + h + d], [x + 26, y0 + h]]); ctx.fill(); }
      for (let y = 0; y < ARENA_H; y += 26) { const d = 6 + R() * 12; poly(ctx, [[x0, y], [x0 - d, y + 13], [x0, y + 26]]); ctx.fill(); poly(ctx, [[x0 + w, y], [x0 + w + d, y + 13], [x0 + w, y + 26]]); ctx.fill(); }
      if (detail > 0) { ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.lineWidth = 2; for (let i = 0; i < 40; i++) { const t = R(); const x = t < 0.5 ? x0 + R() * WALL : ARENA_W + R() * WALL, y = R() * h; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 14, y + 6); ctx.stroke(); } }
      break;
    }
    case 'plaza': {
      // бордюр с фонарями
      ctx.fillStyle = shade(th.wallTop, 1.05); ctx.fillRect(-5, -5, ARENA_W + 10, 5); ctx.fillRect(-5, ARENA_H, ARENA_W + 10, 5); ctx.fillRect(-5, -5, 5, ARENA_H + 10); ctx.fillRect(ARENA_W, -5, 5, ARENA_H + 10);
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      for (let x = 0; x < ARENA_W; x += 40) { ctx.fillRect(x, -WALL, 22, WALL - 6); ctx.fillRect(x + 20, ARENA_H + 6, 22, WALL - 6); }
      break;
    }
    case 'aul': {
      // деревянный частокол
      for (let x = x0; x < x0 + w; x += 12) {
        ctx.fillStyle = R() > 0.5 ? '#6b4a2b' : '#795432'; ctx.fillRect(x, y0, 10, WALL); ctx.fillRect(x + 4, y0 + h - WALL, 10, WALL);
      }
      for (let y = y0; y < y0 + h; y += 12) {
        ctx.fillStyle = R() > 0.5 ? '#6b4a2b' : '#795432'; ctx.fillRect(x0, y, WALL, 10); ctx.fillRect(x0 + w - WALL, y + 4, WALL, 10);
      }
      ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(0, -3, ARENA_W, 3); ctx.fillRect(0, ARENA_H, ARENA_W, 3); ctx.fillRect(-3, 0, 3, ARENA_H); ctx.fillRect(ARENA_W, 0, 3, ARENA_H);
      break;
    }
    case 'snow': {
      // снежный накат поверх низкой ограды
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      for (let x = 0; x < ARENA_W; x += 48) { ellipse(ctx, x + 24, -WALL / 2, 26, WALL * 0.55); ctx.fill(); ellipse(ctx, x + 24, ARENA_H + WALL / 2, 26, WALL * 0.55); ctx.fill(); }
      for (let y = 0; y < ARENA_H; y += 48) { ellipse(ctx, -WALL / 2, y + 24, WALL * 0.55, 26); ctx.fill(); ellipse(ctx, ARENA_W + WALL / 2, y + 24, WALL * 0.55, 26); ctx.fill(); }
      ctx.fillStyle = '#3a5a74';
      for (let x = 24; x < ARENA_W; x += 96) { ctx.fillRect(x, -WALL, 5, WALL); ctx.fillRect(x, ARENA_H, 5, WALL); }
      break;
    }
    case 'steel': {
      // гофрированный забор с предупреждающими полосами
      ctx.fillStyle = '#3b4450';
      for (let x = x0; x < x0 + w; x += 16) { ctx.fillRect(x, y0, 12, WALL); ctx.fillRect(x + 4, y0 + h - WALL, 12, WALL); }
      for (let y = y0; y < y0 + h; y += 16) { ctx.fillRect(x0, y, WALL, 12); ctx.fillRect(x0 + w - WALL, y + 4, WALL, 12); }
      ctx.fillStyle = 'rgba(255,255,255,0.07)';
      for (let x = x0; x < x0 + w; x += 16) { ctx.fillRect(x + 1, y0 + 2, 3, WALL - 4); ctx.fillRect(x + 5, y0 + h - WALL + 2, 3, WALL - 4); }
      for (let x = 0; x < ARENA_W; x += 120) { ctx.fillStyle = (x / 120) % 2 ? '#f59e0b' : '#1f2937'; ctx.fillRect(x, -6, 60, 6); ctx.fillRect(x + 60, ARENA_H, 60, 6); }
      break;
    }
    case 'field': {
      // низкая сухая ограда из камня
      ctx.fillStyle = '#7d6c48';
      for (let x = 0; x < ARENA_W; x += 28) { const d = 3 + R() * 4; rrect(ctx, x, -WALL + 2, 24, WALL - 2 + d, 3); ctx.fill(); rrect(ctx, x + 6, ARENA_H - d, 24, WALL - 2 + d, 3); ctx.fill(); }
      for (let y = 0; y < ARENA_H; y += 28) { const d = 3 + R() * 4; rrect(ctx, -WALL + 2, y + 6, WALL - 2 + d, 24, 3); ctx.fill(); rrect(ctx, ARENA_W - d, y, WALL - 2 + d, 24, 3); ctx.fill(); }
      break;
    }
    case 'marsh': {
      // топкий берег: кривые сваи и тина
      ctx.fillStyle = '#2d3a2e';
      for (let x = 0; x < ARENA_W; x += 44) { ctx.fillRect(x + 6, -WALL, 8, WALL + 6); ctx.fillRect(x + 24, ARENA_H - 6, 8, WALL + 6); }
      for (let y = 0; y < ARENA_H; y += 44) { ctx.fillRect(-WALL, y + 24, WALL + 6, 8); ctx.fillRect(ARENA_W - 6, y + 6, WALL + 6, 8); }
      ctx.fillStyle = 'rgba(52,211,153,0.18)';
      for (let x = 0; x < ARENA_W; x += 90) { ellipse(ctx, x + 45, -4, 34, 6); ctx.fill(); ellipse(ctx, x + 45, ARENA_H + 4, 34, 6); ctx.fill(); }
      break;
    }
  }
  // внутренняя светящаяся кромка — граница поля видна сразу
  ctx.strokeStyle = withAlpha(th.accent, 0.85); ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, ARENA_W - 3, ARENA_H - 3);
}

// ─── Препятствия ────────────────────────────────────────────────────────────────

/** Неровный контур вокруг прямоугольника (для скал и льда) — выступы не больше 8 % размера */
function blob(pts: Array<[number, number]>, x: number, y: number, w: number, h: number, amp: number, R: () => number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const [px, py] = pts[i];
    const cx = x + w / 2, cy = y + h / 2;
    const dx = px - cx, dy = py - cy;
    const k = 1 + (R() - 0.5) * 2 * amp;
    out.push([cx + dx * k, cy + dy * k]);
  }
  return out;
}

function rectPts(x: number, y: number, w: number, h: number, m = 6): Array<[number, number]> {
  // 8 точек по периметру с отступом m от углов
  return [[x + m, y], [x + w - m, y], [x + w, y + m], [x + w, y + h - m], [x + w - m, y + h], [x + m, y + h], [x, y + h - m], [x, y + m]];
}

function smoothPoly(ctx: CanvasRenderingContext2D, pts: Array<[number, number]>): void {
  ctx.beginPath();
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = pts[i], q = pts[(i + 1) % n];
    if (i === 0) ctx.moveTo((p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
    ctx.quadraticCurveTo(q[0], q[1], (q[0] + pts[(i + 2) % n][0]) / 2, (q[1] + pts[(i + 2) % n][1]) / 2);
  }
  ctx.closePath();
}

/** высота «объёма» для вида препятствия */
function extrusion(kind: ObstacleKind, theme: MapTheme): number {
  if (kind === 'tower') return theme === 'aul' ? 34 : 24;
  if (kind === 'building') return 26;
  if (kind === 'fence' || kind === 'stall' || kind === 'hay' || kind === 'sandbag') return 8;
  if (kind === 'crate') return 10;
  if (kind === 'house') return 20;
  if (kind === 'steel') return 24;
  return 14;
}

/** Рисует одно препятствие: тень, боковые грани и крышу по виду */
export function drawObstacle(ctx: CanvasRenderingContext2D, o: ObstacleDef, theme: MapTheme, th: MapPalette, R: () => number, detail: number): void {
  const kind: ObstacleKind = o.kind || 'wall';
  const e = extrusion(kind, theme);
  const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
  const organic = kind === 'rock' || kind === 'boulder' || kind === 'ice';
  // тень
  ctx.fillStyle = 'rgba(0,0,0,0.38)';
  if (organic) { ctx.save(); ctx.translate(9, 13); smoothPoly(ctx, blob(rectPts(o.x, o.y, o.w, o.h), o.x, o.y, o.w, o.h, 0.06, seeded(17 + Math.round(cx) + Math.round(cy)))); ctx.fill(); ctx.restore(); }
  else { rrect(ctx, o.x + 9, o.y + 13, o.w, o.h, 4); ctx.fill(); }
  // боковые грани (низ и правая сторона)
  const side = shade(kind === 'ice' ? th.wall : th.wall, theme === 'aul' ? 0.7 : 0.62);
  if (!organic) {
    ctx.fillStyle = side;
    ctx.fillRect(o.x, o.y + o.h, o.w, e);
    ctx.fillStyle = shade(th.wall, 0.5); ctx.fillRect(o.x + o.w, o.y + 4, e * 0.7, o.h - 4 + e);
  }
  switch (kind) {
    case 'wall': drawWall(ctx, o, th, e, R, detail); break;
    case 'tower': drawTower(ctx, o, th, theme, e, detail); break;
    case 'rock': case 'boulder': drawRock(ctx, o, th, theme, kind === 'boulder', e, detail); break;
    case 'building': drawBuilding(ctx, o, th, e, R, detail); break;
    case 'stall': drawStall(ctx, o, th, e, detail); break;
    case 'house': drawHouse(ctx, o, th, e, R, detail); break;
    case 'fence': drawFence(ctx, o, th, e, detail); break;
    case 'hay': drawHay(ctx, cx, cy - 2, Math.min(o.w, o.h) / 2 + 4); break;
    case 'ice': drawIce(ctx, o, th, e, detail); break;
    case 'crate': drawCrate(ctx, o, e, R, detail); break;
    case 'sandbag': drawSandbag(ctx, o, e, R, detail); break;
    case 'steel': drawSteel(ctx, o, th, theme, e, R, detail); break;
  }
  drawDamage(ctx, o, seeded(77 + Math.round(cx) * 3 + Math.round(cy)), detail);
}

/** трещины и сколы на разрушаемом укрытии: чем меньше прочность — тем заметнее */
function drawDamage(ctx: CanvasRenderingContext2D, o: ObstacleDef, R: () => number, detail: number): void {
  const max = (o as any).maxHp as number | undefined, hp = (o as any).hp as number | undefined;
  if (!max || hp == null || hp < 0 || hp >= max || detail === 0) return;
  const k = 1 - hp / max;
  ctx.save();
  rrect(ctx, o.x, o.y, o.w, o.h, 3); ctx.clip();
  ctx.strokeStyle = `rgba(0,0,0,${0.35 + 0.4 * k})`; ctx.lineWidth = 2;
  const n = Math.ceil(k * 6);
  for (let i = 0; i < n; i++) {
    let x = o.x + R() * o.w, y = o.y + R() * o.h;
    ctx.beginPath(); ctx.moveTo(x, y);
    for (let k2 = 0; k2 < 3; k2++) { x += (R() - 0.5) * 30; y += (R() - 0.5) * 30; ctx.lineTo(x, y); }
    ctx.stroke();
  }
  if (k > 0.5) { ctx.fillStyle = `rgba(0,0,0,${0.25 * k})`; ctx.fillRect(o.x, o.y, o.w, o.h); }
  ctx.restore();
}

function drawCrate(ctx: CanvasRenderingContext2D, o: ObstacleDef, e: number, R: () => number, detail: number): void {
  const g = ctx.createLinearGradient(o.x, o.y, o.x, o.y + o.h);
  g.addColorStop(0, '#c9954f'); g.addColorStop(1, '#8f6431');
  ctx.fillStyle = g; rrect(ctx, o.x, o.y, o.w, o.h, 3); ctx.fill();
  ctx.strokeStyle = '#4a2f14'; ctx.lineWidth = 2; ctx.stroke();
  if (detail === 0) return;
  // диагональные планки и гвозди
  ctx.strokeStyle = 'rgba(60,35,12,0.7)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(o.x + 4, o.y + 4); ctx.lineTo(o.x + o.w - 4, o.y + o.h - 4); ctx.moveTo(o.x + o.w - 4, o.y + 4); ctx.lineTo(o.x + 4, o.y + o.h - 4); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,220,160,0.25)'; ctx.lineWidth = 1.5;
  ctx.strokeRect(o.x + 6, o.y + 6, o.w - 12, o.h - 12);
  ctx.fillStyle = '#3b2610';
  for (const [px, py] of [[o.x + 7, o.y + 7], [o.x + o.w - 7, o.y + 7], [o.x + 7, o.y + o.h - 7], [o.x + o.w - 7, o.y + o.h - 7]]) { ctx.beginPath(); ctx.arc(px, py, 1.8, 0, Math.PI * 2); ctx.fill(); }
  void e; void R;
}

function drawSandbag(ctx: CanvasRenderingContext2D, o: ObstacleDef, e: number, R: () => number, detail: number): void {
  ctx.fillStyle = '#7a6a44'; rrect(ctx, o.x, o.y, o.w, o.h, 8); ctx.fill();
  if (detail === 0) return;
  const bw = 30, bh = Math.min(18, o.h / 2);
  for (let row = 0, y = o.y; y < o.y + o.h - 2; row++, y += bh - 2) {
    for (let x = o.x + (row % 2 ? -bw / 2 : 0); x < o.x + o.w; x += bw) {
      const x1 = Math.max(o.x + 2, x), x2 = Math.min(o.x + o.w - 2, x + bw - 4);
      if (x2 - x1 < 6) continue;
      ctx.fillStyle = R() > 0.5 ? '#9b8a5c' : '#88774c';
      rrect(ctx, x1, y, x2 - x1, bh - 2, 6); ctx.fill();
      ctx.strokeStyle = 'rgba(50,40,20,0.5)'; ctx.lineWidth = 1; ctx.stroke();
    }
  }
  ctx.fillStyle = 'rgba(255,240,200,0.12)'; ctx.fillRect(o.x + 3, o.y + 2, o.w - 6, 4);
  void e;
}

function drawSteel(ctx: CanvasRenderingContext2D, o: ObstacleDef, th: MapPalette, theme: MapTheme, e: number, R: () => number, detail: number): void {
  const g = ctx.createLinearGradient(o.x, o.y, o.x + o.w, o.y + o.h);
  g.addColorStop(0, th.wallTop); g.addColorStop(1, th.wall);
  ctx.fillStyle = g; rrect(ctx, o.x, o.y, o.w, o.h, 4); ctx.fill();
  ctx.strokeStyle = th.wallEdge; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.10)'; ctx.fillRect(o.x + 3, o.y + 3, o.w - 6, 5);
  if (detail === 0) return;
  // заклёпки по периметру и ржавые потёки
  ctx.fillStyle = 'rgba(20,24,30,0.7)';
  const step = 26;
  for (let x = o.x + 12; x < o.x + o.w - 6; x += step) { ctx.beginPath(); ctx.arc(x, o.y + 10, 2.2, 0, Math.PI * 2); ctx.fill(); ctx.beginPath(); ctx.arc(x, o.y + o.h - 10, 2.2, 0, Math.PI * 2); ctx.fill(); }
  for (let y = o.y + 12; y < o.y + o.h - 6; y += step) { ctx.beginPath(); ctx.arc(o.x + 10, y, 2.2, 0, Math.PI * 2); ctx.fill(); ctx.beginPath(); ctx.arc(o.x + o.w - 10, y, 2.2, 0, Math.PI * 2); ctx.fill(); }
  if (detail > 1) {
    for (let i = 0; i < Math.max(2, (o.w * o.h) / 12000); i++) { ctx.fillStyle = `rgba(140,70,30,${0.18 + R() * 0.2})`; ellipse(ctx, o.x + 12 + R() * (o.w - 24), o.y + 12 + R() * (o.h - 24), 6 + R() * 14, 3 + R() * 6, R()); ctx.fill(); }
  }
  // на заводе — вентиляционные решётки и сигнальные лампы
  if (theme === 'steel') {
    ctx.fillStyle = 'rgba(10,14,20,0.55)'; rrect(ctx, o.x + o.w / 2 - 22, o.y + o.h / 2 - 10, 44, 20, 3); ctx.fill();
    ctx.strokeStyle = 'rgba(140,153,171,0.6)'; ctx.lineWidth = 1.5;
    for (let i = -14; i <= 14; i += 7) { ctx.beginPath(); ctx.moveTo(o.x + o.w / 2 + i, o.y + o.h / 2 - 8); ctx.lineTo(o.x + o.w / 2 + i, o.y + o.h / 2 + 8); ctx.stroke(); }
    ctx.fillStyle = '#ff7a1a'; ctx.beginPath(); ctx.arc(o.x + 12, o.y + 12, 3.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ff7a1a'; ctx.beginPath(); ctx.arc(o.x + o.w - 12, o.y + o.h - 12, 3.5, 0, Math.PI * 2); ctx.fill();
  }
  void e;
}

function drawWall(ctx: CanvasRenderingContext2D, o: ObstacleDef, th: MapPalette, e: number, R: () => number, detail: number): void {
  const g = ctx.createLinearGradient(o.x, o.y, o.x, o.y + o.h);
  g.addColorStop(0, th.wallTop); g.addColorStop(1, th.wall);
  ctx.fillStyle = g; rrect(ctx, o.x, o.y, o.w, o.h, 3); ctx.fill();
  ctx.strokeStyle = th.wallEdge; ctx.lineWidth = 2.5; ctx.stroke();
  if (detail === 0) return;
  // кладка: ряды кирпичей со смещением
  const bh = 18, bw = 40;
  for (let row = 0, y = o.y + 6; y < o.y + o.h - 4; row++, y += bh) {
    const off = row % 2 ? bw / 2 : 0;
    for (let x = o.x + 4 - off; x < o.x + o.w - 4; x += bw) {
      const x1 = Math.max(o.x + 4, x), x2 = Math.min(o.x + o.w - 4, x + bw - 3);
      if (x2 - x1 < 8) continue;
      ctx.fillStyle = R() > 0.72 ? 'rgba(255,255,255,0.10)' : R() > 0.8 ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.025)';
      ctx.fillRect(x1, y, x2 - x1, Math.min(bh - 3, o.y + o.h - 4 - y));
    }
  }
  ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.fillRect(o.x + 3, o.y + 2, o.w - 6, 4);
  if (detail > 1) {
    // мох и выбоины по краям
    for (let i = 0; i < Math.max(2, o.w / 50); i++) { ctx.fillStyle = 'rgba(80,120,70,0.35)'; ellipse(ctx, o.x + R() * o.w, o.y + (R() > 0.5 ? 4 : o.h - 5), 10 + R() * 16, 5 + R() * 6, R()); ctx.fill(); }
    for (let i = 0; i < 3; i++) { ctx.fillStyle = 'rgba(0,0,0,0.25)'; ellipse(ctx, o.x + 10 + R() * (o.w - 20), o.y + 10 + R() * (o.h - 20), 4 + R() * 5, 3 + R() * 4, R()); ctx.fill(); }
  }
}

function drawTower(ctx: CanvasRenderingContext2D, o: ObstacleDef, th: MapPalette, theme: MapTheme, e: number, detail: number): void {
  const aul = theme === 'aul';
  const top = aul ? '#a0724c' : th.wallTop, body = aul ? '#7d5636' : th.wall;
  const g = ctx.createLinearGradient(o.x, o.y, o.x + o.w, o.y + o.h);
  g.addColorStop(0, shade(top, 1.12)); g.addColorStop(1, body);
  ctx.fillStyle = g; rrect(ctx, o.x, o.y, o.w, o.h, aul ? 8 : 3); ctx.fill();
  ctx.strokeStyle = aul ? '#3b2616' : th.wallEdge; ctx.lineWidth = 3; ctx.stroke();
  // обход по краю крыши
  const m = aul ? 12 : 10;
  ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 2; rrect(ctx, o.x + m, o.y + m, o.w - 2 * m, o.h - 2 * m, 4); ctx.stroke();
  if (aul) {
    // глинобитная башня: черепица кольцами и светящееся окно
    ctx.fillStyle = shade(body, 0.85); rrect(ctx, o.x + m, o.y + m, o.w - 2 * m, o.h - 2 * m, 14); ctx.fill();
    if (detail > 0) {
      ctx.strokeStyle = 'rgba(0,0,0,0.22)'; ctx.lineWidth = 2;
      for (let r = 10; r < o.w / 2 - m; r += 9) { ctx.beginPath(); ctx.arc(o.x + o.w / 2, o.y + o.h / 2, r, 0, Math.PI * 2); ctx.stroke(); }
      ctx.fillStyle = '#ffd27a'; rrect(ctx, o.x + o.w / 2 - 7, o.y + o.h / 2 - 7, 14, 14, 3); ctx.fill();
      ctx.strokeStyle = '#4a2f1c'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(o.x + o.w / 2, o.y + o.h / 2 - 7); ctx.lineTo(o.x + o.w / 2, o.y + o.h / 2 + 7); ctx.moveTo(o.x + o.w / 2 - 7, o.y + o.h / 2); ctx.lineTo(o.x + o.w / 2 + 7, o.y + o.h / 2); ctx.stroke();
    }
    // знамя на шесте
    ctx.fillStyle = '#3a2a1a'; ctx.beginPath(); ctx.arc(o.x + o.w / 2, o.y + o.h / 2, 3.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#5b4430'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(o.x + o.w / 2, o.y + o.h / 2); ctx.lineTo(o.x + o.w / 2 - 16, o.y + o.h / 2 - 30); ctx.stroke();
    poly(ctx, [[o.x + o.w / 2 - 16, o.y + o.h / 2 - 30], [o.x + o.w / 2 + 4, o.y + o.h / 2 - 27], [o.x + o.w / 2 - 12, o.y + o.h / 2 - 18]]); ctx.fillStyle = '#1d8a4b'; ctx.fill();
  } else {
    // зубцы по углам крепостной башни
    ctx.fillStyle = shade(top, 0.88);
    const bw = 22;
    for (const [qx, qy] of [[o.x + 4, o.y + 4], [o.x + o.w - bw - 4, o.y + 4], [o.x + 4, o.y + o.h - bw - 4], [o.x + o.w - bw - 4, o.y + o.h - bw - 4]]) { ctx.fillRect(qx, qy, bw, bw); }
    ctx.fillStyle = shade(body, 0.8); rrect(ctx, o.x + m, o.y + m, o.w - 2 * m, o.h - 2 * m, 4); ctx.fill();
    if (detail > 0) { ctx.fillStyle = 'rgba(255,176,88,0.85)'; ctx.beginPath(); ctx.arc(o.x + o.w / 2, o.y + o.h / 2, 5, 0, Math.PI * 2); ctx.fill(); }
  }
}

function drawRock(ctx: CanvasRenderingContext2D, o: ObstacleDef, th: MapPalette, theme: MapTheme, round: boolean, e: number, detail: number): void {
  const R = seeded(Math.round(o.x * 3 + o.y * 7 + o.w));
  const pts = blob(rectPts(o.x, o.y, o.w, o.h, round ? 14 : 4), o.x, o.y, o.w, o.h, round ? 0.1 : 0.05, R);
  const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
  // свет сверху-слева, тёмная грань снизу-справа — глыба читается объёмной
  const base = theme === 'snow' ? '#47535f' : theme === 'field' ? '#6f6650' : th.wall;
  const g = ctx.createRadialGradient(cx - o.w * 0.25, cy - o.h * 0.3, 2, cx + o.w * 0.05, cy + o.h * 0.1, Math.max(o.w, o.h) * 0.8);
  g.addColorStop(0, shade(base, 1.55)); g.addColorStop(0.45, shade(base, 1.1)); g.addColorStop(0.8, base); g.addColorStop(1, shade(base, theme === 'snow' ? 0.6 : 0.7));
  smoothPoly(ctx, pts); ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = theme === 'snow' ? '#243039' : shade(th.wallEdge, 0.8); ctx.lineWidth = 3.5; ctx.stroke();
  // тёмная грань снизу-справа
  ctx.save(); smoothPoly(ctx, pts); ctx.clip();
  const sg = ctx.createLinearGradient(cx, cy, cx + o.w * 0.6, cy + o.h * 0.6);
  sg.addColorStop(0, 'rgba(0,0,0,0)'); sg.addColorStop(1, 'rgba(0,0,0,0.28)');
  ctx.fillStyle = sg; ctx.fillRect(o.x - 12, o.y - 12, o.w + 24, o.h + 24);
  ctx.restore();
  if (detail === 0) return;
  // пласты
  ctx.save(); smoothPoly(ctx, pts); ctx.clip();
  // слоистые пласты: чередующиеся тёмные и светлые полосы, разделённые волнистыми швами
  const bands = 4;
  for (let i = 1; i <= bands; i++) {
    const yy = o.y + (o.h * i) / (bands + 1);
    ctx.beginPath(); ctx.moveTo(o.x - 10, yy);
    for (let x = o.x - 10; x <= o.x + o.w + 10; x += 20) ctx.lineTo(x, yy + Math.sin(x / 23 + i) * 5);
    if (i % 2) { ctx.lineTo(o.x + o.w + 10, yy + o.h / (bands + 1)); ctx.lineTo(o.x - 10, yy + o.h / (bands + 1)); ctx.closePath(); ctx.fillStyle = theme === 'snow' ? 'rgba(0,0,0,0.10)' : 'rgba(0,0,0,0.13)'; ctx.fill(); }
  }
  ctx.strokeStyle = theme === 'snow' ? 'rgba(0,0,0,0.28)' : 'rgba(25,12,5,0.55)'; ctx.lineWidth = 3.5;
  for (let i = 1; i <= bands; i++) {
    const yy = o.y + (o.h * i) / (bands + 1);
    ctx.beginPath(); ctx.moveTo(o.x - 10, yy);
    for (let x = o.x - 10; x <= o.x + o.w + 10; x += 20) ctx.lineTo(x, yy + Math.sin(x / 23 + i) * 5);
    ctx.stroke();
  }
  // светлая верхняя кромка
  ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(o.x + 6, o.y + 5); ctx.lineTo(o.x + o.w - 6, o.y + 5); ctx.stroke();
  if (theme === 'snow') {
    // снежная шапка
    ctx.fillStyle = 'rgba(240,248,255,0.92)';
    ellipse(ctx, cx - o.w * 0.12, cy - o.h * 0.22, o.w * 0.42, o.h * 0.3, -0.3); ctx.fill();
    ellipse(ctx, cx + o.w * 0.2, cy - o.h * 0.05, o.w * 0.2, o.h * 0.14, 0.2); ctx.fill();
  }
  ctx.restore();
  if (detail > 1) {
    ctx.fillStyle = 'rgba(255,255,255,0.18)'; smoothPoly(ctx, pts.slice(0, 3).map(([x, y]) => [cx + (x - cx) * 0.7, cy + (y - cy) * 0.7] as [number, number])); ctx.fill();
    // осколки у подножия
    for (let i = 0; i < 5; i++) { const a = R() * Math.PI * 2; ctx.fillStyle = shade(th.wall, 0.9); ellipse(ctx, cx + Math.cos(a) * (o.w / 2 + 12), cy + Math.sin(a) * (o.h / 2 + 14) + 6, 4 + R() * 5, 3 + R() * 3, R()); ctx.fill(); }
  }
}

function drawIce(ctx: CanvasRenderingContext2D, o: ObstacleDef, th: MapPalette, e: number, detail: number): void {
  const R = seeded(Math.round(o.x * 5 + o.y * 3 + o.h));
  const pts = blob(rectPts(o.x, o.y, o.w, o.h, 10), o.x, o.y, o.w, o.h, 0.08, R);
  const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
  // холодное свечение вокруг глыбы
  const glow = ctx.createRadialGradient(cx, cy, Math.min(o.w, o.h) * 0.3, cx, cy, Math.max(o.w, o.h) * 0.75);
  glow.addColorStop(0, 'rgba(125,211,252,0.25)'); glow.addColorStop(1, 'rgba(125,211,252,0)');
  ellipse(ctx, cx, cy, o.w * 0.8, o.h * 0.85); ctx.fillStyle = glow; ctx.fill();
  const g = ctx.createLinearGradient(o.x, o.y, o.x + o.w, o.y + o.h);
  g.addColorStop(0, '#c9efff'); g.addColorStop(0.5, '#6cc3ee'); g.addColorStop(1, '#2f7fb0');
  smoothPoly(ctx, pts); ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = 'rgba(235,250,255,0.85)'; ctx.lineWidth = 2.5; ctx.stroke();
  if (detail === 0) return;
  // грани кристалла
  ctx.save(); smoothPoly(ctx, pts); ctx.clip();
  for (let i = 0; i < 5; i++) {
    const a = R() * Math.PI * 2;
    poly(ctx, [[cx, cy], [cx + Math.cos(a) * o.w, cy + Math.sin(a) * o.h], [cx + Math.cos(a + 0.9) * o.w, cy + Math.sin(a + 0.9) * o.h]]);
    ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.18)' : 'rgba(20,80,130,0.18)'; ctx.fill();
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(cx - o.w * 0.3, cy + o.h * 0.2); ctx.lineTo(cx + o.w * 0.05, cy - o.h * 0.15); ctx.lineTo(cx + o.w * 0.3, cy - o.h * 0.05); ctx.stroke();
  ctx.restore();
  ctx.fillStyle = 'rgba(255,255,255,0.7)'; ellipse(ctx, cx - o.w * 0.22, cy - o.h * 0.24, 6, 3.5, -0.5); ctx.fill();
}

function drawBuilding(ctx: CanvasRenderingContext2D, o: ObstacleDef, th: MapPalette, e: number, R: () => number, detail: number): void {
  // парапет и плоская крыша
  const g = ctx.createLinearGradient(o.x, o.y, o.x + o.w, o.y + o.h);
  g.addColorStop(0, th.wallTop); g.addColorStop(1, th.wall);
  ctx.fillStyle = g; rrect(ctx, o.x, o.y, o.w, o.h, 4); ctx.fill();
  ctx.strokeStyle = th.wallEdge; ctx.lineWidth = 2.5; ctx.stroke();
  ctx.fillStyle = shade(th.wall, 0.86); rrect(ctx, o.x + 10, o.y + 10, o.w - 20, o.h - 20, 3); ctx.fill();
  if (detail === 0) return;
  // вентиляционные блоки и световой фонарь
  ctx.fillStyle = '#8794a8'; rrect(ctx, o.x + 22, o.y + 22, 30, 24, 3); ctx.fill();
  ctx.fillStyle = '#3a4352'; ctx.beginPath(); ctx.arc(o.x + 37, o.y + 34, 8, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#6f7b8e'; rrect(ctx, o.x + o.w - 56, o.y + o.h - 52, 34, 30, 3); ctx.fill();
  ctx.fillStyle = 'rgba(120,200,255,0.55)'; rrect(ctx, o.x + o.w - 60, o.y + 24, 38, 16, 2); ctx.fill();
  ctx.fillStyle = 'rgba(120,200,255,0.35)'; rrect(ctx, o.x + 20, o.y + o.h - 44, 16, 26, 2); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 1.5;
  for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo(o.x + 18, o.y + 70 + i * 9); ctx.lineTo(o.x + 46, o.y + 70 + i * 9); ctx.stroke(); }
  ctx.fillStyle = 'rgba(255,255,255,0.10)'; ctx.fillRect(o.x + 3, o.y + 2, o.w - 6, 4);
  if (detail > 1) { ctx.fillStyle = withAlpha(th.accent, 0.5); ctx.font = `700 13px system-ui, sans-serif`; ctx.textAlign = 'right'; ctx.fillText(String(1 + (Math.round(o.x / 100) % 9)), o.x + o.w - 16, o.y + o.h - 16); }
}

function drawStall(ctx: CanvasRenderingContext2D, o: ObstacleDef, th: MapPalette, e: number, detail: number): void {
  const stripe = 20;
  for (let x = o.x, i = 0; x < o.x + o.w; x += stripe, i++) {
    ctx.fillStyle = i % 2 ? '#f1e4c8' : '#c8503c';
    ctx.fillRect(x, o.y, Math.min(stripe, o.x + o.w - x), o.h);
  }
  ctx.strokeStyle = 'rgba(60,20,10,0.7)'; ctx.lineWidth = 2.5; rrect(ctx, o.x + 1, o.y + 1, o.w - 2, o.h - 2, 4); ctx.stroke();
  if (detail === 0) return;
  // гребень тента и столбики по углам
  ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.fillRect(o.x + 2, o.y + o.h / 2 - 3, o.w - 4, 6);
  ctx.fillStyle = '#f1e4c8'; for (const [px, py] of [[o.x + 4, o.y + 4], [o.x + o.w - 10, o.y + 4], [o.x + 4, o.y + o.h - 10], [o.x + o.w - 10, o.y + o.h - 10]]) { ctx.beginPath(); ctx.arc(px + 3, py + 3, 4, 0, Math.PI * 2); ctx.fill(); }
  ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.fillRect(o.x + 2, o.y + 2, o.w - 4, 5);
  // товар: ящики с фруктами
  ctx.fillStyle = '#8a5a2b'; rrect(ctx, o.x + 30, o.y + o.h / 2 - 11, 30, 22, 2); ctx.fill();
  ctx.fillStyle = '#e8563c'; for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.arc(o.x + 37 + (i % 3) * 8, o.y + o.h / 2 - 5 + Math.floor(i / 3) * 9, 3.2, 0, Math.PI * 2); ctx.fill(); }
  ctx.fillStyle = '#d9a52b'; for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.arc(o.x + o.w - 68 + (i % 3) * 8, o.y + o.h / 2 - 5 + Math.floor(i / 3) * 9, 3.2, 0, Math.PI * 2); ctx.fill(); }
}

function drawHouse(ctx: CanvasRenderingContext2D, o: ObstacleDef, th: MapPalette, e: number, R: () => number, detail: number): void {
  // плоская глинобитная крыша со светящимся окном и дровами
  const g = ctx.createLinearGradient(o.x, o.y, o.x + o.w, o.y + o.h);
  g.addColorStop(0, '#a9714b'); g.addColorStop(1, '#7f5233');
  ctx.fillStyle = g; rrect(ctx, o.x, o.y, o.w, o.h, 9); ctx.fill();
  ctx.strokeStyle = '#432917'; ctx.lineWidth = 3; ctx.stroke();
  if (detail === 0) return;
  // торцы балок по краям
  ctx.fillStyle = '#3f2a18';
  for (let x = o.x + 16; x < o.x + o.w - 10; x += 22) { ctx.fillRect(x, o.y - 3, 7, 8); ctx.fillRect(x, o.y + o.h - 5, 7, 8); }
  for (let y = o.y + 16; y < o.y + o.h - 10; y += 22) { ctx.fillRect(o.x - 3, y, 8, 7); ctx.fillRect(o.x + o.w - 5, y, 8, 7); }
  // глиняная печь-тандыр
  ctx.fillStyle = '#5a3a22'; ctx.beginPath(); ctx.arc(o.x + o.w - 44, o.y + 44, 17, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#b5703f'; ctx.beginPath(); ctx.arc(o.x + o.w - 44, o.y + 44, 13, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#2a1a0e'; ctx.beginPath(); ctx.arc(o.x + o.w - 44, o.y + 44, 5, 0, Math.PI * 2); ctx.fill();
  // тёплое окно и дымок
  ctx.fillStyle = '#ffcf73'; rrect(ctx, o.x + 24, o.y + o.h - 42, 20, 15, 2); ctx.fill();
  ctx.strokeStyle = '#432917'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(o.x + 34, o.y + o.h - 42); ctx.lineTo(o.x + 34, o.y + o.h - 27); ctx.stroke();
  // приставная лестница
  ctx.strokeStyle = '#d2b07a'; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.moveTo(o.x + 70, o.y + 18); ctx.lineTo(o.x + 70, o.y + 54); ctx.moveTo(o.x + 84, o.y + 18); ctx.lineTo(o.x + 84, o.y + 54); ctx.stroke();
  for (let y = o.y + 22; y <= o.y + 52; y += 9) { ctx.beginPath(); ctx.moveTo(o.x + 70, y); ctx.lineTo(o.x + 84, y); ctx.stroke(); }
  ctx.fillStyle = 'rgba(255,255,255,0.14)'; rrect(ctx, o.x + 3, o.y + 3, o.w - 6, 6, 3); ctx.fill();
}

function drawFence(ctx: CanvasRenderingContext2D, o: ObstacleDef, th: MapPalette, e: number, detail: number): void {
  const g = ctx.createLinearGradient(o.x, o.y, o.x, o.y + o.h);
  g.addColorStop(0, '#a39c90'); g.addColorStop(1, '#6f6a60');
  ctx.fillStyle = g; rrect(ctx, o.x, o.y, o.w, o.h, 4); ctx.fill();
  ctx.strokeStyle = '#3a3732'; ctx.lineWidth = 2; ctx.stroke();
  if (detail === 0) return;
  // каменная кладка и деревянные столбики
  ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 1.5;
  for (let x = o.x + 18; x < o.x + o.w; x += 18) { ctx.beginPath(); ctx.moveTo(x, o.y + 2); ctx.lineTo(x, o.y + o.h - 2); ctx.stroke(); }
  ctx.fillStyle = '#7a5230';
  for (let x = o.x + 12; x < o.x + o.w - 6; x += 60) { rrect(ctx, x, o.y + o.h / 2 - 5, 9, 10, 2); ctx.fill(); }
  ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(o.x + 2, o.y + 2, o.w - 4, 3);
}

// ─── Свет и погода ──────────────────────────────────────────────────────────────

export interface MapLight { x: number; y: number; r: number; flicker: number }

/** Источники света карты: ТВ мягко «мерцает» ими, чтобы сцена была живой */
export function mapLights(mapId: number): MapLight[] {
  const map = mapById(mapId);
  const L: MapLight[] = [];
  switch (map.theme) {
    case 'stone':
      for (const p of [[70, 70], [ARENA_W - 70, 70], [70, ARENA_H - 70], [ARENA_W - 70, ARENA_H - 70]]) L.push({ x: p[0], y: p[1], r: 230, flicker: 1 });
      for (const o of map.obstacles) if (o.kind === 'tower') L.push({ x: o.x + o.w / 2, y: o.y + o.h / 2, r: 200, flicker: 1 });
      break;
    case 'canyon':
      L.push({ x: ARENA_W / 2, y: ARENA_H / 2, r: 700, flicker: 0 });
      break;
    case 'plaza':
      for (const p of [[40, 40], [ARENA_W - 40, 40], [40, ARENA_H - 40], [ARENA_W - 40, ARENA_H - 40], [ARENA_W / 2, 40], [ARENA_W / 2, ARENA_H - 40]]) L.push({ x: p[0], y: p[1], r: 260, flicker: 0.3 });
      break;
    case 'aul':
      for (const o of map.obstacles) if (o.kind === 'house' || o.kind === 'tower') L.push({ x: o.x + o.w / 2, y: o.y + o.h / 2, r: 190, flicker: 0.8 });
      break;
    case 'snow':
      L.push({ x: ARENA_W / 2, y: ARENA_H / 2, r: 800, flicker: 0 });
      break;
    case 'steel':
      // горны по углам центрального цеха и лампы по периметру
      for (const o of map.obstacles) if (o.kind === 'steel' && o.x > 700 && o.x < 1200) for (const [dx, dy] of [[-10, -10], [o.w + 10, -10], [-10, o.h + 10], [o.w + 10, o.h + 10]]) L.push({ x: o.x + dx, y: o.y + dy, r: 150, flicker: 1 });
      for (const p of [[60, 60], [ARENA_W - 60, 60], [60, ARENA_H - 60], [ARENA_W - 60, ARENA_H - 60], [ARENA_W / 2, 60], [ARENA_W / 2, ARENA_H - 60]]) L.push({ x: p[0], y: p[1], r: 200, flicker: 0.2 });
      break;
    case 'field':
      L.push({ x: ARENA_W / 2, y: ARENA_H / 2, r: 1000, flicker: 0 });
      for (const o of map.obstacles) if (o.kind === 'hay') L.push({ x: o.x + o.w / 2, y: o.y + o.h / 2, r: 120, flicker: 0 });
      break;
    case 'marsh':
      for (let i = 0; i < 6; i++) L.push({ x: 300 + i * 280, y: 560 + (i % 2 ? -120 : 120), r: 170, flicker: 1 });
      break;
  }
  return L;
}

// ─── Вся сцена ──────────────────────────────────────────────────────────────────

export interface PaintOpts {
  /** 0 — эскиз (мелкие превью), 1 — обычная детализация, 2 — максимум */
  detail?: 0 | 1 | 2;
  /** рисовать землю вокруг стен (по умолчанию да) */
  surroundings?: boolean;
  /** рисовать разметку возрождения и эмблему (по умолчанию да) */
  markings?: boolean;
  /** препятствия из состояния матча (разрушенные исчезают, повреждённые — с трещинами); по умолчанию — из карты */
  obstacles?: ObstacleDef[];
  /** затемнение ночной карты (ТВ рисует ночь отдельно, с «фарами» танков) */
  night?: boolean;
  /** рисовать турели карты как тумбы (по умолчанию да — для превью) */
  turrets?: boolean;
}

/**
 * Рисует сцену карты. Контекст должен быть настроен так, чтобы одна единица арены
 * занимала нужное число пикселей, а точка (0, 0) была левым верхним углом арены.
 */
export function paintArena(ctx: CanvasRenderingContext2D, mapId: number, opts: PaintOpts = {}): void {
  const map = mapById(mapId);
  const th = MAP_PALETTES[map.theme];
  const R = seeded(911 + map.id * 7919);
  const detail = opts.detail ?? 1;
  ctx.save();
  ctx.lineJoin = 'round';
  if (opts.surroundings !== false) paintSurroundings(ctx, map, th, R, detail);
  paintFloor(ctx, map, th, R, detail);
  paintZones(ctx, map.zones, R, detail);
  if (opts.markings !== false) paintMarkings(ctx, map, th, detail);
  paintBorder(ctx, map, th, R, detail);
  for (const o of opts.obstacles || map.obstacles) drawObstacle(ctx, o, map.theme, th, R, detail);
  if (opts.turrets !== false) for (const t of map.turrets) drawTurretPad(ctx, t.x, t.y, th);
  if (map.weather === 'night' && opts.night !== false) {
    ctx.fillStyle = 'rgba(4,6,14,0.5)'; ctx.fillRect(-MARGIN_X - 40, -MARGIN_Y - 40, ARENA_W + 2 * (MARGIN_X + 40), ARENA_H + 2 * (MARGIN_Y + 40));
    ctx.globalCompositeOperation = 'lighter';
    for (const t of map.turrets) { const lg = ctx.createRadialGradient(t.x, t.y, 10, t.x, t.y, 200); lg.addColorStop(0, 'rgba(255,140,60,0.25)'); lg.addColorStop(1, 'rgba(255,140,60,0)'); ctx.fillStyle = lg; ctx.fillRect(t.x - 200, t.y - 200, 400, 400); }
    ctx.globalCompositeOperation = 'source-over';
  }
  ctx.restore();
}

/** Тумба турели: восьмиугольник с болтами — сама пушка рисуется поверх в бою */
export function drawTurretPad(ctx: CanvasRenderingContext2D, x: number, y: number, th: MapPalette): void {
  ctx.save(); ctx.translate(x, y);
  ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.beginPath(); ctx.arc(4, 6, 30, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath();
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + Math.PI / 8; const px = Math.cos(a) * 30, py = Math.sin(a) * 30; if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); }
  ctx.closePath(); ctx.fillStyle = '#3a414c'; ctx.fill(); ctx.strokeStyle = th.wallEdge; ctx.lineWidth = 2; ctx.stroke();
  ctx.beginPath(); ctx.arc(0, 0, 20, 0, Math.PI * 2); ctx.fillStyle = '#59616e'; ctx.fill();
  ctx.strokeStyle = withAlpha(th.accent, 0.7); ctx.lineWidth = 1.5; ctx.stroke();
  ctx.fillStyle = '#20242b';
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; ctx.beginPath(); ctx.arc(Math.cos(a) * 25, Math.sin(a) * 25, 2, 0, Math.PI * 2); ctx.fill(); }
  ctx.restore();
}

/** Стороны и отступы сцены в единицах арены */
export const SCENE = { x: -MARGIN_X, y: -MARGIN_Y, w: ARENA_W + 2 * MARGIN_X, h: ARENA_H + 2 * MARGIN_Y };
