// ─── «Жидкое стекло» — CSS-переменные и глобальная таблица стилей ──────────────
// Класс .lg превращает элемент в стеклянную поверхность. Слои (см. рис.):
//
//   ┌──────────────────────────────┐  ▲
//   │ ::after  — плывущий блик     │  │ над содержимым (pointer-events: none)
//   ├──────────────────────────────┤
//   │ содержимое элемента          │
//   ├──────────────────────────────┤
//   │ ::before — зерно + блик за   │  │ под содержимым (z-index: -1)
//   │   пальцем + подложка +       │  │
//   │   backdrop-filter (линза,    │  │
//   │   размытие, насыщенность)    │  │
//   └──────────────────────────────┘  ▼
//
// Инлайн-стили React (background: var(--card-bg)) перекрываются классом через
// !important — поэтому карточки не нужно переписывать, достаточно className="lg".
import {
  GLASS_DEFAULTS, glassTint, glassBorderColor, parseColor, luminance, rgba,
  type LiquidGlassConfig, type GlassThemeContext, type GlassQuality,
} from './config';

export type ResolvedQuality = Exclude<GlassQuality, 'auto'>;

/** Что реально показывает этот элемент: линза (SVG-фильтр) или только размытие */
export function glassFeatures(c: LiquidGlassConfig, q: ResolvedQuality): { backdrop: boolean; lens: boolean } {
  const backdrop = q !== 'low';
  const lens = q === 'high' && (c.refraction > 0.01 || c.ripple > 0.01);
  return { backdrop, lens };
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** CSS-переменные стекла — вешаются на корень клиента (или на отдельный элемент) */
export function glassVars(c: LiquidGlassConfig, theme: GlassThemeContext, q: ResolvedQuality, filterId = 'lg-refract'): Record<string, string> {
  const f = glassFeatures(c, q);
  const tint = glassTint(c, theme);
  // На лёгком качестве размытия нет — подложка плотнее, чтобы текст читался
  const a = f.backdrop ? tint.a : Math.min(0.88, tint.a + 0.38);
  const text = parseColor(theme.textColor || '');
  const dark = text ? luminance(text) > 0.5 : true;
  const h = c.highlight;
  const s = c.shadow;
  const edge = c.edge;

  const blurPx = f.backdrop ? c.blur : 0;
  const cssFilter = `blur(${r2(blurPx)}px) saturate(${r2(c.saturation)}%) brightness(${r2(c.brightness)}%)`;
  const lensFilter = f.lens ? `url(#${filterId}) ${cssFilter}` : cssFilter;

  // Свет сверху: яркая волосина сверху, тусклая снизу, мягкое внутреннее свечение у кромки
  const white = (alpha: number) => `rgba(255,255,255,${r2(alpha)})`;
  const black = (alpha: number) => `rgba(0,0,0,${r2(alpha)})`;
  const rim = dark ? [
    `inset 0 1px 0 ${white(0.18 + 0.5 * h)}`,
    `inset 0 -1px 0 ${white(0.05 + 0.1 * h)}`,
    `inset 1px 0 0 ${white(0.04 + 0.1 * h)}`,
    `inset -1px 0 0 ${white(0.04 + 0.1 * h)}`,
    `inset 0 ${edge}px ${r2(edge * 1.6)}px ${-edge}px ${white(0.10 + 0.22 * h)}`,
    `inset 0 ${-edge}px ${r2(edge * 1.2)}px ${-edge}px ${black(0.22 - 0.1 * h)}`,
    `0 1px 1px ${black(0.10 * s + 0.03)}`,
    `0 ${r2(6 + 14 * s)}px ${r2(18 + 22 * s)}px ${black(0.10 + 0.26 * s)}`,
  ] : [
    `inset 0 1px 0 ${white(0.55 + 0.35 * h)}`,
    `inset 0 -1px 0 ${white(0.15 + 0.25 * h)}`,
    `inset 1px 0 0 ${white(0.2 + 0.3 * h)}`,
    `inset -1px 0 0 ${white(0.2 + 0.3 * h)}`,
    `inset 0 ${edge}px ${r2(edge * 1.6)}px ${-edge}px ${white(0.25 + 0.3 * h)}`,
    `inset 0 ${-edge}px ${r2(edge * 1.2)}px ${-edge}px rgba(90,110,150,${r2(0.10 - 0.04 * h)})`,
    `0 1px 1px rgba(23,35,58,${r2(0.06 + 0.06 * s)})`,
    `0 ${r2(6 + 14 * s)}px ${r2(18 + 22 * s)}px rgba(23,35,58,${r2(0.06 + 0.14 * s)})`,
  ];

  const dur = c.motion > 0.01 ? r2(16 / c.motion) : 0;

  return {
    '--lg-on': c.enabled ? '1' : '0',
    '--lg-tint': rgba(tint.r, tint.g, tint.b, a),
    // лёгкий цветной отсвет акцента снизу — стекло «подсвечено» темой
    '--lg-ambient': theme.accent && dark ? withAlpha(theme.accent, 0.06) : 'rgba(255,255,255,0)',
    '--lg-border': glassBorderColor(c, theme),
    '--lg-backdrop': f.backdrop ? lensFilter : 'none',
    '--lg-backdrop-css': f.backdrop ? cssFilter : 'none',
    '--lg-rim': rim.join(', '),
    '--lg-sheen-a': String(r2(0.10 + 0.26 * c.sheen)),
    '--lg-sheen-soft-a': String(r2(0.03 + 0.10 * c.sheen)),
    '--lg-grain-a': String(r2(c.grain * 0.22)),
    '--lg-glare-a': '0',
    '--lg-glare-max': String(r2(0.10 + 0.30 * c.sheen)),
    '--lg-dur': `${dur}s`,
    '--lg-breathe-dur': `${dur ? r2(dur * 2.3) : 0}s`,
    '--lg-dark': dark ? '1' : '0',
    '--lg-refraction': String(c.refraction),
    '--lg-ripple': String(c.ripple),
    '--lg-chromatic': String(c.chromatic),
    '--lg-quality': q,
    '--lg-motion': String(c.motion),
  };
}

function withAlpha(color: string, alpha: number): string {
  const p = parseColor(color);
  if (!p) return 'rgba(255,255,255,0)';
  return rgba(p.r, p.g, p.b, alpha);
}

/** SVG-шум для зерна — маленькая плитка, тайлится браузером */
export const GLASS_GRAIN_DATA_URI =
  "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 0.55 0'/></filter><rect width='100%25' height='100%25' filter='url(%23n)'/></svg>\")";

/**
 * Глобальная таблица стилей. Правила стекла действуют только при [data-lg="on"],
 * поэтому выключение — один атрибут на <html>, без перерисовки элементов.
 */
export const LIQUID_GLASS_CSS = `
@property --lg-glare-a { syntax: '<number>'; inherits: false; initial-value: 0; }

[data-lg="on"] .lg {
  position: relative;
  isolation: isolate;
  background: transparent !important;
  border-color: var(--lg-border, rgba(255,255,255,0.22)) !important;
  -webkit-tap-highlight-color: transparent;
}
/* Подложка: backdrop-filter (линза + размытие + насыщенность), зерно, блик за пальцем.
   inset-кромка и тень — здесь же, чтобы не трогать инлайн-box-shadow элемента (фокусные рамки). */
[data-lg="on"] .lg::before {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  z-index: -1;
  pointer-events: none;
  box-shadow: var(--lg-rim);
  background:
    radial-gradient(150px circle at var(--lg-mx, 50%) var(--lg-my, -40%),
      rgba(255,255,255,var(--lg-glare-a)), rgba(255,255,255,0) 60%),
    linear-gradient(180deg, rgba(255,255,255,0) 55%, var(--lg-ambient) 100%),
    var(--lg-grain, none),
    linear-gradient(160deg, rgba(255,255,255,0.07), rgba(255,255,255,0) 45%, rgba(0,0,0,0.06)),
    var(--lg-tint, rgba(20,24,40,0.35));
  background-size: 100% 100%, 100% 100%, 160px 160px, 100% 100%, 100% 100%;
  -webkit-backdrop-filter: var(--lg-backdrop-css, blur(12px));
  backdrop-filter: var(--lg-backdrop, blur(12px));
  transition: --lg-glare-a 420ms ease-out;
}
/* Плывущий зеркальный блик — над содержимым, но не мешает читать (низкая непрозрачность) */
[data-lg="on"] .lg::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  z-index: 1;
  pointer-events: none;
  background:
    linear-gradient(112deg,
      rgba(255,255,255,0) 32%,
      rgba(255,255,255,var(--lg-sheen-soft-a)) 44%,
      rgba(255,255,255,var(--lg-sheen-a)) 50%,
      rgba(255,255,255,var(--lg-sheen-soft-a)) 56%,
      rgba(255,255,255,0) 68%);
  background-size: 260% 260%;
  background-position: 0% 50%;
  animation: lg-sheen var(--lg-dur, 16s) ease-in-out infinite,
             lg-breathe var(--lg-breathe-dur, 36s) ease-in-out infinite;
}
/* Мягкий вариант — без линзы (только размытие): для мелких и часто повторяющихся элементов,
   чтобы десятки SVG-фильтров не грузили процессор на ТВ */
[data-lg="on"] .lg--soft::before {
  -webkit-backdrop-filter: var(--lg-backdrop-css, blur(12px));
  backdrop-filter: var(--lg-backdrop-css, blur(12px));
}
/* Тихий вариант — для мелочей (чипы, тосты, кнопки): вдвое слабее блик */
[data-lg="on"] .lg--quiet::after { opacity: 0.45; }
/* Без блика совсем (например, шахматные часы, где движение отвлекает) */
[data-lg="on"] .lg--still::after { animation: none; opacity: 0.5; }

@keyframes lg-sheen {
  0%   { background-position: 0% 50%; }
  50%  { background-position: 100% 50%; }
  100% { background-position: 0% 50%; }
}
@keyframes lg-breathe {
  0%, 100% { opacity: 0.55; }
  50%      { opacity: 1; }
}
/* Разные элементы «живут» не синхронно — блик не выглядит механическим */
[data-lg="on"] .lg:nth-child(3n+1)::after { animation-delay: -4.2s, -1.1s; }
[data-lg="on"] .lg:nth-child(3n+2)::after { animation-delay: -9.7s, -5.3s; }
[data-lg="on"] .lg:nth-child(3n)::after   { animation-delay: -13.5s, -8.9s; }
[data-lg="on"] .lg:nth-child(4n+3)::after { animation-duration: calc(var(--lg-dur, 16s) * 1.23), var(--lg-breathe-dur, 36s); }

@media (prefers-reduced-motion: reduce) {
  [data-lg="on"] .lg::after { animation: none; opacity: 0.7; }
}
`.trim();

/** Данные фильтра для runtime: масштабы в пикселях (зависят от конфига) */
export function lensScales(c: LiquidGlassConfig): { edge: number; ripple: number; chromatic: number } {
  return {
    edge: Math.round(c.refraction * 64),
    ripple: Math.round(c.ripple * 14),
    chromatic: Math.min(0.6, c.chromatic * 0.5),
  };
}

/** Сериализация для data-атрибута/localStorage */
export function glassToJSON(c: LiquidGlassConfig): string {
  return JSON.stringify({ ...c });
}

export const GLASS_CSS_VARS_DEFAULTS = glassVars(GLASS_DEFAULTS, {}, 'medium');
