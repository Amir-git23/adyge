// Описания категорий предметов и схемы их полей.
// Единый источник для редактора (ItemEditor) и списка (ItemsTab): что каждая
// категория даёт игроку, какие поля у неё есть и значения по умолчанию.
// Ключи previewConfig — ровно те, что читает clients/play (ItemPreview, App.tsx buildTheme).

export type ItemCategory =
  | 'avatar' | 'title' | 'cosmetic_emote' | 'cosmetic_animation'
  | 'cosmetic_theme' | 'key' | 'other';

export interface CategoryMeta {
  id: ItemCategory;
  /** Название на плитке и в подписях */
  label: string;
  icon: string;
  /** Однострочное пояснение «что это даёт игроку» */
  gives: string;
  /** Слот, в который надевается предмет (null — не надевается: ключи и «другое») */
  slot: string | null;
  /** Краткий перечень того, что настраивается на шаге «Как выглядит» */
  tunes: string;
}

/** Порядок категорий — как на плитках шага 1 */
export const CATEGORIES: CategoryMeta[] = [
  {
    id: 'avatar', label: 'Аватар', icon: '🙂', slot: 'avatar',
    gives: 'Картинка или эмодзи рядом с именем — на ТВ, в профилях и списках',
    tunes: 'Эмодзи или своя картинка',
  },
  {
    id: 'title', label: 'Титул', icon: '🏷', slot: 'title',
    gives: 'Цветная надпись под именем игрока — на телевизоре и в профиле',
    tunes: 'Текст, цвет, свечение',
  },
  {
    id: 'cosmetic_emote', label: 'Набор эмоций', icon: '😀', slot: 'emote_set',
    gives: 'До 8 реакций, которые игрок отправляет во время партии',
    tunes: 'Выбор до 8 эмодзи из сетки, свой эмодзи, порядок',
  },
  {
    id: 'cosmetic_animation', label: 'Анимация профиля', icon: '✨', slot: 'animation_set',
    gives: 'Анимация карточки игрока на телевизоре',
    tunes: 'Тип, длительность, цвет',
  },
  {
    id: 'cosmetic_theme', label: 'Тема телефона', icon: '🎨', slot: 'theme',
    gives: 'Оформление экрана телефона: цвета, фон, карточки, шрифт',
    tunes: 'Цвета, фон, радиус, привязка к игре',
  },
  {
    id: 'key', label: 'Ключ', icon: '🔑', slot: null,
    gives: 'Открывает кейс — привязка к кейсу делается в разделе «Кейсы»',
    tunes: 'Цвет ключа',
  },
  {
    id: 'other', label: 'Другое', icon: '📦', slot: null,
    gives: 'Нестандартный предмет: звук, бонус, будущие типы',
    tunes: 'Превью-эмодзи или картинка по желанию',
  },
];

/** Неизвестная серверу категория трактуется как «Другое» — так же, как в клиенте игрока */
export function categoryOf(id: unknown): ItemCategory {
  return CATEGORIES.find(c => c.id === id)?.id ?? 'other';
}

export function categoryMeta(id: unknown): CategoryMeta {
  return CATEGORIES.find(c => c.id === id) ?? CATEGORIES[CATEGORIES.length - 1];
}

/** Подпись слота надевания (совпадает с InventoryScreen слотами клиента игрока) */
export const SLOT_LABEL: Record<string, string> = {
  avatar: 'Аватар', title: 'Титул', emote_set: 'Эмоции', animation_set: 'Анимация', theme: 'Тема',
};
export function slotLabel(slot: string | null): string {
  if (!slot) return 'Не надевается';
  return SLOT_LABEL[slot] || (slot.startsWith('theme:') ? `Тема: ${slot.slice(6)}` : slot);
}

// ============ ЭМОДЗИ ============

/** Базовые реакции, бесплатные у всех (совпадает с DEFAULT_EMOTES в clients/play/src/App.tsx).
 *  Помечаем в сетке, чтобы не тратить на них слоты платного набора. */
