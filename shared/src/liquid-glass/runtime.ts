// ─── «Жидкое стекло» — runtime (браузер) ────────────────────────────────────────
// Устанавливает в документ таблицу стилей и SVG-фильтр линзы, вешает переменные
// на корень, анимирует рябь, ведёт блик за пальцем/курсором и следит за FPS:
// если стекло просаживает кадры — автоматически снижает качество.
import {
  resolveQuality, detectChromium, detectMobile, GLASS_DEFAULTS, type LiquidGlassConfig, type GlassThemeContext,
  type GlassQuality,
} from './config';
import { glassVars, lensScales, LIQUID_GLASS_CSS, type ResolvedQuality } from './css';

export type { ResolvedQuality };

export interface GlassDevice { chromium: boolean; mobile: boolean }


export function detectDevice(win?: Pick<Window, 'navigator' | 'innerWidth'>): GlassDevice {
  const nav = win?.navigator || (typeof navigator !== 'undefined' ? navigator : undefined);
  const ua = nav?.userAgent || '';
  const brands = (nav as any)?.userAgentData?.brands as Array<{ brand?: string }> | undefined;
  return {
    chromium: typeof CSS !== 'undefined' && detectChromium(ua, brands) && supportsBackdrop(),
    mobile: detectMobile(nav?.maxTouchPoints || 0, ua, win?.innerWidth || (typeof window !== 'undefined' ? window.innerWidth : 0)),
  };
}

function supportsBackdrop(): boolean {
  try {
    if (typeof CSS === 'undefined' || !CSS.supports) return false;
    return CSS.supports('backdrop-filter', 'blur(1px)') || CSS.supports('-webkit-backdrop-filter', 'blur(1px)');
  } catch { return false; }
}

// ─── Карта линзы: SDF скруглённого прямоугольника ────────────────────────────────

/**
 * Карта смещений для feDisplacementMap (xChannelSelector=R, yChannelSelector=G):
 * в центре нейтральна (128,128), у кромки вектор направлен к центру — сквозь край
 * стекла видно то, что находится дальше внутрь, как в толстой линзе.
 * Возвращает { r, g, b, a } массивы size×size.
 */
export function buildLensMap(size: number, radiusFrac = 0.16, edgeFrac = 0.30): { data: Uint8ClampedArray; size: number } {
  const data = new Uint8ClampedArray(size * size * 4);
  const b = 0.5;            // половина стороны в нормированных координатах
  const r = radiusFrac;     // радиус углов
  // SDF скруглённого прямоугольника с центром в (0,0)
  const sdf = (px: number, py: number): number => {
    const qx = Math.abs(px) - b + r, qy = Math.abs(py) - b + r;
    const ox = Math.max(qx, 0), oy = Math.max(qy, 0);
    return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r;
  };
  const e = 1 / size;       // шаг для численного градиента
  const smooth = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const px = (i + 0.5) / size - 0.5, py = (j + 0.5) / size - 0.5;
      const d = sdf(px, py);
      const k = (j * size + i) * 4;
      if (d >= 0) { data[k] = 128; data[k + 1] = 128; data[k + 2] = 0; data[k + 3] = 255; continue; }
      // наружная нормаль численно; внутрь = минус нормаль
      const nx = (sdf(px + e, py) - sdf(px - e, py)) / (2 * e);
      const ny = (sdf(px, py + e) - sdf(px, py - e)) / (2 * e);
      const len = Math.hypot(nx, ny) || 1;
      const dist = -d;                               // расстояние до кромки
      const m = Math.pow(1 - smooth(dist / edgeFrac), 1.7);  // 1 у кромки → 0 в глубине
      data[k] = 128 - 127 * (nx / len) * m;
      data[k + 1] = 128 - 127 * (ny / len) * m;
      data[k + 2] = 0;
      data[k + 3] = 255;
    }
  }
  return { data, size };
}

let lensMapDataUri: string | null = null;
function lensMapUri(): string {
  if (lensMapDataUri) return lensMapDataUri;
  if (typeof document === 'undefined') return '';
  const size = 192;
  const { data } = buildLensMap(size);
  const canvas = document.createElement('canvas');
  canvas.width = size; canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const img = ctx.createImageData(size, size);
  img.data.set(data);
  ctx.putImageData(img, 0, 0);
  try { lensMapDataUri = canvas.toDataURL('image/png'); } catch { lensMapDataUri = ''; }
  return lensMapDataUri;
}

