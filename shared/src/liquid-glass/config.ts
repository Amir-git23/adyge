// ─── «Жидкое стекло» (Liquid Glass) — конфигурация ──────────────────────────────
// Общий модуль для всех клиентов (телефон, ТВ, админка). Чистый TypeScript без DOM:
// типы, пресеты, диапазоны и безопасный разбор сохранённого JSON.
//
// Реалистичность складывается из слоёв (см. css.ts и runtime.ts):
//   1. размытие + насыщенность фона за стеклом («вибрация» цвета);
//   2. преломление у кромки — SVG feDisplacementMap с линзой по краям и
//      хроматической аберрацией (радужная кайма);
//   3. медленная жидкая рябь (feTurbulence) — стекло «дышит»;
//   4. светлая кромка сверху, тёмная снизу, мягкая тень — толщина материала;
//   5. движущийся зеркальный блик + блик, следующий за пальцем или курсором;
//   6. тонкое зерно, чтобы не было «пластиковых» полос.

export type GlassQuality = 'auto' | 'low' | 'medium' | 'high';

export type GlassPresetId = 'default' | 'crystal' | 'frosted' | 'tinted' | 'smoky' | 'custom';

export interface LiquidGlassConfig {
  /** стекло включено; false — обычные непрозрачные поверхности темы */
  enabled: boolean;
  /** пресет-отправная точка; 'custom' — значения ниже используются как есть */
  preset: GlassPresetId;
  /** плотность подложки: 0 — почти невидима, 1 — непрозрачная */
  opacity: number;
  /** размытие фона за стеклом, px */
  blur: number;
  /** насыщенность фона за стеклом, % (100 — без изменения) */
  saturation: number;
  /** яркость фона за стеклом, % */
  brightness: number;
  /** подложка: 'auto' — цвет карточки темы, иначе любой CSS-цвет */
  tint: string;
  /** преломление у кромки (линза), 0..1 */
  refraction: number;
  /** жидкая рябь — амплитуда медленной волны, 0..1 */
  ripple: number;
  /** хроматическая аберрация на кромке, 0..1 */
  chromatic: number;
  /** яркость светлой кромки (свет сверху), 0..1 */
  highlight: number;
  /** движущийся зеркальный блик, 0..1 */
  sheen: number;
  /** зерно на поверхности, 0..1 */
  grain: number;
  /** мягкая тень под стеклом, 0..1 */
  shadow: number;
  /** ширина кромки, px */
  edge: number;
  /** «жизнь»: 0 — статично, 1 — спокойно, 2 — заметно */
  motion: number;
  /** блик следует за пальцем или курсором */
  reactive: boolean;
  /** качество: auto — по устройству (телефон medium, ноутбук high) */
  quality: GlassQuality;
}

/** Диапазоны и подписи — одни для слайдеров админки, телефона и проверки на сервере */
export const GLASS_RANGES: Record<keyof LiquidGlassConfig, { min: number; max: number; step: number; label: string; hint: string }> = {
  enabled: { min: 0, max: 1, step: 1, label: 'Стекло', hint: 'Включить жидкое стекло для поверхностей' },
  preset: { min: 0, max: 0, step: 0, label: 'Пресет', hint: 'Отправная точка настройки' },
  opacity: { min: 0.05, max: 0.95, step: 0.01, label: 'Плотность', hint: 'Насколько плотная подложка. Меньше — прозрачнее, но текст читается хуже' },
  blur: { min: 0, max: 40, step: 1, label: 'Размытие', hint: 'Размытие фона за стеклом в пикселях' },
  saturation: { min: 100, max: 220, step: 1, label: 'Насыщенность', hint: 'Цвета за стеклом становятся сочнее' },
  brightness: { min: 90, max: 120, step: 1, label: 'Яркость фона', hint: 'Осветление того, что видно сквозь стекло' },
  tint: { min: 0, max: 0, step: 0, label: 'Оттенок', hint: 'auto — цвет карточки темы' },
  refraction: { min: 0, max: 1, step: 0.01, label: 'Преломление', hint: 'Линза у кромки: фон изгибается, как в толстом стекле' },
  ripple: { min: 0, max: 1, step: 0.01, label: 'Рябь', hint: 'Медленная жидкая волна — стекло живое' },
  chromatic: { min: 0, max: 1, step: 0.01, label: 'Радужная кромка', hint: 'Хроматическая аберрация на краях' },
  highlight: { min: 0, max: 1, step: 0.01, label: 'Блик кромки', hint: 'Светлая полоска сверху — свет как будто падает сверху' },
  sheen: { min: 0, max: 1, step: 0.01, label: 'Зеркальный блик', hint: 'Плывущий по стеклу отблеск' },
  grain: { min: 0, max: 1, step: 0.01, label: 'Зерно', hint: 'Тонкий шум поверхности' },
  shadow: { min: 0, max: 1, step: 0.01, label: 'Тень', hint: 'Мягкая тень под стеклом' },
  edge: { min: 1, max: 14, step: 1, label: 'Кромка', hint: 'Ширина преломляющей кромки в пикселях' },
  motion: { min: 0, max: 2, step: 0.05, label: 'Жизнь', hint: 'Скорость движения блика и ряби. 0 — статично' },
  reactive: { min: 0, max: 1, step: 1, label: 'Отклик на касание', hint: 'Блик следует за пальцем или курсором' },
  quality: { min: 0, max: 0, step: 0, label: 'Качество', hint: 'auto — по устройству' },
};

