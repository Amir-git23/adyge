// ─── Движок тем ТВ-экрана «Адыгэ» ────────────────────────────────────────────
// Темы бывают глобальные и отдельные для конкретной игры (appliesTo).
// В режиме «авто» ТВ берёт тему именно этой игры, если она есть.
// Выбор сохраняется в localStorage этого ТВ.

export interface ThemeFx {
  /** силуэт гор на заднем плане (статичный) */
  mountains: boolean;
  /** фоновые частицы: neon — светящиеся точки, snow — снег, embers — искры костра,
   *  fireflies — светлячки, stars — звёзды, petals — лепестки; false — выключены */
  particles?: 'neon' | 'snow' | 'embers' | 'fireflies' | 'stars' | 'petals' | false;
  /** мягкая пульсация виньетки по краям экрана */
  vignettePulse?: boolean;
  /** жидкое стекло панелей: перекрывает общий профиль с сервера (settings/appearance, профиль tv) */
  glass?: Record<string, unknown>;
}

export interface TvTheme {
  id: string;
  name: string;
  description: string;
  appliesTo: 'global' | string; // 'mountain_aul' и т.д.
  vars: {
    bg: string;
    bgAccent: string;      // вторая точка radial-градиента фона
    accent: string;
    gradient: string;
    textColor: string;
    textDim: string;
    cardBg: string;
    cardBorder: string;
    cardGlow: string;
    radius: number;
  };
  fx: ThemeFx;
}

export const TV_THEMES: TvTheme[] = [
  {
    id: 'nightfire',
    name: 'Ночь у костра',
    description: 'Глубокая ночь, угольки костра, силуэт хребта',
    appliesTo: 'mountain_aul',
    vars: {
      bg: '#0a0812', bgAccent: '#2a1206',
      accent: '#f59e0b', gradient: '#a855f7',
      // textDim: 0.72 — второстепенный текст остаётся читаемым с дивана (контраст ≥ 4.5:1)
      textColor: '#f5f0e6', textDim: 'rgba(245,240,230,0.72)',
      cardBg: 'rgba(26,20,38,0.86)', cardBorder: 'rgba(245,158,11,0.28)',
      cardGlow: 'rgba(245,158,11,0.06)', radius: 20,
    },
    fx: { mountains: true },
  },
  {
    id: 'aul_morning',
    name: 'Утро в ауле',
    description: 'Рассвет над горами, туман в ущельях',
    appliesTo: 'mountain_aul',
    vars: {
      bg: '#101a2e', bgAccent: '#3a2a1a',
      accent: '#fbbf24', gradient: '#38bdf8',
      textColor: '#f0f6ff', textDim: 'rgba(240,246,255,0.72)',
      cardBg: 'rgba(16,26,46,0.86)', cardBorder: 'rgba(56,189,248,0.26)',
      cardGlow: 'rgba(56,189,248,0.05)', radius: 20,
    },
    fx: { mountains: true },
  },
  {
    id: 'aul_winter',
    name: 'Горы зимой',
    description: 'Снежные вершины, звёздное небо',
    appliesTo: 'mountain_aul',
    vars: {
      bg: '#0b1220', bgAccent: '#1e3a5f',
      accent: '#7dd3fc', gradient: '#c4b5fd',
      textColor: '#eaf4ff', textDim: 'rgba(234,244,255,0.72)',
      cardBg: 'rgba(15,26,48,0.88)', cardBorder: 'rgba(125,211,252,0.26)',
      cardGlow: 'rgba(125,211,252,0.05)', radius: 20,
    },
    fx: { mountains: true },
  },
  {
    id: 'klassic',
    name: 'Классика Адыгэ',
    description: 'Фирменный тёмно-синий с бирюзой',
    appliesTo: 'global',
    vars: {
      bg: '#070912', bgAccent: '#101426',
      accent: '#22d3ee', gradient: '#8b5cf6',
      textColor: '#e8ecf5', textDim: 'rgba(232,236,245,0.72)',
      cardBg: 'rgba(13,17,36,0.9)', cardBorder: 'rgba(34,211,238,0.26)',
      cardGlow: 'rgba(34,211,238,0.05)', radius: 20,
    },
    fx: { mountains: false },
  },
  {
    id: 'neon',
    name: 'Неон',
    description: 'Игровое шоу: неоновая сетка и розовый неон',
    appliesTo: 'global',
    vars: {
      bg: '#050510', bgAccent: '#1a0033',
      accent: '#f472d0', gradient: '#22d3ee',
      textColor: '#eafaff', textDim: 'rgba(234,250,255,0.72)',
      cardBg: 'rgba(10,5,30,0.9)', cardBorder: 'rgba(244,114,208,0.3)',
      cardGlow: 'rgba(244,114,208,0.05)', radius: 20,
    },
    fx: { mountains: false },
  },
  {
    id: 'gold',
    name: 'Золотой зал',
    description: 'Премиум: золото на чёрном, для финалов и турниров',
    appliesTo: 'global',
    vars: {
      bg: '#0c0a06', bgAccent: '#2c1e08',
      accent: '#fbbf24', gradient: '#f97316',
      textColor: '#fff7e0', textDim: 'rgba(255,247,224,0.72)',
      cardBg: 'rgba(24,18,8,0.92)', cardBorder: 'rgba(251,191,36,0.3)',
      cardGlow: 'rgba(251,191,36,0.05)', radius: 20,
    },
    fx: { mountains: false },
  },
  {
    id: 'forest',
    name: 'Лесная чаща',
    description: 'Изумрудные тона и светлячки',
    appliesTo: 'global',
    vars: {
      bg: '#071409', bgAccent: '#0e2a12',
      accent: '#4ade80', gradient: '#a3e635',
      textColor: '#ecfdf3', textDim: 'rgba(236,253,243,0.72)',
      cardBg: 'rgba(10,26,14,0.9)', cardBorder: 'rgba(74,222,128,0.26)',
      cardGlow: 'rgba(74,222,128,0.05)', radius: 20,
    },
    fx: { mountains: true },
  },
];