// ─── SVG-фильтр ──────────────────────────────────────────────────────────────────

const FILTER_ID = 'lg-refract';
const FILTER_ATTRS = ['x', 'y', 'width', 'height', 'color-interpolation-filters', 'filterUnits'];

function filterMarkup(cfg: LiquidGlassConfig, chromatic: boolean): string {
  const { edge, ripple } = lensScales(cfg);
  const ch = chromatic ? Math.min(0.6, cfg.chromatic * 0.5) : 0;
  const map = `<feImage href="${lensMapUri()}" x="0" y="0" width="1" height="1" preserveAspectRatio="none" result="map"/>`;
  const turb = `<feTurbulence type="fractalNoise" baseFrequency="0.011 0.017" numOctaves="2" seed="7" result="rippleNoise"/><feGaussianBlur in="rippleNoise" stdDeviation="1.2" result="rippleSoft"/>`;
  const disp = (scale: number, result: string) =>
    `<feDisplacementMap in="SourceGraphic" in2="map" scale="${scale}" xChannelSelector="R" yChannelSelector="G" result="${result}"/>`;
  const iso = (input: string, row: string, result: string) =>
    `<feColorMatrix in="${input}" values="${row} 0 0 0 1 0" result="${result}"/>`;
  const add = (a: string, b: string, result: string) =>
    `<feComposite in="${a}" in2="${b}" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" result="${result}"/>`;
  let lens: string;
  if (ch > 0.001 && edge > 0) {
    const lo = Math.round(edge * (1 - ch)), hi = Math.round(edge * (1 + ch));
    lens = map
      + disp(lo, 'dR') + iso('dR', '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0', 'cR')
      + disp(edge, 'dG') + iso('dG', '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0', 'cG')
      + disp(hi, 'dB') + iso('dB', '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0', 'cB')
      + add('cR', 'cG', 'cRG') + add('cRG', 'cB', 'lens');
  } else {
    lens = map + disp(edge, 'lens');
  }
  const tail = ripple > 0
    ? turb + `<feDisplacementMap in="lens" in2="rippleSoft" scale="${ripple}" xChannelSelector="R" yChannelSelector="G"/>`
    : '';
  return `<filter id="${FILTER_ID}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB" filterUnits="objectBoundingBox">${lens}${tail}</filter>`;
}

// ─── Состояние ───────────────────────────────────────────────────────────────────

interface State {
  installed: boolean;
  quality: ResolvedQuality | null;
  cfg: LiquidGlassConfig | null;
  qualityOverride: GlassQuality | null;
  rippleTimer: number | null;
  perfTimer: number | null;
  lastMove: number;
  moveRaf: number | null;
  onDowngrade: ((q: ResolvedQuality) => void) | null;
  theme: GlassThemeContext;
  glareTimer: any;
}
const state: State = {
  installed: false, quality: null, cfg: null, qualityOverride: null,
  rippleTimer: null, perfTimer: null, lastMove: 0, moveRaf: null, onDowngrade: null, theme: {}, glareTimer: null,
};