export const FREE_EMOTES = ['😀', '😂', '😢', '🔥', '👍', '❤️', '😱', '👏'];

/** Популярные эмодзи для аватара — сетка «выбрать быстро» */
export const AVATAR_POPULAR = [
  '😎', '🤠', '😇', '🤖', '💀', '👻', '🧙', '🧟', '🦄', '👑', '🎩', '🦁',
  '🐺', '🦊', '🐻', '🐼', '🦅', '🦉', '🦈', '🐉', '🐸', '🌻', '🌟', '🔥',
];

/** Большая сетка для набора эмоций: [эмодзи, ключевые слова для поиска] */
export const EMOTE_GRID: Array<[string, string]> = [
  ['😀', 'улыбка smile радость'],
  ['😂', 'смех laugh весело'],
  ['🤣', 'ржач rofl'],
  ['😊', 'улыбка смущение blush'],
  ['😍', 'влюблён сердце глаза'],
  ['😘', 'поцелуй kiss'],
  ['😜', 'язык подмиг'],
  ['🤪', 'дурак crazy zany'],
  ['😎', 'крутой очки cool'],
  ['🥳', 'праздник день рождения party'],
  ['🤔', 'думает hmm'],
  ['🙄', 'закатил глаза eye roll'],
  ['😴', 'спит sleep'],
  ['🥱', 'скучно зевота'],
  ['😱', 'испуг шок'],
  ['😢', 'грусть плачет'],
  ['😭', 'рыдает loudly'],
  ['😡', 'злится angry'],
  ['🤬', 'ругается'],
  ['🤯', 'взрыв мозга'],
  ['🤢', 'тошнит sick'],
  ['🥶', 'замёрз cold'],
  ['🥵', 'жарко hot'],
  ['🤗', 'обнимает hug'],
  ['🤝', 'рукопожатие сделка'],
  ['👍', 'лайк нравится'],
  ['👎', 'дизлайк'],
  ['👏', 'аплодисменты молодец'],
  ['🙌', 'руки вверх ура'],
  ['🙏', 'спасибо молитва please'],
  ['💪', 'сила'],
  ['✌️', 'victory'],
  ['🤞', 'удача'],
  ['🤘', 'рок'],
  ['👀', 'глаза смотрю'],
  ['🙈', 'не вижу'],
  ['🙉', 'не слышу'],
  ['🙊', 'не говорю'],
  ['💯', 'сто'],
  ['🔥', 'огонь'],
  ['✨', 'блеск sparkle'],
  ['💥', 'бум взрыв'],
  ['❗', 'важно'],
  ['❓', 'вопрос'],
  ['💤', 'сон'],
  ['⭐', 'звезда'],
  ['🌈', 'радуга'],
  ['⚡', 'молния'],
  ['☀️', 'солнце'],
  ['🌙', 'луна ночь'],
  ['❄️', 'снег'],
  ['🎉', 'праздник'],
  ['🎊', 'конфетти'],
  ['🎁', 'подарок'],
  ['🏆', 'кубок'],
  ['🥇', 'золото'],
  ['🏅', 'медаль'],
  ['🎯', 'мишень'],
  ['🎲', 'кубик'],
  ['🃏', 'джокер'],
  ['🎵', 'нота'],
  ['🍕', 'пицца'],
  ['☕', 'кофе'],
  ['🍺', 'пиво'],
  ['🍷', 'вино'],
  ['🍿', 'попкорн'],
  ['🧠', 'мозг'],
  ['❤️', 'сердце love'],
  ['💔', 'разбитое сердце'],
  ['🖤', 'чёрное сердце'],
  ['💙', 'синее сердце'],
  ['💚', 'зелёное сердце'],
];