export type PartialGlass = Partial<Record<keyof LiquidGlassConfig, unknown>>;

/** Спокойное «живое» стекло — баланс реализма и читаемости */
export const GLASS_DEFAULTS: LiquidGlassConfig = {
  enabled: true,
  preset: 'default',
  opacity: 0.32,
  blur: 16,
  saturation: 170,
  brightness: 104,
  tint: 'auto',
  refraction: 0.45,
  ripple: 0.25,
  chromatic: 0.3,
  highlight: 0.6,
  sheen: 0.5,
  grain: 0.12,
  shadow: 0.5,
  edge: 5,
  motion: 1,
  reactive: true,
  quality: 'auto',
};

/** Визуальные параметры по умолчанию — пресет «Живое стекло» возвращает их, не трогая включение и качество */
const GLASS_VISUAL_DEFAULTS: Partial<LiquidGlassConfig> = {
  opacity: GLASS_DEFAULTS.opacity, blur: GLASS_DEFAULTS.blur, saturation: GLASS_DEFAULTS.saturation, brightness: GLASS_DEFAULTS.brightness,
  tint: GLASS_DEFAULTS.tint, refraction: GLASS_DEFAULTS.refraction, ripple: GLASS_DEFAULTS.ripple, chromatic: GLASS_DEFAULTS.chromatic,
  highlight: GLASS_DEFAULTS.highlight, sheen: GLASS_DEFAULTS.sheen, grain: GLASS_DEFAULTS.grain, shadow: GLASS_DEFAULTS.shadow,
  edge: GLASS_DEFAULTS.edge, motion: GLASS_DEFAULTS.motion,
};

export const GLASS_PRESETS: Array<{ id: GlassPresetId; name: string; description: string; patch: Partial<LiquidGlassConfig> }> = [
  { id: 'default', name: 'Живое стекло', description: 'Спокойный баланс: преломление, рябь и плывущий блик', patch: GLASS_VISUAL_DEFAULTS },
  { id: 'crystal', name: 'Хрусталь', description: 'Почти прозрачное, сильная линза и сочные цвета', patch: { opacity: 0.16, blur: 8, saturation: 185, refraction: 0.75, ripple: 0.15, chromatic: 0.45, highlight: 0.72, sheen: 0.65, grain: 0.05, edge: 7 } },
  { id: 'frosted', name: 'Морозное', description: 'Плотная матовая поверхность, без линзы', patch: { opacity: 0.52, blur: 26, saturation: 150, refraction: 0.1, ripple: 0.05, chromatic: 0, highlight: 0.5, sheen: 0.28, grain: 0.24, edge: 3 } },
  { id: 'tinted', name: 'Цветное', description: 'Плотная подложка цвета темы, сочное преломление', patch: { opacity: 0.58, blur: 12, saturation: 195, refraction: 0.35, ripple: 0.2, chromatic: 0.4, highlight: 0.55, sheen: 0.42, grain: 0.1, edge: 5 } },
  { id: 'smoky', name: 'Дымчатое', description: 'Тёмное стекло для ярких фонов', patch: { opacity: 0.55, blur: 18, saturation: 130, brightness: 96, refraction: 0.3, ripple: 0.3, chromatic: 0.2, highlight: 0.42, sheen: 0.35, grain: 0.16, edge: 4 } },
  { id: 'custom', name: 'Своё', description: 'Значения ниже используются как есть', patch: {} },
];

export const GLASS_QUALITIES: Array<{ id: GlassQuality; name: string; description: string }> = [
  { id: 'auto', name: 'Авто', description: 'Телефон — среднее, ноутбук — высокое; при низком FPS снижается само' },
  { id: 'high', name: 'Высокое', description: 'Линза у кромки, радужная кромка, рябь. Только Chromium (Chrome, Edge)' },
  { id: 'medium', name: 'Среднее', description: 'Размытие и насыщенность без SVG-фильтра. Все браузеры' },
  { id: 'low', name: 'Лёгкое', description: 'Только подложка, кромка и блик — для слабых телефонов' },
];