/** Один раз на страницу: стили, SVG-фильтр, блик за указателем */
export function installLiquidGlass(doc: Document = document): void {
  if (state.installed) return;
  state.installed = true;
  if (!doc.getElementById('lg-style')) {
    const style = doc.createElement('style');
    style.id = 'lg-style';
    style.textContent = LIQUID_GLASS_CSS;
    doc.head.appendChild(style);
  }
  if (!doc.getElementById('lg-defs')) {
    const holder = doc.createElement('div');
    holder.id = 'lg-defs';
    holder.setAttribute('aria-hidden', 'true');
    holder.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
    holder.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" focusable="false">${filterMarkup(GLASS_DEFAULTS, true)}</svg>`;
    doc.body.appendChild(holder);
  }
  // Блик за пальцем или курсором — делегирование, без подписки на каждый элемент
  const onMove = (ev: PointerEvent) => {
    const cfg = state.cfg;
    if (!cfg || !cfg.enabled || !cfg.reactive || ev.pointerType === 'touch' && ev.type !== 'pointerdown') return;
    const target = ev.target as Element | null;
    const el = target && target.closest ? target.closest('.lg') as HTMLElement | null : null;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const mx = ((ev.clientX - rect.left) / rect.width) * 100;
    const my = ((ev.clientY - rect.top) / rect.height) * 100;
    if (state.moveRaf) return;
    state.moveRaf = requestAnimationFrame(() => {
      state.moveRaf = null;
      const max = parseFloat(getComputedStyle(el).getPropertyValue('--lg-glare-max')) || 0.3;
      el.style.setProperty('--lg-mx', `${mx.toFixed(1)}%`);
      el.style.setProperty('--lg-my', `${my.toFixed(1)}%`);
      el.style.setProperty('--lg-glare-a', String(max));
      state.lastMove = performance.now();
      clearTimeout(state.glareTimer);
      state.glareTimer = setTimeout(() => {
        // блик мягко гаснет, когда палец или курсор останавливается или уходит
        el.style.setProperty('--lg-glare-a', '0');
      }, 900);
    });
  };
  doc.addEventListener('pointermove', onMove, { passive: true });
  doc.addEventListener('pointerdown', onMove, { passive: true });
}

/**
 * Порог качества после просадки FPS. Держится только до перезагрузки страницы: heavy-момент
 * (конфетти, раздача ролей) не должен навсегда лишать ТВ линзы — при следующем открытии
 * стекло снова пробует высокое качество. Вернуть сразу можно из админки («Вернуть качество»).
 */
let qualityCap: ResolvedQuality | null = null;
export function readQualityCap(_storage?: Storage | null): ResolvedQuality | null { return qualityCap; }
export function clearQualityCap(_storage?: Storage | null): void { qualityCap = null; }

/** Принудительное качество (админка: «Авто / Высокое / Среднее / Лёгкое») */
export function setQualityOverride(q: GlassQuality | null): void {
  state.qualityOverride = q;
  if (state.cfg) applyLiquidGlass({ cfg: state.cfg, theme: state.theme, device: detectDevice() });
}

const order: ResolvedQuality[] = ['low', 'medium', 'high'];
const capOf = (q: ResolvedQuality): ResolvedQuality => {
  const cap = readQualityCap();
  return cap && order.indexOf(cap) < order.indexOf(q) ? cap : q;
};

export function currentQuality(): ResolvedQuality | null { return state.quality; }

/**
 * Применить конфиг к клиенту: переменные на корне, атрибут на <html>, фильтр, анимации.
 * Возвращает фактическое качество (auto уже раскрыт, ограничение по FPS учтено).
 */
export function applyLiquidGlass(opts: {
  cfg: LiquidGlassConfig; theme: GlassThemeContext; device?: GlassDevice; root?: HTMLElement | null; html?: HTMLElement | null; doc?: Document;
}): ResolvedQuality {
  const doc = opts.doc || document;
  installLiquidGlass(doc);
  const cfg = opts.cfg;
  const device = opts.device || detectDevice();
  let q = resolveQuality(state.qualityOverride ?? cfg.quality, device);
  if (state.qualityOverride == null) q = capOf(q);
  state.cfg = cfg;
  state.quality = q;
  state.theme = opts.theme;

  const root = opts.root || doc.documentElement;
  const html = opts.html || doc.documentElement;
  html.setAttribute('data-lg', cfg.enabled ? 'on' : 'off');
  const vars = glassVars(cfg, opts.theme, q);
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);

  // SVG-фильтр: обновляем масштабы под конфиг (один фильтр на страницу — конфиг общий)
  const holder = doc.getElementById('lg-defs');
  if (holder) {
    const useLens = q === 'high' && (cfg.refraction > 0.01 || cfg.ripple > 0.01);
    const svg = holder.querySelector('svg');
    if (svg && useLens) svg.innerHTML = filterMarkup(cfg, cfg.chromatic > 0.01);
  }
  startRipple(cfg, q, doc);
  startPerfGuard(cfg, q);
  return q;
}

/**
 * Собственный фильтр линзы с масштабами данного конфига (для предпросмотра в админке,
 * где у образца другие ползунки, чем у всей панели). Идентично id, повторно — обновляет.
 */