/** Поиск по сетке: эмодзи или любое из слов (без регистра); пустой запрос — вся сетка */
export function searchEmojis(query: string): string[] {
  const q = query.trim().toLowerCase();
  if (!q) return EMOTE_GRID.map(([e]) => e);
  const words = q.split(/\s+/).filter(Boolean);
  return EMOTE_GRID
    .filter(([e, kw]) => {
      const hay = `${e} ${kw}`.toLowerCase();
      return words.some(w => hay.includes(w));
    })
    .map(([e]) => e);
}

// ============ АНИМАЦИИ ============
// Имена — те, что разбирает ItemPreview (клиент) и shopAnimToStyle (ТВ, clients/tv/src/tvAnims.ts):
// bounce → tv-ready-jump, spin → tv-ready-spin, glow и pulse → tv-ready-pulse.

export interface AnimMeta { id: string; label: string; desc: string; tv: string }

export const ANIMATIONS: AnimMeta[] = [
  { id: 'pulse', label: 'Пульс', desc: 'Плитка мягко «дышит»: 100 % → 115 %', tv: 'пульс рамки' },
  { id: 'glow', label: 'Свечение', desc: 'Свечение плитки разгорается и гаснет', tv: 'пульс рамки' },
  { id: 'bounce', label: 'Прыжок', desc: 'Плитка подпрыгивает на 14 px', tv: 'прыжок' },
  { id: 'spin', label: 'Вращение', desc: 'Плитка крутится вокруг оси', tv: 'вращение' },
];
export const ANIM_DURATION_MIN = 300;
export const ANIM_DURATION_MAX = 3000;
export const ANIM_DURATION_STEP = 100;

// ============ ПАЛИТРЫ (данные цветов предметов — не оформление админки) ============

/** 12 ярких цветов для титулов, ключей, анимаций */
export const COLOR_PALETTE = [
  '#facc15', '#f59e0b', '#f97316', '#ef4444', '#ec4899', '#d946ef',
  '#a855f7', '#8b5cf6', '#3b82f6', '#22d3ee', '#10b981', '#e8ecf5',
];

/** Нейтральные тона для фона, текста, карточек тем */
export const THEME_NEUTRALS = [
  '#070912', '#0b0d12', '#12172e', '#1e2648', '#1f2544', '#0f172a',
  '#111827', '#18181b', '#f8fafc', '#e2e8f0', '#cbd5e1', '#ffffff',
];

/** Стандартные значения темы телефона — зеркально buildTheme в clients/play/src/App.tsx */
export const PLAYER_THEME_DEFAULTS = {
  bg: '#070912', bgOverlay: 'rgba(0,0,0,0.35)', accent: '#22d3ee', gradient: '#8b5cf6',
  textColor: '#e8ecf5', cardBg: '#12172e', cardBorder: '#1f2544', navBg: 'rgba(10,14,28,0.95)', radius: 14,
};

/** Раскраска шахматной доски на телефоне: светлые и тёмные клетки */
export const BOARD_DEFAULTS = { light: '#f0d9b5', dark: '#b58863' };
export const BOARD_PRESETS: Array<{ id: string; name: string; light: string; dark: string }> = [
  { id: 'classic', name: 'Классика', light: '#f0d9b5', dark: '#b58863' },
  { id: 'walnut', name: 'Орех', light: '#ead2b2', dark: '#7a5232' },
  { id: 'marble', name: 'Мрамор', light: '#e9ecef', dark: '#6c757d' },
  { id: 'emerald', name: 'Изумруд', light: '#d8f3dc', dark: '#2d6a4f' },
  { id: 'ocean', name: 'Океан', light: '#dbeafe', dark: '#1d4ed8' },
  { id: 'night', name: 'Ночь', light: '#64748b', dark: '#0f172a' },
  { id: 'ice', name: 'Лёд', light: '#f0f9ff', dark: '#7dd3fc' },
  { id: 'rose', name: 'Розовое дерево', light: '#ffe4e6', dark: '#be123c' },
  { id: 'sand', name: 'Песок', light: '#fef3c7', dark: '#b45309' },
  { id: 'graphite', name: 'Графит', light: '#f1f5f9', dark: '#1f2937' },
];
export function boardOf(cfg: Record<string, any>): { light: string; dark: string } {
  const b = cfg?.board && typeof cfg.board === 'object' ? cfg.board : {};
  return {
    light: isHexColor(b.light) ? b.light : BOARD_DEFAULTS.light,
    dark: isHexColor(b.dark) ? b.dark : BOARD_DEFAULTS.dark,
  };
}