const num = (v: unknown, fallback: number, min: number, max: number): number => {
  const n = typeof v === 'string' ? parseFloat(v) : typeof v === 'number' ? v : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
};
const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);
const str = (v: unknown, fallback: string): string => (typeof v === 'string' ? v : fallback);

export function clampGlass(c: LiquidGlassConfig): LiquidGlassConfig {
  const r = GLASS_RANGES;
  return {
    ...c,
    opacity: num(c.opacity, GLASS_DEFAULTS.opacity, r.opacity.min, r.opacity.max),
    blur: num(c.blur, GLASS_DEFAULTS.blur, r.blur.min, r.blur.max),
    saturation: num(c.saturation, GLASS_DEFAULTS.saturation, r.saturation.min, r.saturation.max),
    brightness: num(c.brightness, GLASS_DEFAULTS.brightness, r.brightness.min, r.brightness.max),
    refraction: num(c.refraction, GLASS_DEFAULTS.refraction, r.refraction.min, r.refraction.max),
    ripple: num(c.ripple, GLASS_DEFAULTS.ripple, r.ripple.min, r.ripple.max),
    chromatic: num(c.chromatic, GLASS_DEFAULTS.chromatic, r.chromatic.min, r.chromatic.max),
    highlight: num(c.highlight, GLASS_DEFAULTS.highlight, r.highlight.min, r.highlight.max),
    sheen: num(c.sheen, GLASS_DEFAULTS.sheen, r.sheen.min, r.sheen.max),
    grain: num(c.grain, GLASS_DEFAULTS.grain, r.grain.min, r.grain.max),
    shadow: num(c.shadow, GLASS_DEFAULTS.shadow, r.shadow.min, r.shadow.max),
    edge: num(c.edge, GLASS_DEFAULTS.edge, r.edge.min, r.edge.max),
    motion: num(c.motion, GLASS_DEFAULTS.motion, r.motion.min, r.motion.max),
  };
}

/** Применить пресет к конфигу (значения пресета перекрывают текущие, кроме служебных полей) */
export function applyGlassPreset(c: LiquidGlassConfig, id: GlassPresetId): LiquidGlassConfig {
  const p = GLASS_PRESETS.find(x => x.id === id) || GLASS_PRESETS[0];
  return { ...c, ...p.patch, preset: id };
}

/**
 * Безопасно прочитать конфиг из любого JSON (предмет темы, настройка сервера, localStorage):
 * неизвестные и ошибочные поля игнорируются, числа ограничиваются диапазонами.
 * `preset` в данных применяется поверх значений по умолчанию, затем — явные поля.
 */
export function resolveGlass(input: unknown, base: LiquidGlassConfig = GLASS_DEFAULTS): LiquidGlassConfig {
  const src = (input && typeof input === 'object' ? input : {}) as PartialGlass;
  let out: LiquidGlassConfig = { ...base };
  const presetId = str(src.preset, '') as GlassPresetId;
  if (presetId && GLASS_PRESETS.some(p => p.id === presetId)) out = applyGlassPreset(out, presetId);
  out = {
    ...out,
    enabled: bool(src.enabled, out.enabled),
    preset: presetId && GLASS_PRESETS.some(p => p.id === presetId) ? presetId : out.preset,
    opacity: num(src.opacity, out.opacity, 0, 1),
    blur: num(src.blur, out.blur, 0, 200),
    saturation: num(src.saturation, out.saturation, 0, 400),
    brightness: num(src.brightness, out.brightness, 0, 400),
    tint: str(src.tint, out.tint),
    refraction: num(src.refraction, out.refraction, 0, 1),
    ripple: num(src.ripple, out.ripple, 0, 1),
    chromatic: num(src.chromatic, out.chromatic, 0, 1),
    highlight: num(src.highlight, out.highlight, 0, 1),
    sheen: num(src.sheen, out.sheen, 0, 1),
    grain: num(src.grain, out.grain, 0, 1),
    shadow: num(src.shadow, out.shadow, 0, 1),
    edge: num(src.edge, out.edge, 0, 40),
    motion: num(src.motion, out.motion, 0, 3),
    reactive: bool(src.reactive, out.reactive),
    quality: (['auto', 'low', 'medium', 'high'] as GlassQuality[]).includes(src.quality as GlassQuality) ? (src.quality as GlassQuality) : out.quality,
  };
  return clampGlass(out);
}

/** Только настраиваемые поля — для сохранения (без мусора) */
export function serializeGlass(c: LiquidGlassConfig): LiquidGlassConfig {
  return clampGlass({ ...c });
}