export function registerGlassFilter(id: string, cfg: LiquidGlassConfig, doc: Document = document): void {
  installLiquidGlass(doc);
  let svg = doc.getElementById('lg-defs')?.querySelector('svg');
  if (!svg) return;
  let f = svg.querySelector(`filter[id="${id}"]`);
  if (!f) { f = doc.createElementNS('http://www.w3.org/2000/svg', 'filter'); f.id = id; svg.appendChild(f); }
  const tmp = doc.createElementNS('http://www.w3.org/2000/svg', 'g');
  tmp.innerHTML = filterMarkup(cfg, cfg.chromatic > 0.01);
  const src = tmp.querySelector('filter');
  if (src) { f.innerHTML = src.innerHTML; for (const a of ['x', 'y', 'width', 'height', 'color-interpolation-filters', 'filterUnits']) f.setAttribute(a, src.getAttribute(a) || ''); }
}

/** Отключить стекло и остановить все циклы */
export function stopLiquidGlass(doc: Document = document): void {
  if (state.rippleTimer != null) { clearInterval(state.rippleTimer); state.rippleTimer = null; }
  if (state.perfTimer != null) { clearInterval(state.perfTimer); state.perfTimer = null; }
  doc.documentElement.setAttribute('data-lg', 'off');
  state.cfg = null; state.quality = null;
}

// ─── Живая рябь ──────────────────────────────────────────────────────────────────

function reducedMotion(): boolean {
  return typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function startRipple(cfg: LiquidGlassConfig, q: ResolvedQuality, doc: Document): void {
  if (state.rippleTimer != null) { clearInterval(state.rippleTimer); state.rippleTimer = null; }
  if (q !== 'high' || cfg.ripple <= 0.01 || cfg.motion <= 0.01 || reducedMotion()) return;
  const turb = doc.querySelector('#lg-defs feTurbulence');
  if (!turb) return;
  const disp = doc.querySelector('#lg-defs feDisplacementMap[in="lens"]');
  const base = lensScales(cfg);
  const t0 = performance.now();
  const speed = 0.00022 * cfg.motion; // рад/мс — очень медленно
  const tick = () => {
    if (document.hidden) return;
    const t = (performance.now() - t0) * speed;
    const k = Math.sin(t) * 0.5 + Math.sin(t * 1.7 + 1.3) * 0.5;
    turb.setAttribute('baseFrequency', `${(0.011 + 0.0022 * k).toFixed(5)} ${(0.017 - 0.0028 * k).toFixed(5)}`);
    if (disp) disp.setAttribute('scale', String(Math.round(base.ripple * (1 + 0.35 * k))));
  };
  tick();
  state.rippleTimer = window.setInterval(tick, 140);
}

// ─── Защита от просадки FPS ──────────────────────────────────────────────────────

/** Среднее время кадра за окно; окно ~2 с. Ниже 30 fps три окна подряд (6 с) → шаг вниз. */
export const PERF_FPS_MIN = 30;
const PERF_WINDOWS = 3;
let badWindows = 0;

function startPerfGuard(cfg: LiquidGlassConfig, q: ResolvedQuality): void {
  if (state.perfTimer != null) { cancelAnimationFrame(state.perfTimer); state.perfTimer = null; }
  badWindows = 0;
  if (!cfg.enabled || q === 'low') return;
  let frames = 0;
  let last = performance.now();
  const loop = (now: number) => {
    frames++;
    if (now - last >= 2000) {
      const fps = frames * 1000 / (now - last);
      frames = 0; last = now;
      if (fps < PERF_FPS_MIN && !document.hidden) badWindows++; else badWindows = 0;
      if (badWindows >= PERF_WINDOWS) {
        badWindows = 0;
        const idx = order.indexOf(state.quality || q);
        const next = order[Math.max(0, idx - 1)];
        qualityCap = next;
        if (state.quality !== next && state.cfg) {
          state.quality = next;
          applyLiquidGlass({ cfg: state.cfg, theme: state.theme });
          state.onDowngrade?.(next);
          return;
        }
      }
    }
    state.perfTimer = requestAnimationFrame(loop);
  };
  state.perfTimer = requestAnimationFrame(loop);
}

/** Слушатель автопонижения (админка показывает подсказку) */
export function onQualityDowngrade(cb: ((q: ResolvedQuality) => void) | null): void {
  state.onDowngrade = cb;
}