const LS_KEY = 'adyge_tv_theme';

/** Режим выбора темы: 'auto' — по игре, или id конкретной темы */
export function getSavedThemeChoice(): string {
  try { return localStorage.getItem(LS_KEY) || 'auto'; } catch { return 'auto'; }
}

export function saveThemeChoice(id: string): void {
  try { localStorage.setItem(LS_KEY, id); } catch {}
}

/** Вернуть тему с учётом выбора и текущей игры */
export function resolveTheme(gameModuleId: string | null | undefined): TvTheme {
  const choice = getSavedThemeChoice();
  if (choice !== 'auto') {
    const t = TV_THEMES.find(t => t.id === choice);
    if (t) return t;
  }
  if (gameModuleId) {
    const gameTheme = TV_THEMES.find(t => t.appliesTo === gameModuleId);
    if (gameTheme) return gameTheme;
  }
  return TV_THEMES.find(t => t.id === 'klassic')!;
}

/** CSS-переменные темы — навешиваются на корневой div.
 *  Радиус карточек единый (20px) для всех тем; --tv-glow используется только
 *  как едва заметная тень, не как светящаяся обводка. */
export function themeToStyle(t: TvTheme): Record<string, string> {
  return {
    '--tv-bg': t.vars.bg,
    '--tv-bg-accent': t.vars.bgAccent,
    '--tv-accent': t.vars.accent,
    '--tv-gradient': t.vars.gradient,
    '--tv-text': t.vars.textColor,
    '--tv-text-dim': t.vars.textDim,
    '--tv-card': t.vars.cardBg,
    '--tv-border': t.vars.cardBorder,
    '--tv-glow': t.vars.cardGlow,
    '--tv-radius': '20px',
  };
}

/** Звания по рейтингу (Elo, старт 1000) */
// Звания: иконки — ключи SVG из icons.tsx (кавказская тематика)
export const RANKS: Array<{ min: number; name: string; color: string; icon: string }> = [
  { min: 1500, name: 'Легенда гор', color: '#f0abfc', icon: 'eagle' },
  { min: 1400, name: 'Пщы', color: '#fbbf24', icon: 'crown' },
  { min: 1300, name: 'Бек', color: '#f97316', icon: 'saber' },
  { min: 1200, name: 'Горец', color: '#22d3ee', icon: 'mountain' },
  { min: 1100, name: 'Всадник', color: '#4ade80', icon: 'horse' },
  { min: 1000, name: 'Джигит', color: '#a3e635', icon: 'dagger' },
  { min: 0, name: 'Новичок', color: '#94a3b8', icon: 'path' },
];

export function rankOf(rating: number | null | undefined) {
  const r = typeof rating === 'number' ? rating : 1000;
  return RANKS.find(rank => r >= rank.min) || RANKS[RANKS.length - 1];
}