/** Сравнение двух конфигов (для memo в React) */
export function glassEquals(a: LiquidGlassConfig | null | undefined, b: LiquidGlassConfig | null | undefined): boolean {
  if (!a || !b) return a === b;
  return (Object.keys(GLASS_RANGES) as Array<keyof LiquidGlassConfig>).every(k => a[k] === b[k]);
}

/** Это Chromium (Chrome, Edge, WebView Android)? Только он умеет SVG-фильтр в backdrop-filter */
export function detectChromium(ua = '', brands?: Array<{ brand?: string }>): boolean {
  if (Array.isArray(brands) && brands.length) {
    return brands.some(b => /Chromium|Chrome|Microsoft Edge/i.test(b.brand || ''));
  }
  return /Chrome|Chromium|Edg\//i.test(ua) && !/Firefox|iPhone|iPad|iPod/i.test(ua);
}

/** Телефон (или планшет) по описанию устройства — для выбора качества «auto» */
export function detectMobile(maxTouchPoints = 0, ua = '', screenWidth = 0): boolean {
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return true;
  return maxTouchPoints > 1 && screenWidth > 0 && screenWidth < 1100;
}

/** Качество «auto» по устройству: телефон — medium, ноутбук — high */
export function resolveQuality(q: GlassQuality, device: { chromium: boolean; mobile: boolean }): Exclude<GlassQuality, 'auto'> {
  if (q === 'auto') return device.chromium && !device.mobile ? 'high' : 'medium';
  return q;
}

// ─── Разбор цветов для подложки «auto» ───────────────────────────────────────────

export interface Rgba { r: number; g: number; b: number; a: number }

/** hex (#rgb, #rrggbb, #rrggbbaa), rgb(), rgba() → компоненты; иначе null */
export function parseColor(c: string): Rgba | null {
  const s = (c || '').trim();
  let m = s.match(/^#([0-9a-f]{3,4})$/i);
  if (m) {
    const h = m[1];
    const f = (i: number) => parseInt(h[i] + h[i], 16);
    return { r: f(0), g: f(1), b: f(2), a: h.length === 4 ? f(3) / 255 : 1 };
  }
  m = s.match(/^#([0-9a-f]{6})([0-9a-f]{2})?$/i);
  if (m) {
    const h = m[1];
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: m[2] ? parseInt(m[2], 16) / 255 : 1 };
  }
  m = s.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i);
  if (m) {
    return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : Math.min(1, Math.max(0, +m[4])) };
  }
  return null;
}

export function rgba(r: number, g: number, b: number, a: number): string {
  const f = (n: number) => Math.round(Math.min(255, Math.max(0, n)));
  return `rgba(${f(r)},${f(g)},${f(b)},${Math.round(a * 1000) / 1000})`;
}

/** Относительная яркость (WCAG) */
export function luminance(c: Rgba): number {
  const lin = (n: number) => { const v = n / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}

/** Тема даёт стеклу только подложку и понимание, тёмный ли фон */
export interface GlassThemeContext {
  /** цвет карточки темы — подложка, когда tint === 'auto' */
  cardBg?: string | null;
  /** цвет текста темы — по нему решаем, тёмная тема или светлая */
  textColor?: string | null;
  /** акцент темы — для лёгкого цветного отсвета подложки */
  accent?: string | null;
}

/** Подложка стекла: 'auto' — цвет карточки темы с плотностью opacity; светлая тема — белое стекло */
export function glassTint(c: LiquidGlassConfig, t: GlassThemeContext = {}): Rgba {
  if (c.tint !== 'auto') {
    const p = parseColor(c.tint);
    if (p) return { ...p, a: p.a * c.opacity };
  }
  const card = parseColor(t.cardBg || '');
  const text = parseColor(t.textColor || '');
  const darkTheme = text ? luminance(text) > 0.5 : true;
  if (card) return { r: card.r, g: card.g, b: card.b, a: c.opacity * (darkTheme ? 1 : 0.8) };
  return darkTheme ? { r: 18, g: 23, b: 46, a: c.opacity } : { r: 255, g: 255, b: 255, a: c.opacity * 0.75 };
}

/** Цвет границы-«волоска» стекла: белая на тёмном, тёмная на светлом */
export function glassBorderColor(c: LiquidGlassConfig, t: GlassThemeContext = {}): string {
  const text = parseColor(t.textColor || '');
  const darkTheme = text ? luminance(text) > 0.5 : true;
  return darkTheme ? `rgba(255,255,255,${0.14 + 0.26 * c.highlight})` : `rgba(255,255,255,${0.55 + 0.3 * c.highlight})`;
}