export const KEY_DEFAULT_COLOR = '#f59e0b';
export const RADIUS_MIN = 0;
export const RADIUS_MAX = 28;

// ============ ЗНАЧЕНИЯ ПО УМОЛЧАНИЮ ============

export function defaultPreviewConfig(cat: ItemCategory, name = ''): Record<string, any> {
  const T = PLAYER_THEME_DEFAULTS;
  switch (cat) {
    case 'cosmetic_theme':
      return {
        bg: T.bg, bgImage: '', bgOverlay: T.bgOverlay, accent: T.accent, gradient: T.gradient,
        textColor: T.textColor, cardBg: T.cardBg, cardBorder: T.cardBorder, navBg: T.navBg,
        radius: T.radius, font: '', appliesTo: 'global',
        board: { ...BOARD_DEFAULTS },
        effects: { neonGlow: false, glassmorphism: false },
      };
    case 'cosmetic_emote':
      return { emojis: [] };
    case 'cosmetic_animation':
      return { animationName: 'pulse', duration: 1200, color: '#22d3ee' };
    case 'avatar':
      return { emoji: '😎', url: '' };
    case 'title':
      return { text: name.trim(), color: '#facc15', glow: true };
    case 'key':
      return {};
    case 'other':
      return { emoji: '', url: '' };
  }
}

/**
 * Перестроить previewConfig при смене типа: поля новой категории заполняются
 * значениями по умолчанию, а прежние ключи сохраняются — их видно и можно
 * поправить в «Расширенных настройках» (JSON), ничего не теряется.
 */
export function rebuildPreviewConfig(prev: unknown, cat: ItemCategory, name = ''): Record<string, any> {
  const base = prev && typeof prev === 'object' && !Array.isArray(prev) ? { ...(prev as Record<string, any>) } : {};
  // Аватар и набор эмоций делят один эмодзи — переносим его туда, где его не хватает
  if (cat === 'cosmetic_emote' && !Array.isArray(base.emojis) && typeof base.emoji === 'string' && base.emoji) {
    base.emojis = [base.emoji];
  }
  if (cat === 'avatar' && !base.emoji && Array.isArray(base.emojis) && base.emojis[0]) {
    base.emoji = base.emojis[0];
  }

  // Ключи идут в порядке схемы категории, прочие (от прежнего типа) — следом
  const isObj = (v: any) => v && typeof v === 'object' && !Array.isArray(v);
  const def = defaultPreviewConfig(cat, name);
  const out: Record<string, any> = {};
  for (const key of Object.keys(def)) {
    const cur = base[key];
    out[key] = cur === undefined || cur === null ? def[key]
      : isObj(cur) && isObj(def[key]) ? { ...def[key], ...cur } : cur;
  }
  for (const key of Object.keys(base)) if (!(key in out)) out[key] = base[key];
  return out;
}

// ============ КОД ИЗ НАЗВАНИЯ ============

const RU_MAP: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i',
  й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't',
  у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '',
  э: 'e', ю: 'yu', я: 'ya',
};

/** Код предмета из названия: «Ночная тема» → nochnaya_tema; только a-z, 0-9 и _ */
export function codeFromName(name: string): string {
  const translit = name.toLowerCase().split('').map(ch => RU_MAP[ch] ?? ch).join('');
  return translit.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
}

export const CODE_RE = /^[a-z0-9_]+$/i;

export function isHexColor(v: unknown): v is string {
  return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
}

/** Для input[type=color]: ему нужен hex — произвольное CSS-значение показываем чёрным */
export function toHexInput(v: string): string {
  return isHexColor(v) ? v : '#000000';
}
