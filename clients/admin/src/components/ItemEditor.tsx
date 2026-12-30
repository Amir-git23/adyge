import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { api, SERVER_URL } from '../api';
import { EMOJI_FONT, ItemPreview, assetUrl } from './ItemPreview';
import { PhonePreview } from './PhonePreview';
import { GlassControls } from './GlassControls';
import { resolveGlass, GLASS_DEFAULTS } from './LiquidGlass';
import {
  ANIMATIONS, ANIM_DURATION_MAX, ANIM_DURATION_MIN, ANIM_DURATION_STEP, AVATAR_POPULAR, CATEGORIES, CODE_RE,
  BOARD_DEFAULTS, BOARD_PRESETS, boardOf, COLOR_PALETTE, FREE_EMOTES, KEY_DEFAULT_COLOR, PLAYER_THEME_DEFAULTS, RADIUS_MAX, RADIUS_MIN, THEME_NEUTRALS,
  categoryMeta, categoryOf, codeFromName, defaultPreviewConfig, isHexColor, rebuildPreviewConfig, searchEmojis,
  slotLabel, toHexInput, type ItemCategory,
} from './itemForms';

// Редактор предмета — три шага (тип → внешний вид → название/цены/редкость) и живое
// превью справа: та же карточка ItemPreview, что в инвентаре игрока.
// Шаги можно проходить в любом порядке; «Сохранить» всегда под рукой, ошибки
// подсвечивают свой шаг и не дают сохранить, предупреждения — только напоминают.

export interface ItemEditorProps {
  /** Существующий предмет (правка) или null (создание) */
  initial: any | null;
  /** Весь список предметов — для проверки уникальности кода */
  items: any[];
  rarities: any[];
  modules: any[];
  onClose: () => void;
  onSaved: (item: any, created: boolean) => void;
  onRaritiesChanged: () => void;
}

interface EditorState {
  category: ItemCategory;
  name: string;
  code: string;
  /** Пользователь поправил код вручную — больше не пересобираем из названия */
  codeTouched: boolean;
  description: string;
  rarityId: string;
  price: string;
  sellPrice: string;
  soulbound: boolean;
  inShop: boolean;
  active: boolean;
  assetPath: string;
  /** Цвет ключа — поле items.color (его читает ItemPreview для категории key) */
  color: string;
  previewConfig: Record<string, any>;
}

type Step = 0 | 1 | 2;
type Area = Step | 'adv';
interface Check { area: Area; text: string }
interface FormProps { cfg: Record<string, any>; setCfg: (key: string, value: any) => void }

const STEPS = [
  { title: 'Тип предмета', hint: 'Что это и что даёт игроку' },
  { title: 'Как выглядит', hint: 'Настройки этой категории' },
  { title: 'Название, цены, редкость', hint: 'Итоговые поля и проверки' },
] as const;

const EMOTE_MAX = 8;
const UPLOAD_HINT = 'PNG, JPG, WebP или GIF, до 5 МБ';

const cs = (...parts: Array<string | false | undefined>) => parts.filter(Boolean).join(' ');
const digits = (v: string) => v.replace(/\D/g, '');

// ============ СОСТОЯНИЕ И ПРОВЕРКИ ============

function initState(initial: any | null): EditorState {
  if (!initial) {
    return {
      category: 'avatar', name: '', code: '', codeTouched: false, description: '', rarityId: '',
      price: '', sellPrice: '', soulbound: false, inShop: true, active: true,
      assetPath: '', color: KEY_DEFAULT_COLOR, previewConfig: defaultPreviewConfig('avatar'),
    };
  }
  const cat = categoryOf(initial.category);
  const cfg = initial.previewConfig && typeof initial.previewConfig === 'object' ? initial.previewConfig : {};
  return {
    category: cat,
    name: initial.name || '', code: initial.code || '', codeTouched: true,
    description: initial.description || '',
    rarityId: initial.rarityId != null ? String(initial.rarityId) : '',
    price: initial.price != null ? String(initial.price) : '',
    sellPrice: initial.sellPrice != null ? String(initial.sellPrice) : '',
    soulbound: !!initial.soulbound, inShop: !!initial.inShop,
    active: initial.active !== false && !initial.archivedAt,
    assetPath: initial.assetPath || '',
    color: initial.color || cfg.color || KEY_DEFAULT_COLOR,
    // Дополняем недостающие ключи значениями по умолчанию, прежние значения сохраняются
    previewConfig: rebuildPreviewConfig(cfg, cat, initial.name || ''),
  };
}

/** Разбор JSON с понятной ошибкой */
function parseJson(text: string): { ok: true; value: Record<string, any> } | { ok: false; error: string } {
  try {
    const v = JSON.parse(text);
    if (!v || typeof v !== 'object' || Array.isArray(v)) return { ok: false, error: 'Нужен объект в фигурных скобках { … }' };
    return { ok: true, value: v };
  } catch (e: any) {
    return { ok: false, error: String(e?.message || 'Синтаксическая ошибка').replace(/^JSON\.parse: /, '') };
  }
}

function codeTaken(s: EditorState, items: any[]): any | null {
  if (!s.code || !CODE_RE.test(s.code)) return null;
  return items.find(it => it.code === s.code) || null;
}

function collectChecks(
  s: EditorState, items: any[], initialId: number | null,
  json: { dirty: boolean; error: string | null }, modules: any[],
): { errors: Check[]; warnings: Check[] } {
  const errors: Check[] = [];
  const warnings: Check[] = [];
  const cfg = s.previewConfig || {};

  // Шаг 3: название и код — ошибки
  if (!s.name.trim()) errors.push({ area: 2, text: 'Укажите название предмета' });
  if (!initialId) {
    if (!s.code) errors.push({ area: 2, text: 'Код пустой — впишите латиницей, например night_theme' });
    else if (!CODE_RE.test(s.code)) errors.push({ area: 2, text: 'Код: только латинские буквы, цифры и знак _' });
    else {
      const taken = codeTaken(s, items);
      if (taken) errors.push({ area: 2, text: `Код «${s.code}» занят предметом «${taken.name}»` });
    }
  }

  // Шаг 2: внешний вид — предупреждения, клиент подставляет заглушки
  if (s.category === 'avatar' && !cfg.url && !cfg.emoji) {
    warnings.push({ area: 1, text: 'У аватара нет ни картинки, ни эмодзи — игроки увидят заглушку 😎' });
  }
  if (s.category === 'title' && !String(cfg.text || '').trim()) {
    warnings.push({ area: 1, text: 'Текст титула пустой — игроки увидят название предмета' });
  }
  if (s.category === 'cosmetic_emote') {
    const list: string[] = Array.isArray(cfg.emojis) ? cfg.emojis : (cfg.emoji ? [cfg.emoji] : []);
    if (!list.length) warnings.push({ area: 1, text: 'Набор эмоций пустой — игроки увидят заглушку 😀' });
    if (list.some(e => FREE_EMOTES.includes(e))) {
      warnings.push({ area: 1, text: 'В наборе есть бесплатная базовая реакция — она и так есть у всех' });
    }
  }
  if (s.category === 'cosmetic_theme') {
    const to = cfg.appliesTo || 'global';
    if (to !== 'global' && !modules.some((m: any) => m.id === to)) {
      warnings.push({ area: 1, text: `Игра «${to}» не найдена в списке модулей — тема не сможет надеться` });
    }
  }

  // Шаг 3: цены и флаги — предупреждения
  const price = parseInt(s.price, 10) || 0;
  const sell = parseInt(s.sellPrice, 10) || 0;
  if (s.inShop && price <= 0) warnings.push({ area: 2, text: 'Цена 0, а предмет в магазине: игроки увидят его, но купить не смогут' });
  if (price > 0 && sell > price) warnings.push({ area: 2, text: `Продажа (${sell}) дороже покупки (${price}) — игроки смогут на этом зарабатывать` });
  if (s.soulbound && sell > 0) warnings.push({ area: 2, text: '«Нельзя продать»: цена продажи не действует' });
  if (!s.active && s.inShop) warnings.push({ area: 2, text: 'Неактивный предмет не показывается в магазине, хотя флаг включён' });
  if (s.category === 'key' && !s.soulbound) warnings.push({ area: 2, text: 'Ключи обычно делают «нельзя продать» — дубликат не уйдёт с телефона игрока' });

  // Расширенные настройки: изменённый JSON должен быть применён или возвращён
  if (json.dirty) {
    errors.push({
      area: 'adv',
      text: json.error ? `JSON не применён: ${json.error}` : 'JSON изменён, но не применён — нажмите «Применить» или «Вернуть»',
    });
  }
  return { errors, warnings };
}

// ============ ЗАГРУЗКА ФАЙЛОВ ============

async function uploadFile(file: File): Promise<string> {
  const fd = new FormData();
  fd.append('file', file);
  const res = await fetch(`${SERVER_URL}/api/admin/uploads`, { method: 'POST', body: fd, credentials: 'include' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message || 'Ошибка загрузки');
  return data.url as string;
}

// ============ РЕДАКТОР ============

export function ItemEditor({ initial, items, rarities, modules, onClose, onSaved, onRaritiesChanged }: ItemEditorProps) {
  const [s, setS] = useState<EditorState>(() => initState(initial));
  // Ключи previewConfig, которые пользователь задавал сам. У нового предмета при смене типа
  // переносятся только они (значения по умолчанию прежнего типа не «мусорят» в конфиге),
  // у существующего сохраняется всё — прежние значения доступны в JSON.
  const touchedRef = useRef<Set<string>>(new Set());
  const [step, setStep] = useState<Step>(0);
  // Ошибки и подсказки показываем, только когда шаг уже видели или пробовали сохранить —
  // freshly открытый новый предмет не должен «кричать» о пустом названии
  const [visited, setVisited] = useState<Record<number, boolean>>({ 0: true });
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState('');
  const [advOpen, setAdvOpen] = useState(false);
  const advRef = useRef<HTMLDivElement>(null);
  const initialId = initial ? initial.id : null;
  // Открыли расширенные настройки — прокручиваем их в поле зрения
  useEffect(() => {
    if (advOpen) advRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [advOpen]);

  // Расширенные настройки: сырой JSON previewConfig. Пока текст не применён,
  // правки формы не затирают его; после «Применить» он снова следует за формой.
  const [jsonText, setJsonText] = useState(() => JSON.stringify(s.previewConfig, null, 2));
  const [jsonDirty, setJsonDirty] = useState(false);
  const jsonParsed = useMemo(() => parseJson(jsonText), [jsonText]);
  useEffect(() => {
    if (!jsonDirty) setJsonText(JSON.stringify(s.previewConfig, null, 2));
  }, [s.previewConfig, jsonDirty]);

  // Кейсы для ключа. GET /api/cases требует сессию игрока (requireAuth) и отвечает
  // 401 на куки админки — поэтому берём тот же список из /api/admin/cases:
  // поля keyItemId/keyName совпадают, плюс видны и выключенные кейсы.
  const [cases, setCases] = useState<{ status: 'idle' | 'loading' | 'ok' | 'error'; list: any[]; error: string }>({ status: 'idle', list: [], error: '' });
  useEffect(() => {
    if (s.category !== 'key' || cases.status !== 'idle') return;
    setCases({ status: 'loading', list: [], error: '' });
    api('/api/admin/cases').then(d => setCases({ status: 'ok', list: d.cases || [], error: '' }))
      .catch((e: any) => setCases({ status: 'error', list: [], error: e.message || 'Ошибка' }));
  }, [s.category, cases.status]);

  // Escape закрывает только чистую форму — несохранённые правки не теряем (закрытие кнопкой ✕)
  const initialSnapshot = useRef(JSON.stringify(initState(initial)));
  const dirtyRef = useRef(false);
  dirtyRef.current = JSON.stringify(s) !== initialSnapshot.current;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !dirtyRef.current) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const touch = (key: string) => { touchedRef.current.add(key); };
  function setCfg(key: string, value: any) {
    touch(key);
    setS(prev => ({ ...prev, previewConfig: { ...(prev.previewConfig || {}), [key]: value } }));
  }
  function setCfgEffect(key: string, value: any) {
    touch('effects');
    setS(prev => ({ ...prev, previewConfig: { ...prev.previewConfig, effects: { ...(prev.previewConfig.effects || {}), [key]: value } } }));
  }
  /** Загруженная картинка: ссылка идёт в поле и дублируется в assetPath */
  function setImageCfg(key: string, url: string) {
    touch(key);
    setS(prev => ({ ...prev, assetPath: url, previewConfig: { ...prev.previewConfig, [key]: url } }));
  }
  function setName(name: string) {
    setS(prev => ({ ...prev, name, code: prev.codeTouched ? prev.code : codeFromName(name) }));
  }
  function setCategory(cat: ItemCategory) {
    setS(prev => {
      const src = initialId ? prev.previewConfig : pickKeys(prev.previewConfig, touchedRef.current);
      return { ...prev, category: cat, previewConfig: rebuildPreviewConfig(src, cat, prev.name) };
    });
  }
  const patch = (p: Partial<EditorState>) => setS(prev => ({ ...prev, ...p }));

  const checks = collectChecks(s, items, initialId, { dirty: jsonDirty, error: jsonParsed.ok ? null : jsonParsed.error }, modules);
  const visible = (a: Area) => tried || (a === 'adv' ? advOpen : !!visited[a]);
  const errs = checks.errors.filter(c => visible(c.area));
  const warns = checks.warnings.filter(c => visible(c.area));
  const areaError = (a: Area) => errs.find(c => c.area === a)?.text || '';
  const step3Errors = errs.filter(c => c.area === 2).map(c => c.text);
  const nameError = step3Errors.find(t => t.startsWith('Укажите название')) || '';
  const codeError = step3Errors.find(t => t.startsWith('Код')) || '';
  function goTo(i: Step) { setStep(i); setVisited(v => ({ ...v, [i]: true })); }
  const allVisited = visited[0] && visited[1] && visited[2];
  const firstUnvisited = STEPS.findIndex((_, i) => !visited[i]);
  const nextUnvisited = firstUnvisited >= 0 ? firstUnvisited : 0;

  async function save() {
    setServerError('');
    const first = checks.errors[0];
    if (first) {
      setTried(true);
      if (first.area === 'adv') setAdvOpen(true); else goTo(first.area);
      return;
    }
    const payload: Record<string, any> = {
      name: s.name.trim(),
      description: s.description.trim(),
      category: s.category,
      rarityId: s.rarityId ? parseInt(s.rarityId, 10) : null,
      assetPath: s.assetPath.trim() || null,
      previewConfig: s.previewConfig,
      price: s.price ? parseInt(s.price, 10) : null,
      sellPrice: s.sellPrice ? parseInt(s.sellPrice, 10) : null,
      soulbound: s.soulbound,
      inShop: s.inShop,
    };
    if (s.category === 'key') payload.color = s.color || null;
    if (initialId) payload.active = s.active; else payload.code = s.code;

    setSaving(true);
    try {
      const res: any = initialId
        ? await api(`/api/admin/items/${initialId}`, { method: 'PATCH', body: JSON.stringify(payload) })
        : await api('/api/admin/items', { method: 'POST', body: JSON.stringify(payload) });
      onSaved(res?.item || null, !initialId);
    } catch (e: any) {
      setServerError(e.message || 'Не удалось сохранить');
    } finally {
      setSaving(false);
    }
  }

  // Быстрое создание редкости прямо в шаге 3 (было и в прежней форме)
  const [quickRarity, setQuickRarity] = useState(false);
  const [qrName, setQrName] = useState('');
  const [qrColor, setQrColor] = useState('#a855f7');
  const [qrErr, setQrErr] = useState('');
  async function createQuickRarity() {
    setQrErr('');
    try {
      const maxOrder = rarities.reduce((m: number, r: any) => Math.max(m, r.sortOrder || 0), 0) + 10;
      const res: any = await api('/api/admin/items/rarities', {
        method: 'POST',
        body: JSON.stringify({ code: codeFromName(qrName), name: qrName.trim(), color: qrColor, sortOrder: maxOrder }),
      });
      if (res?.rarity) patch({ rarityId: String(res.rarity.id) });
      setQrName('');
      setQuickRarity(false);
      onRaritiesChanged();
    } catch (e: any) { setQrErr(e.message || 'Ошибка'); }
  }

  const meta = categoryMeta(s.category);
  const go = (a: Area) => { if (a === 'adv') setAdvOpen(true); else goTo(a); };

  return (
    <div className="ie-overlay" role="dialog" aria-modal="true" aria-label={initial ? `Изменение предмета «${initial.name}»` : 'Новый предмет'}>
      <style>{EDITOR_CSS}</style>
      <div className="ie-panel">
        {/* Шапка */}
        <div className="ie-head">
          <div style={{ minWidth: 0 }}>
            <div className="ie-title">
              {initial ? <>Изменение: <span style={{ color: 'var(--accent)' }}>{initial.name}</span></> : 'Новый предмет'}
            </div>
            <div className="ie-subtitle" style={{ marginTop: 4 }}>
              {initial ? `id ${initial.id} · код ${initial.code}` : 'Тип выбирается на первом шаге, его можно поменять в любой момент'}
            </div>
          </div>
          <div className="ie-inline">
            <span className="ie-tag">{meta.icon} {meta.label}</span>
            <button
              type="button" className="ie-btn ie-btn--sm ie-btn--ghost" onClick={onClose}
              aria-label="Закрыть" title={dirtyRef.current ? 'Закрыть без сохранения' : 'Закрыть (Esc)'}
            >✕</button>
          </div>
        </div>

        {/* Степпер: каждый шаг доступен, ошибки и предупреждения подсвечивают шаг */}
        <ol className="ie-steps">
          {STEPS.map((st, i) => {
            const idx = i as Step;
            const err = areaError(idx);
            // Текущий шаг дополнительно подсвечивается ошибкой или первым предупреждением
            const warnText = err ? '' : warns.find(c => c.area === idx)?.text || '';
            return (
              <li key={st.title} className="ie-steps-item">
                <button
                  type="button"
                  className={cs('ie-step', step === idx && 'ie-step--current', err ? 'ie-step--error' : warnText && 'ie-step--warn')}
                  aria-current={step === idx ? 'step' : undefined}
                  title={err || warnText || undefined}
                  onClick={() => goTo(idx)}
                >
                  <span className="ie-step-num">{err ? '!' : i + 1}</span>
                  <span className="ie-step-text">
                    <span className="ie-step-title">{st.title}</span>
                    <span className="ie-step-hint">{err || warnText || st.hint}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>

        {/* Тело: форма слева, живое превью справа (sticky); в узкой панели превью сверху */}
        <div className="ie-body">
          <div className="ie-grid">
            <div style={{ minWidth: 0 }}>
              {step === 0 && (
                <Section title="Что это за предмет?" hint="Тип определяет, какие поля будут на втором шаге.">
                  <div className="ie-tiles">
                    {CATEGORIES.map(c => (
                      <button
                        key={c.id} type="button"
                        className={cs('ie-tile', s.category === c.id && 'ie-tile--on')}
                        aria-pressed={s.category === c.id}
                        onClick={() => setCategory(c.id)}
                      >
                        <span className="ie-tile-icon">{c.icon}</span>
                        <span className="ie-tile-label">{c.label}</span>
                        <span className="ie-tile-gives">{c.gives}</span>
                        <span className="ie-tile-tunes">{c.tunes}</span>
                      </button>
                    ))}
                  </div>
                  {initial && (
                    <div className="ie-note" style={{ marginTop: 16 }}>
                      Тип существующего предмета можно сменить. Поля второго шага перестроятся под новый тип,
                      а прежние значения останутся в «Расширенных настройках» (JSON) — ничего не потеряется.
                    </div>
                  )}
                </Section>
              )}

              {step === 1 && (
                <Section
                  title={`${meta.icon} ${meta.label}`}
                  hint={s.category === 'key' ? 'Цвет ключа и кейсы, которые его используют' : meta.gives}
                  action={<button type="button" className="ie-btn ie-btn--sm ie-btn--ghost" onClick={() => goTo(0)}>Сменить тип</button>}
                >
                  {s.category === 'avatar' && <AvatarForm key="avatar" cfg={s.previewConfig} setCfg={setCfg} setImageCfg={setImageCfg} />}
                  {s.category === 'title' && <TitleForm key="title" cfg={s.previewConfig} setCfg={setCfg} />}
                  {s.category === 'cosmetic_emote' && <EmoteForm key="emote" cfg={s.previewConfig} setCfg={setCfg} />}
                  {s.category === 'cosmetic_animation' && <AnimForm key="anim" cfg={s.previewConfig} setCfg={setCfg} />}
                  {s.category === 'cosmetic_theme' && (
                    <ThemeForm key="theme" cfg={s.previewConfig} setCfg={setCfg} setCfgEffect={setCfgEffect} setImageCfg={setImageCfg} modules={modules} />
                  )}
                  {s.category === 'key' && (
                    <KeyForm
                      color={s.color} setColor={c => patch({ color: c })}
                      soulbound={s.soulbound} setSoulbound={v => patch({ soulbound: v })}
                      cases={cases} initialId={initialId}
                      retry={() => setCases({ status: 'idle', list: [], error: '' })}
                    />
                  )}
                  {s.category === 'other' && <OtherForm key="other" cfg={s.previewConfig} setCfg={setCfg} setImageCfg={setImageCfg} />}
                </Section>
              )}

              {step === 2 && (
                <Section title="Название, цены, редкость" hint="Название обязательно, остальное можно оставить по умолчанию.">
                  <div className="ie-row2">
                    <Field label="Название" required error={nameError}>
                      <input className="ie-input" value={s.name} maxLength={60} placeholder="Например: Ночная тема" aria-invalid={!!nameError} onChange={e => setName(e.target.value)} />
                    </Field>
                    <Field
                      label="Код" required
                      hint={initial ? 'Код нельзя изменить после создания' : 'Только a-z, 0-9 и _; собирается из названия'}
                      error={codeError}
                    >
                      <div className="ie-inline">
                        <input
                          className="ie-input ie-input--mono" value={s.code} disabled={!!initial} placeholder="theme_night" spellCheck={false}
                          aria-invalid={!!codeError}
                          onChange={e => patch({ code: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''), codeTouched: true })}
                        />
                        {!initial && (
                          <button
                            type="button" className="ie-btn ie-btn--sm" title="Собрать код из названия"
                            onClick={() => patch({ code: codeFromName(s.name), codeTouched: false })}
                          >↺</button>
                        )}
                      </div>
                      {!initial && s.code && !codeError && (
                        <div className="ie-status ie-status--ok" style={{ marginTop: 6 }}>✓ код свободен</div>
                      )}
                    </Field>
                  </div>

                  <Field label="Описание" hint="Необязательно — пара слов о предмете">
                    <textarea
                      className="ie-textarea" rows={2} maxLength={200} value={s.description} placeholder="Чем полезен предмет"
                      onChange={e => patch({ description: e.target.value })}
                    />
                  </Field>

                  <Field label="Редкость" hint="Цвет рамки и подпись в инвентаре, шкала шансов в кейсах и гарантия Pity">
                    <div className="ie-wrap">
                      <button type="button" className={cs('ie-chip', s.rarityId === '' && 'on')} onClick={() => patch({ rarityId: '' })}>
                        <span className="ie-chip-dot" style={{ background: 'var(--border-strong)' }} />Без редкости
                      </button>
                      {rarities.map((r: any) => (
                        <button
                          key={r.id} type="button" className={cs('ie-chip', String(r.id) === s.rarityId && 'on')}
                          title={`код ${r.code}, порядок ${r.sortOrder}`}
                          onClick={() => patch({ rarityId: String(r.id) })}
                        >
                          <span className="ie-chip-dot" style={{ background: r.color, boxShadow: `0 0 8px ${r.color}` }} />
                          {r.name}
                        </button>
                      ))}
                      <button type="button" className="ie-chip ie-chip--add" onClick={() => setQuickRarity(v => !v)}>+ Своя редкость</button>
                    </div>
                    {quickRarity && (
                      <div className="ie-subcard" style={{ marginTop: 12 }}>
                        <div className="ie-subtitle" style={{ marginBottom: 10 }}>Новая редкость — код создастся сам из названия</div>
                        <div className="ie-wrap" style={{ alignItems: 'center' }}>
                          <input className="ie-input" style={{ width: 200 }} placeholder="Например: Реликвия" value={qrName} onChange={e => setQrName(e.target.value)} />
                          <input type="color" className="ie-colorbox" value={qrColor} onChange={e => setQrColor(e.target.value)} aria-label="Цвет редкости" />
                          <button type="button" className="ie-btn ie-btn--sm ie-btn--primary" disabled={!qrName.trim()} onClick={createQuickRarity}>Создать</button>
                        </div>
                        <div className="ie-swatches">
                          {COLOR_PALETTE.map(c => (
                            <button key={c} type="button" className={cs('ie-swatch', qrColor === c && 'ie-swatch--on')} onClick={() => setQrColor(c)} aria-label={`Цвет ${c}`}>
                              <span className="ie-swatch-dot" style={{ background: c }} />
                            </button>
                          ))}
                        </div>
                        {qrErr && <div className="ie-status ie-status--bad" style={{ marginTop: 8 }}>{qrErr}</div>}
                      </div>
                    )}
                  </Field>

                  <div className="ie-row2">
                    <Field label="Цена в магазине" hint="В жьгъе. 0 или пусто — купить нельзя">
                      <input className="ie-input" inputMode="numeric" value={s.price} placeholder="0" onChange={e => patch({ price: digits(e.target.value) })} />
                    </Field>
                    <Field label="Цена продажи дубликата" hint="Сколько игрок получит за лишний предмет">
                      <input className="ie-input" inputMode="numeric" value={s.sellPrice} placeholder="0" onChange={e => patch({ sellPrice: digits(e.target.value) })} />
                    </Field>
                  </div>

                  <Field label="Флаги">
                    <Toggle checked={s.soulbound} onChange={v => patch({ soulbound: v })} label="Нельзя продать (soulbound)" sub="Предмет привязан к игроку — им нельзя торговать на бэзэре" />
                    <Toggle checked={s.inShop} onChange={v => patch({ inShop: v })} label="Показывать в магазине" sub="Предмет виден в витрине на телефоне" />
                    <Toggle checked={s.active} onChange={v => patch({ active: v })} label="Активен" sub="Выключенный предмет скрыт из магазина и игры, но остаётся в списке" />
                  </Field>

                  <CheckBlock checks={{ errors: errs, warnings: warns }} go={go} />
                </Section>
              )}
            </div>

            <PreviewColumn s={s} rarities={rarities} modules={modules} />
          </div>

          {/* Расширенные настройки — свёрнутый блок внизу */}
          <div ref={advRef} className={cs('ie-card ie-adv', !advOpen && 'ie-adv--closed', areaError('adv') && 'ie-adv--error')} style={{ marginTop: 24 }}>
            <button type="button" className="ie-adv-head" aria-expanded={advOpen} onClick={() => setAdvOpen(v => !v)}>
              <span style={{ minWidth: 0 }}>
                <span style={{ fontSize: 15, fontWeight: 700 }}>Расширенные настройки</span>
                <span className="ie-adv-sub">
                  {areaError('adv') || 'Сырой JSON previewConfig и assetPath — для любых нестандартных значений'}
                </span>
              </span>
              <span className="ie-adv-chev" style={{ transform: advOpen ? 'rotate(180deg)' : undefined }}>▾</span>
            </button>
            {advOpen && (
              <div style={{ marginTop: 16 }}>
                <Field label="assetPath" hint="Общее поле ассета предмета: клиент пока его не читает, но /api/shop отдаёт. Заполняется автоматически при загрузке картинки.">
                  <input
                    className="ie-input ie-input--mono" value={s.assetPath} placeholder="/assets/uploads/…" spellCheck={false}
                    onChange={e => patch({ assetPath: e.target.value })}
                  />
                </Field>
                <Field
                  label="previewConfig (JSON)"
                  hint="Ключи — те, что читает клиент. После «Применить» поля формы примут эти значения."
                  error={jsonDirty && !jsonParsed.ok ? `Ошибка синтаксиса: ${jsonParsed.error}` : ''}
                >
                  <textarea
                    className="ie-textarea ie-input--mono" rows={10} spellCheck={false} value={jsonText}
                    aria-invalid={jsonDirty && !jsonParsed.ok}
                    onChange={e => { setJsonText(e.target.value); setJsonDirty(true); }}
                  />
                  <div className="ie-inline" style={{ marginTop: 8, flexWrap: 'wrap' }}>
                    <button
                      type="button" className="ie-btn ie-btn--sm ie-btn--primary" disabled={!jsonDirty || !jsonParsed.ok}
                      onClick={() => {
                      if (!jsonParsed.ok) return;
                      Object.keys(jsonParsed.value).forEach(touch);
                      patch({ previewConfig: jsonParsed.value });
                      setJsonDirty(false);
                    }}
                    >Применить</button>
                    <button
                      type="button" className="ie-btn ie-btn--sm" disabled={!jsonDirty}
                      onClick={() => { setJsonText(JSON.stringify(s.previewConfig, null, 2)); setJsonDirty(false); }}
                    >Вернуть</button>
                    <span className={cs('ie-status', jsonDirty ? (jsonParsed.ok ? 'ie-status--ok' : 'ie-status--bad') : 'ie-status--muted')}>
                      {jsonDirty ? (jsonParsed.ok ? 'JSON корректен — нажмите «Применить»' : jsonParsed.error) : 'Нет изменений'}
                    </span>
                  </div>
                </Field>
              </div>
            )}
          </div>
        </div>

        {/* Футер: статус слева, навигация и «Сохранить» справа — всегда доступны */}
        <div className="ie-foot">
          <div className="ie-foot-status">
            {serverError && <div className="ie-status ie-status--bad">Не сохранено: {serverError}</div>}
            {!serverError && errs.length > 0 && (
              <div className="ie-status ie-status--bad">
                {errs.length === 1 ? errs[0].text : `${errs.length} ${plural(errs.length, 'ошибка', 'ошибки', 'ошибок')} — исправьте на подсвеченном шаге`}
              </div>
            )}
            {!serverError && errs.length === 0 && warns.length > 0 && (
              <div className="ie-status ie-status--warn">
                Сохранить можно. Подсказок: {warns.length} — подробности на третьем шаге
              </div>
            )}
            {!serverError && errs.length === 0 && warns.length === 0 && (
              <div className={cs('ie-status', allVisited ? 'ie-status--ok' : 'ie-status--muted')}>
                {allVisited ? 'Всё заполнено верно' : `Дальше — шаг «${STEPS[nextUnvisited].title}»`}
              </div>
            )}
          </div>
          <div className="ie-inline">
            <button type="button" className="ie-btn" disabled={step === 0} onClick={() => goTo((step - 1) as Step)}>← Назад</button>
            {step < 2 && <button type="button" className="ie-btn" onClick={() => goTo((step + 1) as Step)}>Далее →</button>}
            <button type="button" className="ie-btn ie-btn--primary" onClick={save} disabled={saving}>
              {saving ? 'Сохраняем…' : initial ? 'Сохранить' : 'Создать предмет'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Оставить в объекте только указанные ключи */
function pickKeys(src: Record<string, any>, keys: Set<string>): Record<string, any> {
  const out: Record<string, any> = {};
  keys.forEach(k => { if (src && src[k] !== undefined) out[k] = src[k]; });
  return out;
}

function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

// ============ ПРЕВЬЮ ============

const PREVIEW_NOTES: Record<ItemCategory, string> = {
  avatar: 'Аватар круглый, стоит рядом с ником — в лобби, профиле, списках и на ТВ.',
  title: 'Титул — цветная надпись под именем игрока: на ТВ и в профиле.',
  cosmetic_emote: 'Сетка — как в карточке инвентаря (видно первые 6). Во время партии — кнопки эмоций, до 8.',
  cosmetic_animation: 'Плитка — так анимация выглядит в инвентаре. Карточка ниже — карточка игрока на ТВ с этой анимацией.',
  cosmetic_theme: 'Шапка, карточки и нижняя навигация раскрашены полями темы; второй экран превью — партия выбранной игры: доска цветами темы (шахматы и шашки), экран дня в «ауле», часы и кнопки.',
  key: 'Ключ показывается цветом кейса, к которому он привязан.',
  other: 'Игрок видит иконку 📦; эмодзи и картинка — для будущих типов и для наглядности в админке.',
};

/** Живое превью справа: контекст категории + карточка «как в инвентаре» */
/** Какой экран партии показывать в превью темы: игра из привязки (appliesTo);
 *  общая тема без привязки показывает шахматы — витрина раскраски доски */
function themePreviewGame(appliesTo: string | undefined): string {
  return appliesTo && appliesTo !== 'global' ? appliesTo : 'chess';
}
const GAME_VIEW_LABEL: Record<string, string> = {
  chess: '♞ Партия шахмат', checkers: '◉ Партия шашек', mountain_aul: '🏔 Партия аула',
};

function PreviewColumn({ s, rarities, modules = [] }: { s: EditorState; rarities: any[]; modules?: any[] }) {
  // Тема: показываем главный экран телефона или партию той игры, к которой привязана тема
  const gamePreview = themePreviewGame(s.previewConfig?.appliesTo);
  const [view, setView] = useState<'home' | 'game'>(s.previewConfig?.appliesTo && s.previewConfig.appliesTo !== 'global' ? 'game' : 'home');
  useEffect(() => { setView(s.previewConfig?.appliesTo && s.previewConfig.appliesTo !== 'global' ? 'game' : 'home'); }, [s.previewConfig?.appliesTo, s.category]);
  const meta = categoryMeta(s.category);
  const rarity = rarities.find((r: any) => String(r.id) === String(s.rarityId));
  const item = {
    category: s.category, previewConfig: s.previewConfig, color: s.color,
    name: s.name.trim() || 'Название предмета',
    rarityColor: rarity?.color || null, rarityName: rarity?.name || null,
  };
  const T = PLAYER_THEME_DEFAULTS;
  const cfg = s.previewConfig || {};

  // Контекст категории: аватар — рядом с ником, титул — под именем и т. д.
  let context: ReactNode = null;
  let extraNote = '';
  if (s.category === 'avatar') {
    context = (
      <div className="ie-context">
        <ItemPreview item={item} size="sm" />
        <span style={{ fontSize: 18, fontWeight: 800, color: T.textColor }}>Аслан</span>
      </div>
    );
  } else if (s.category === 'title') {
    context = (
      <div className="ie-context ie-context--col">
        <span style={{ fontSize: 18, fontWeight: 800, color: T.textColor }}>Аслан</span>
        <ItemPreview item={item} size="sm" />
      </div>
    );
  } else if (s.category === 'cosmetic_animation') {
    const name = cfg.animationName || 'pulse';
    const dur = cfg.duration || 1200;
    const color = cfg.color || '#22d3ee';
    const kf = name === 'bounce' ? 'ieTvJump' : name === 'spin' ? 'ieTvSpin' : 'ieTvPulse';
    context = (
      <>
        <ItemPreview item={item} size="md" />
        <div className="ie-tv-card" style={{ animation: `${kf} ${dur}ms ease-in-out infinite`, background: T.cardBg, border: `1px solid ${T.cardBorder}` }}>
          <span className="ie-tv-avatar" style={{ background: `${color}33`, borderColor: color }}>🙂</span>
          <span>
            <span className="ie-tv-name" style={{ color: T.textColor }}>Аслан</span>
            <span className="ie-tv-title" style={{ color: '#facc15' }}>Хан гор</span>
          </span>
        </div>
      </>
    );
  } else if (s.category === 'other') {
    const url = cfg.url ? assetUrl(cfg.url) : null;
    context = url
      ? <img src={url} alt="" style={{ width: 96, height: 96, objectFit: 'cover', borderRadius: 16 }} />
      : <div style={{ fontSize: 64 }}>{cfg.emoji || '📦'}</div>;
  } else {
    // ключ и набор эмоций — как в карточке инвентаря
    context = <ItemPreview item={item} size="md" />;
  }

  if (s.category === 'cosmetic_theme') {
    const gameName = modules.find((m: any) => m.id === cfg.appliesTo)?.name || cfg.appliesTo;
    const to = cfg.appliesTo && cfg.appliesTo !== 'global' ? `только в игре «${gameName}»` : 'везде — весь телефон';
    extraNote = `Применяется: ${to}`;
  }
  const viewToggle = s.category === 'cosmetic_theme' ? (
    <div style={{ display: 'flex', gap: 6, marginTop: 10, justifyContent: 'center' }} role="tablist" aria-label="Экран превью">
      {([['home', '📱 Главный экран'], ['game', GAME_VIEW_LABEL[gamePreview] || `🎮 Партия: ${modules.find((m: any) => m.id === gamePreview)?.name || gamePreview}`]] as Array<['home' | 'game', string]>).map(([id, label]) => (
        <button key={id} type="button" role="tab" aria-selected={view === id} onClick={() => setView(id)} style={{
          padding: '6px 12px', fontSize: 13, fontWeight: 700, cursor: 'pointer', borderRadius: 999,
          background: view === id ? 'var(--accent)' : 'var(--surface)', color: view === id ? 'var(--on-accent)' : 'var(--text)',
          border: view === id ? '1px solid var(--accent)' : '1px solid var(--border)',
        }}>{label}</button>
      ))}
    </div>
  ) : null;

  return (
    <div className="ie-preview-col">
      <div className="ie-preview-caption">Как увидит игрок</div>
      <div className="ie-stage">
        {s.category === 'cosmetic_theme' ? (
          <PhonePreview cfg={cfg} view={view} game={gamePreview} />
        ) : (
          // Экран телефона в стандартной теме игрока — карточка выглядит как в инвентаре
          <div className="ie-screen" style={{ background: T.bg, color: T.textColor }}>
            {context}
            <div className="ie-invcard" style={{ background: T.cardBg, borderColor: `${rarity?.color || T.cardBorder}66` }}>
              <ItemPreview item={item} size="md" />
              <div className="ie-invcard-name">{item.name}</div>
              <div className="ie-invcard-rarity" style={{ color: rarity?.color || '#8b8f99' }}>{rarity?.name || 'Обычный'}</div>
              <div className="ie-invcard-slot">{meta.icon} {slotLabel(meta.slot)}</div>
            </div>
          </div>
        )}
      </div>
      {viewToggle}
      {extraNote && <div className="ie-preview-note">{extraNote}</div>}
      <div className="ie-preview-note">{PREVIEW_NOTES[s.category]}</div>
    </div>
  );
}

// ============ ФОРМЫ КАТЕГОРИЙ ============

function AvatarForm({ cfg, setCfg, setImageCfg }: FormProps & { setImageCfg: (key: string, url: string) => void }) {
  const [mode, setMode] = useState<'emoji' | 'image'>(cfg.url ? 'image' : 'emoji');
  return (
    <>
      <Field label="Что показывать">
        <Segmented value={mode} onChange={setMode} options={[{ value: 'emoji', label: 'Эмодзи' }, { value: 'image', label: 'Картинка' }]} />
      </Field>
      {mode === 'emoji' ? (
        <Field label="Эмодзи — выберите из популярных или впишите свой">
          <div className="ie-emoji-grid ie-emoji-grid--6">
            {AVATAR_POPULAR.map(e => (
              <button key={e} type="button" className={cs('ie-emoji', cfg.emoji === e && 'ie-emoji--on')} onClick={() => setCfg('emoji', e)} aria-label={e} aria-pressed={cfg.emoji === e}>{e}</button>
            ))}
          </div>
          <input
            className="ie-input ie-input--emoji" style={{ width: 110, textAlign: 'center', marginTop: 12, display: 'block' }}
            value={cfg.emoji || ''} maxLength={8} placeholder="свой 😎" aria-label="Свой эмодзи"
            onChange={e => setCfg('emoji', e.target.value)}
          />
        </Field>
      ) : (
        <Field label="Картинка" hint={`Лучше квадратная — аватар круглый. ${UPLOAD_HINT}.`}>
          <ImageUpload value={cfg.url} onChange={url => setImageCfg('url', url)} onClear={() => setCfg('url', '')} />
        </Field>
      )}
    </>
  );
}

function TitleForm({ cfg, setCfg }: FormProps) {
  const text = String(cfg.text || '');
  return (
    <>
      <Field label="Текст титула" hint="До 24 символов — именно его увидят игроки под именем">
        <div className="ie-inline">
          <input className="ie-input" value={text} maxLength={24} placeholder="Например: Владыка" onChange={e => setCfg('text', e.target.value)} />
          <span className="ie-counter">{text.length}/24</span>
        </div>
      </Field>
      <ColorField label="Цвет" value={cfg.color || '#facc15'} onChange={v => setCfg('color', v)} palette={COLOR_PALETTE} />
      <Toggle checked={cfg.glow !== false} onChange={v => setCfg('glow', v)} label="Свечение" sub="Мягкая подсветка текста цветом титула" />
    </>
  );
}

function EmoteForm({ cfg, setCfg }: FormProps) {
  const list: string[] = Array.isArray(cfg.emojis) ? cfg.emojis.filter(e => typeof e === 'string') : (cfg.emoji ? [cfg.emoji] : []);
  const [q, setQ] = useState('');
  const [custom, setCustom] = useState('');
  const shown = useMemo(() => searchEmojis(q), [q]);
  const full = list.length >= EMOTE_MAX;

  function toggle(e: string) {
    if (list.includes(e)) setCfg('emojis', list.filter(x => x !== e));
    else if (!full) setCfg('emojis', [...list, e]);
  }
  function move(i: number, dir: -1 | 1) {
    const j = i + dir;
    if (j < 0 || j >= list.length) return;
    const next = [...list];
    [next[i], next[j]] = [next[j], next[i]];
    setCfg('emojis', next);
  }

  return (
    <>
      <Field label={`Выбрано ${list.length} из ${EMOTE_MAX}`} hint="Порядок важен: в карточке инвентаря и на ТВ видно первые 6 — важные ставьте в начало.">
        {list.length > 0 ? (
          <div className="ie-picks">
            {list.map((e, i) => (
              <div key={`${e}-${i}`} className="ie-pick">
                <span className="ie-pick-emoji">{e}</span>
                <span className="ie-pick-num">{i + 1}</span>
                <span className="ie-pick-btns">
                  <button type="button" className="ie-mini" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Выше">↑</button>
                  <button type="button" className="ie-mini" onClick={() => move(i, 1)} disabled={i === list.length - 1} aria-label="Ниже">↓</button>
                  <button type="button" className="ie-mini ie-mini--x" onClick={() => toggle(e)} aria-label="Убрать">✕</button>
                </span>
              </div>
            ))}
          </div>
        ) : (
          <div className="ie-status ie-status--muted">Ничего не выбрано — нажмите на эмодзи в сетке ниже</div>
        )}
      </Field>

      <Field label="Сетка эмодзи" hint="Зелёная точка — бесплатная базовая реакция: она и так есть у всех игроков.">
        <input className="ie-input" placeholder="Поиск: огонь, сердце, смех…" value={q} onChange={e => setQ(e.target.value)} style={{ marginBottom: 10 }} />
        {shown.length > 0 ? (
          <div className="ie-emoji-grid ie-emoji-grid--8">
            {shown.map(e => {
              const on = list.includes(e);
              return (
                <button
                  key={e} type="button"
                  className={cs('ie-emoji', on && 'ie-emoji--on', FREE_EMOTES.includes(e) && 'ie-emoji--free')}
                  disabled={!on && full} aria-pressed={on}
                  title={FREE_EMOTES.includes(e) ? 'Бесплатная реакция' : undefined}
                  onClick={() => toggle(e)}
                >{e}</button>
              );
            })}
          </div>
        ) : (
          <div className="ie-status ie-status--muted">Ничего не найдено — добавьте свой эмодзи ниже</div>
        )}
      </Field>

      <Field label="Свой эмодзи" hint="Любой эмодзи, даже если его нет в сетке">
        <div className="ie-inline">
          <input
            className="ie-input ie-input--emoji" style={{ width: 90, textAlign: 'center' }} value={custom} maxLength={8}
            placeholder="🎄" aria-label="Свой эмодзи" onChange={e => setCustom(e.target.value)}
          />
          <button type="button" className="ie-btn ie-btn--sm" disabled={!custom.trim() || full} onClick={() => { toggle(custom.trim()); setCustom(''); }}>Добавить</button>
          {full && <span className="ie-status ie-status--muted">Набор заполнен</span>}
        </div>
      </Field>
    </>
  );
}

function AnimForm({ cfg, setCfg }: FormProps) {
  const current = cfg.animationName || 'pulse';
  const dur = typeof cfg.duration === 'number' ? cfg.duration : 1200;
  return (
    <>
      <Field label="Тип анимации" hint="Анимируется карточка игрока на телевизоре и плитка в инвентаре.">
        <div className="ie-tiles ie-tiles--anim">
          {ANIMATIONS.map(a => (
            <button key={a.id} type="button" className={cs('ie-tile', current === a.id && 'ie-tile--on')} aria-pressed={current === a.id} onClick={() => setCfg('animationName', a.id)}>
              <span className="ie-tile-label">{a.label}</span>
              <span className="ie-tile-gives">{a.desc}</span>
              <span className="ie-tile-tunes">на ТВ: {a.tv}</span>
            </button>
          ))}
        </div>
      </Field>
      <Field label={`Длительность: ${dur} мс`} hint="Один цикл анимации. Быстрее 500 мс — беспокойно, дольше 2500 мс — почти незаметно.">
        <input
          type="range" className="ie-range" min={ANIM_DURATION_MIN} max={ANIM_DURATION_MAX} step={ANIM_DURATION_STEP} value={dur}
          onChange={e => setCfg('duration', parseInt(e.target.value, 10))}
        />
        <div className="ie-inline">
          {[600, 1200, 1800, 2400].map(ms => (
            <button key={ms} type="button" className={cs('ie-mini', dur === ms && 'ie-mini--on')} onClick={() => setCfg('duration', ms)}>{ms}</button>
          ))}
        </div>
      </Field>
      <ColorField label="Цвет" hint="Рамка и свечение плитки; на ТВ не используется" value={cfg.color || '#22d3ee'} onChange={v => setCfg('color', v)} palette={COLOR_PALETTE} />
    </>
  );
}

function ThemeForm({ cfg, setCfg, setCfgEffect, setImageCfg, modules }: FormProps & {
  setCfgEffect: (key: string, value: any) => void;
  setImageCfg: (key: string, url: string) => void;
  modules: any[];
}) {
  const [bgMode, setBgMode] = useState<'color' | 'image'>(cfg.bgImage ? 'image' : 'color');
  const radius = typeof cfg.radius === 'number' ? cfg.radius : 14;
  const fx = cfg.effects || {};
  return (
    <>
      <Field
        label="Применяется"
        hint="«Везде» — общий слот темы. «Только в игре» — отдельный слот для этой игры: у игрока может быть две темы сразу."
      >
        <select className="ie-select" value={cfg.appliesTo || 'global'} onChange={e => setCfg('appliesTo', e.target.value)}>
          <option value="global">Везде — весь телефон</option>
          {modules.map((m: any) => <option key={m.id} value={m.id}>Только в игре: {m.name}{m.id === 'chess' || m.id === 'checkers' ? ' (с раскраской доски)' : ''}</option>)}
        </select>
      </Field>

      <div className="ie-row2">
        <ColorField label="Акцент" hint="Кнопки, переключатели, активные пункты" value={cfg.accent || PLAYER_THEME_DEFAULTS.accent} onChange={v => setCfg('accent', v)} palette={COLOR_PALETTE} />
        <ColorField label="Градиент" hint="Вторая краска: шапка и кнопки" value={cfg.gradient || PLAYER_THEME_DEFAULTS.gradient} onChange={v => setCfg('gradient', v)} palette={COLOR_PALETTE} />
      </div>

      <Field label="Фон экрана">
        <Segmented value={bgMode} onChange={setBgMode} options={[{ value: 'color', label: 'Цвет' }, { value: 'image', label: 'Картинка' }]} />
        <div style={{ marginTop: 12 }}>
          {bgMode === 'color' ? (
            <ColorField value={cfg.bg || PLAYER_THEME_DEFAULTS.bg} onChange={v => setCfg('bg', v)} palette={THEME_NEUTRALS} hideLabel />
          ) : (
            <>
              <ImageUpload value={cfg.bgImage} onChange={url => setImageCfg('bgImage', url)} onClear={() => setCfg('bgImage', '')} wide />
              <Field label="Затемнение картинки" hint="Цвет-подложка поверх фона, чтобы текст читался. Можно с прозрачностью." style={{ marginTop: 12 }}>
                <input className="ie-input ie-input--mono" value={cfg.bgOverlay || 'rgba(0,0,0,0.35)'} spellCheck={false} onChange={e => setCfg('bgOverlay', e.target.value)} />
              </Field>
            </>
          )}
        </div>
      </Field>

      <div className="ie-row3">
        <ColorField label="Цвет текста" value={cfg.textColor || PLAYER_THEME_DEFAULTS.textColor} onChange={v => setCfg('textColor', v)} palette={THEME_NEUTRALS} />
        <ColorField label="Карточка" hint="Фон карточек" value={cfg.cardBg || PLAYER_THEME_DEFAULTS.cardBg} onChange={v => setCfg('cardBg', v)} palette={THEME_NEUTRALS} />
        <ColorField label="Рамка карточки" value={cfg.cardBorder || PLAYER_THEME_DEFAULTS.cardBorder} onChange={v => setCfg('cardBorder', v)} palette={THEME_NEUTRALS} />
      </div>

      <div className="ie-row2" style={{ alignItems: 'end' }}>
        <ColorField
          label="Нижняя навигация" hint="Можно с прозрачностью: rgba(…)"
          value={cfg.navBg || PLAYER_THEME_DEFAULTS.navBg} onChange={v => setCfg('navBg', v)} palette={THEME_NEUTRALS}
        />
        <Field label={`Радиус углов: ${radius} px`} hint="Скругление карточек и кнопок">
          <input type="range" className="ie-range" min={RADIUS_MIN} max={RADIUS_MAX} step={1} value={radius} onChange={e => setCfg('radius', parseInt(e.target.value, 10))} />
        </Field>
      </div>

      <Field label="Шрифт" hint="CSS-семейство. Пусто — стандартный шрифт телефона.">
        <input className="ie-input" value={cfg.font || ''} placeholder="Georgia, serif или system-ui" spellCheck={false} onChange={e => setCfg('font', e.target.value)} />
      </Field>

      {/* В «ауле» доски нет — секция раскраски доски не нужна */}
      {cfg.appliesTo !== 'mountain_aul' && (
      <Field
        label={cfg.appliesTo === 'checkers' ? '◉ Шашечная доска' : '♞ Шахматная доска'}
        hint={cfg.appliesTo === 'checkers'
          ? 'Светлые и тёмные клетки шашечной доски в партии (игра идёт по тёмным полям). Подсветка ходов — цветом акцента.'
          : cfg.appliesTo === 'chess'
            ? 'Светлые и тёмные клетки доски в партии. Фигуры с контуром читаются на любом цвете; подсветка ходов — цветом акцента.'
            : 'Цвета клеток доски на телефоне — для шахмат и шашек. Действуют и в общей теме, пока у игрока нет отдельной темы для этой игры.'}
      >
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {BOARD_PRESETS.map(p => {
            const b = boardOf(cfg);
            const on = b.light === p.light && b.dark === p.dark;
            return (
              <button key={p.id} type="button" title={p.name} aria-label={`Доска: ${p.name}`} aria-pressed={on}
                onClick={() => setCfg('board', { light: p.light, dark: p.dark })}
                style={{
                  display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, padding: 6, cursor: 'pointer',
                  borderRadius: 12, background: 'var(--surface)', border: on ? '2px solid var(--accent)' : '2px solid var(--border)',
                  boxShadow: on ? 'var(--glow)' : 'none', color: 'var(--text)', fontSize: 11, fontWeight: 700,
                }}>
                <span style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 12px)', gridTemplateRows: 'repeat(4, 12px)', borderRadius: 4, overflow: 'hidden', border: '1px solid rgba(0,0,0,0.3)' }}>
                  {Array.from({ length: 16 }, (_, i) => (
                    <span key={i} style={{ background: ((i % 4) + Math.floor(i / 4)) % 2 ? p.light : p.dark }} />
                  ))}
                </span>
                {p.name}
              </button>
            );
          })}
        </div>
        <div className="ie-row2" style={{ marginTop: 12 }}>
          <ColorField label="Светлые клетки" value={boardOf(cfg).light} onChange={v => setCfg('board', { ...boardOf(cfg), light: v })} palette={BOARD_PRESETS.map(p => p.light)} />
          <ColorField label="Тёмные клетки" value={boardOf(cfg).dark} onChange={v => setCfg('board', { ...boardOf(cfg), dark: v })} palette={BOARD_PRESETS.map(p => p.dark)} />
        </div>
        <button type="button" className="ie-mini" style={{ marginTop: 8, cursor: 'pointer' }}
          onClick={() => setCfg('board', { ...BOARD_DEFAULTS })}>Сбросить доску</button>
      </Field>
      )}

      <GlassThemeSection cfg={cfg} setCfg={setCfg} setCfgEffect={setCfgEffect} />

      <Field label="Эффекты" hint="Зарезервировано: клиент сохраняет флаг, но пока не отрисовывает его.">
        <Toggle checked={!!fx.neonGlow} onChange={v => setCfgEffect('neonGlow', v)} label="Неоновое свечение шапки" />
      </Field>
    </>
  );
}

/** «Жидкое стекло» темы телефона: прозрачные карточки и навигация с преломлением, бликом и рябью.
 *  Пишется в previewConfig.glass; флаг effects.glassmorphism дублирует включение (справочно). */
function GlassThemeSection({ cfg, setCfg, setCfgEffect }: { cfg: Record<string, any>; setCfg: (k: string, v: any) => void; setCfgEffect: (k: string, v: any) => void }) {
  const glass = resolveGlass(cfg.glass ?? {}, GLASS_DEFAULTS);
  return (
    <Field label="Жидкое стекло" hint="Карточки, нижняя навигация и окна игрока становятся стеклом: фон за ними размыляется и преломляется у кромки, блик медленно плывёт. Перекрывает общую настройку из «Настройках» для этой темы.">
      <GlassControls compact profile="play" value={glass} onChange={g => { setCfg('glass', g); setCfgEffect('glassmorphism', g.enabled); }} />
    </Field>
  );
}

function KeyForm({ color, setColor, soulbound, setSoulbound, cases, initialId, retry }: {
  color: string; setColor: (c: string) => void;
  soulbound: boolean; setSoulbound: (v: boolean) => void;
  cases: { status: 'idle' | 'loading' | 'ok' | 'error'; list: any[]; error: string };
  initialId: number | null;
  retry: () => void;
}) {
  const used = initialId ? cases.list.filter(c => String(c.keyItemId) === String(initialId)) : [];
  return (
    <>
      <div className="ie-note" style={{ marginBottom: 16 }}>
        🔑 Ключ открывает кейс. Привязка ключа к кейсу делается в разделе «Кейсы» — здесь задаётся только внешний вид.
      </div>
      <ColorField
        label="Цвет ключа"
        hint="Таким цветом игроки увидят ключ. При создании кейса цвет ключа автоматически подтягивается к цвету кейса."
        value={color} onChange={setColor} palette={COLOR_PALETTE}
      />
      <Field label="Кейсы, которые используют этот ключ" hint={initialId ? undefined : 'Новый ключ появится в списке ключей при создании кейса.'}>
        {cases.status === 'loading' && <div className="ie-status ie-status--muted">Загружаем кейсы…</div>}
        {cases.status === 'error' && (
          <div className="ie-status ie-status--bad">
            Не удалось загрузить кейсы: {cases.error} <button type="button" className="ie-mini" onClick={retry}>Повторить</button>
          </div>
        )}
        {cases.status === 'ok' && used.length === 0 && (
          <div className="ie-status ie-status--muted">
            {cases.list.length === 0 ? 'В системе пока нет ни одного кейса' : 'Этот ключ ещё не привязан ни к одному кейсу'}
          </div>
        )}
        {used.length > 0 && (
          <div className="ie-picks">
            {used.map(c => (
              <div key={c.id} className="ie-pick ie-pick--case">
                <span>{c.kind === 'lottery' ? '🎟' : '📦'} <b>{c.name}</b></span>
                <code className="ie-code">{c.code}</code>
                {c.archivedAt ? <span className="ie-tag ie-tag--muted">архив</span> : c.active === false ? <span className="ie-tag ie-tag--muted">выкл</span> : null}
              </div>
            ))}
          </div>
        )}
      </Field>
      <Toggle
        checked={soulbound} onChange={setSoulbound}
        label="Нельзя продать (soulbound)" sub="Ключи обычно привязаны к игроку — дубликат нельзя продать или передать"
      />
    </>
  );
}

function OtherForm({ cfg, setCfg, setImageCfg }: FormProps & { setImageCfg: (key: string, url: string) => void }) {
  return (
    <>
      <div className="ie-note" style={{ marginBottom: 16 }}>
        Для нестандартных предметов без специальных полей. Игрок видит иконку 📦; эмодзи и картинка ниже — по желанию,
        они сохраняются в previewConfig для будущих типов.
      </div>
      <Field label="Эмодзи" hint="Необязательно">
        <div className="ie-emoji-grid ie-emoji-grid--6">
          {AVATAR_POPULAR.map(e => (
            <button key={e} type="button" className={cs('ie-emoji', cfg.emoji === e && 'ie-emoji--on')} onClick={() => setCfg('emoji', cfg.emoji === e ? '' : e)} aria-label={e} aria-pressed={cfg.emoji === e}>{e}</button>
          ))}
        </div>
        <input
          className="ie-input ie-input--emoji" style={{ width: 110, textAlign: 'center', marginTop: 12, display: 'block' }}
          value={cfg.emoji || ''} maxLength={8} placeholder="свой 🎄" aria-label="Свой эмодзи"
          onChange={e => setCfg('emoji', e.target.value)}
        />
      </Field>
      <Field label="Картинка" hint={`Необязательно. ${UPLOAD_HINT}.`}>
        <ImageUpload value={cfg.url} onChange={url => setImageCfg('url', url)} onClear={() => setCfg('url', '')} />
      </Field>
    </>
  );
}

// ============ БЛОК «ПРОВЕРКА» ============

function CheckBlock({ checks, go }: { checks: { errors: Check[]; warnings: Check[] }; go: (a: Area) => void }) {
  const AREA_LABEL: Record<Area, string> = { 0: 'шаг 1', 1: 'шаг 2', 2: 'этот шаг', adv: 'расширенные настройки' };
  return (
    <div className="ie-subcard" style={{ marginTop: 8 }}>
      <div className="ie-subtitle" style={{ marginBottom: 10 }}>Проверка</div>
      {checks.errors.length === 0 && checks.warnings.length === 0 && (
        <div className="ie-status ie-status--ok">Всё в порядке — можно сохранять</div>
      )}
      {checks.errors.map((c, i) => (
        <div key={`e${i}`} className="ie-check ie-check--err">
          <span style={{ flex: 1 }}>✖ {c.text}</span>
          {c.area !== 2 && <button type="button" className="ie-mini" onClick={() => go(c.area)}>к {AREA_LABEL[c.area]}</button>}
        </div>
      ))}
      {checks.warnings.map((c, i) => (
        <div key={`w${i}`} className="ie-check ie-check--warn">
          <span style={{ flex: 1 }}>⚠ {c.text}</span>
          {c.area !== 2 && <button type="button" className="ie-mini" onClick={() => go(c.area)}>к {AREA_LABEL[c.area]}</button>}
        </div>
      ))}
    </div>
  );
}

// ============ ОБЩИЕ ЭЛЕМЕНТЫ ФОРМЫ ============

function Section({ title, hint, action, children }: { title: string; hint?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <div className="ie-card">
      <div className="ie-section-head">
        <div style={{ minWidth: 0 }}>
          <div className="ie-section-title">{title}</div>
          {hint && <div className="ie-subtitle" style={{ marginTop: 4 }}>{hint}</div>}
        </div>
        {action}
      </div>
      {children}
    </div>
  );
}

function Field({ label, hint, error, required, hideLabel, style, children }: {
  label?: string; hint?: ReactNode; error?: string; required?: boolean; hideLabel?: boolean; style?: CSSProperties; children: ReactNode;
}) {
  return (
    <div style={{ marginBottom: 20, ...style }}>
      {!hideLabel && (
        <div className="ie-label">
          {label}{required && <span className="ie-req" title="Обязательное поле"> *</span>}
        </div>
      )}
      {children}
      {error && <div className="ie-status ie-status--bad" style={{ marginTop: 6 }}>{error}</div>}
      {hint && !error && <div className="ie-hint">{hint}</div>}
    </div>
  );
}

/** Переключатель-свитч со связанным текстом */
function Toggle({ checked, onChange, label, sub }: { checked: boolean; onChange: (v: boolean) => void; label: string; sub?: string }) {
  return (
    <label className="ie-toggle">
      <input type="checkbox" className="ie-toggle-input" checked={checked} onChange={e => onChange(e.target.checked)} />
      <span className="ie-switch" aria-hidden="true" />
      <span style={{ minWidth: 0 }}>
        <span className="ie-toggle-text">{label}</span>
        {sub && <span className="ie-toggle-sub">{sub}</span>}
      </span>
    </label>
  );
}

function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: Array<{ value: T; label: string }> }) {
  return (
    <div className="ie-seg" role="radiogroup">
      {options.map(o => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} className={value === o.value ? 'on' : undefined} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Палитра из 12 цветов + произвольный hex или любое CSS-значение */
function ColorField({ label, value, onChange, palette, hint, hideLabel }: {
  label?: string; value: string; onChange: (v: string) => void; palette: string[]; hint?: ReactNode; hideLabel?: boolean;
}) {
  const custom = !palette.includes(value.toLowerCase());
  // input[type=color] принимает только hex в нижнем регистре; прочие CSS-значения показываем чёрным
  const hexValue = isHexColor(value) ? value.toLowerCase() : toHexInput(value);
  return (
    <Field label={label} hint={hint} hideLabel={hideLabel}>
      <div className="ie-inline">
        <input
          type="color" className="ie-colorbox" value={hexValue}
          aria-label={label ? `Цвет: ${label}` : 'Цвет'} onChange={e => onChange(e.target.value)}
        />
        <input
          className="ie-input ie-input--mono" style={{ flex: 1, minWidth: 0 }} value={value} spellCheck={false}
          placeholder="#facc15, rgb(…) или var(--x)" aria-label={label ? `Значение цвета: ${label}` : 'Значение цвета'}
          onChange={e => onChange(e.target.value.trim())}
        />
      </div>
      <div className="ie-swatches">
        {palette.map(c => (
          <button
            key={c} type="button" className={cs('ie-swatch', value.toLowerCase() === c.toLowerCase() && 'ie-swatch--on')}
            title={c} aria-label={c} aria-pressed={value.toLowerCase() === c.toLowerCase()}
            onClick={() => onChange(c)}
          >
            <span className="ie-swatch-dot" style={{ background: c }} />
          </button>
        ))}
        {custom && value && <span className="ie-tag ie-tag--muted">свой цвет</span>}
      </div>
    </Field>
  );
}

/** Загрузка картинки через /api/admin/uploads: превью-миниатюра, выбор файла, убрать */
function ImageUpload({ value, onChange, onClear, wide }: { value?: string | null; onChange: (url: string) => void; onClear: () => void; wide?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const url = value ? assetUrl(value) : null;

  async function onFile(file?: File | null) {
    if (!file) return;
    setBusy(true); setErr('');
    try {
      onChange(await uploadFile(file));
    } catch (e: any) {
      setErr(e.message || 'Ошибка загрузки');
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  return (
    <div>
      {url && (
        <div className="ie-thumb" style={wide ? { height: 120 } : undefined}>
          <img src={url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        </div>
      )}
      <div className="ie-inline" style={{ marginTop: url ? 10 : 0, flexWrap: 'wrap' }}>
        <button type="button" className="ie-btn ie-btn--sm" disabled={busy} onClick={() => inputRef.current?.click()}>
          {busy ? 'Загружаем…' : url ? 'Заменить' : 'Загрузить'}
        </button>
        {url && <button type="button" className="ie-btn ie-btn--sm ie-btn--ghost" disabled={busy} onClick={onClear}>Убрать</button>}
        <span className="ie-hint" style={{ margin: 0 }}>{UPLOAD_HINT}</span>
      </div>
      <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" style={{ display: 'none' }} onChange={e => onFile(e.target.files?.[0])} />
      {value && <div className="ie-hint ie-hint--mono" style={{ overflowWrap: 'anywhere' }}>{value}</div>}
      {err && <div className="ie-status ie-status--bad" style={{ marginTop: 6 }}>{err}</div>}
    </div>
  );
}

// ============ СТИЛИ (классы ie-*, цвета только через переменные темы) ============

const EDITOR_CSS = `
.ie-overlay { position: fixed; inset: 0; z-index: 80; display: flex; align-items: center; justify-content: center; padding: 24px;
  background: color-mix(in srgb, var(--bg-deep) 72%, transparent); backdrop-filter: blur(4px); color: var(--text); font-family: var(--font-body); }
/* Контейнеры с эмодзи: превью, сетки, иконки категорий */
.ie-stage, .ie-emoji, .ie-pick-emoji, .ie-tile-icon, .ie-tag, .ie-invcard-slot, .ie-phone { font-family: ${EMOJI_FONT}; }
.ie-panel { width: min(1280px, 100%); max-height: 100%; display: flex; flex-direction: column;
  background: var(--surface); border: 1px solid var(--border); border-radius: 16px; box-shadow: 0 24px 64px color-mix(in srgb, var(--bg-deep) 60%, transparent); overflow: hidden; }
.ie-head { display: flex; justify-content: space-between; align-items: center; gap: 16px; padding: 16px 20px 12px; }
.ie-title { font-family: var(--font-display); font-size: 20px; font-weight: 700; line-height: 1.2; }
.ie-subtitle { font-size: 12.5px; color: var(--text-muted); line-height: 1.4; }
.ie-tag { display: inline-flex; align-items: center; height: 32px; padding: 0 12px; border-radius: 999px; font-size: 12.5px; font-weight: 700; white-space: nowrap;
  background: color-mix(in srgb, var(--accent) 12%, transparent); color: var(--accent); }
.ie-tag--muted { background: var(--surface-2); color: var(--text-muted); font-weight: 600; }

.ie-steps { list-style: none; margin: 0; padding: 0 20px 12px; display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
.ie-step { width: 100%; display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 14px; border: 1.5px solid var(--border-soft);
  background: var(--surface-2); color: var(--text-muted); cursor: pointer; text-align: left; font-family: var(--font-body); transition: border-color .15s, background .15s; }
.ie-step:hover { border-color: var(--border-strong); color: var(--text); }
.ie-step--current { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 10%, var(--surface)); color: var(--text); }
.ie-step--warn { border-color: var(--warn); }
.ie-step--warn .ie-step-hint { color: var(--warn); white-space: normal; }
.ie-step--error { border-color: var(--danger); background: color-mix(in srgb, var(--danger) 8%, var(--surface)); color: var(--text); }
.ie-step-num { width: 26px; height: 26px; flex-shrink: 0; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center;
  font-size: 13px; font-weight: 700; background: var(--bg-deep); color: var(--text-muted); }
.ie-step--current .ie-step-num { background: var(--accent); color: var(--accent-text); }
.ie-step--error .ie-step-num { background: var(--danger); color: var(--on-accent); }
.ie-step-text { min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.ie-step-title { font-size: 14px; font-weight: 700; line-height: 1.2; }
.ie-step-hint { font-size: 11.5px; line-height: 1.3; color: var(--text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ie-step--error .ie-step-hint { color: var(--danger); white-space: normal; }

.ie-body { flex: 1; min-height: 0; overflow: auto; padding: 20px 20px 24px; scrollbar-width: thin; scrollbar-color: var(--border-strong) transparent; }
.ie-grid { display: grid; grid-template-columns: minmax(0, 1fr) 320px; gap: 24px; align-items: start; }
.ie-preview-col { position: sticky; top: 0; }

.ie-card { background: var(--surface); border: 1px solid var(--border-soft); border-radius: 16px; padding: 20px; }
.ie-subcard { background: var(--bg-deep); border: 1px solid var(--border-soft); border-radius: 14px; padding: 16px; }
.ie-section-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 20px; }
.ie-section-title { font-family: var(--font-display); font-size: 18px; font-weight: 700; line-height: 1.2; }
.ie-label { font-size: 13px; font-weight: 600; margin-bottom: 8px; color: var(--text); }
.ie-req { color: var(--danger); }
.ie-hint { font-size: 12.5px; color: var(--text-muted); line-height: 1.45; margin-top: 6px; }
.ie-hint--mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11.5px; }
.ie-note { padding: 12px 14px; border-radius: 14px; font-size: 13.5px; line-height: 1.5; background: color-mix(in srgb, var(--accent) 9%, transparent); border: 1px solid color-mix(in srgb, var(--accent) 25%, transparent); color: var(--text); }
.ie-row2 { display: grid; grid-template-columns: 1fr 1fr; gap: 0 16px; }
.ie-row3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 0 16px; }
.ie-inline { display: flex; align-items: center; gap: 8px; }
.ie-wrap { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.ie-counter { font-size: 12px; color: var(--text-muted); white-space: nowrap; }
.ie-code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; color: var(--accent); }
@media (max-width: 760px) { .ie-row2, .ie-row3 { grid-template-columns: 1fr; } }

/* Поля: фон, рамка, отступы и радиус задаёт оболочка (.content input/select/textarea с !important) —
   здесь только то, чего у оболочки нет */
.ie-input, .ie-select, .ie-textarea { width: 100%; min-height: 40px; font-family: var(--font-body); line-height: 1.4; outline: none; }
.ie-input--emoji { font-family: ${EMOJI_FONT}; }
.ie-textarea { height: auto; resize: vertical; }
.ie-input--mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
.ie-input::placeholder, .ie-textarea::placeholder { color: var(--text-muted); opacity: .7; }
.ie-input:disabled { opacity: .55; cursor: not-allowed; }
.ie-input[aria-invalid="true"], .ie-textarea[aria-invalid="true"] { box-shadow: 0 0 0 3px color-mix(in srgb, var(--danger) 22%, transparent) !important; }
.ie-select { appearance: auto; cursor: pointer; }
.ie-range { width: 100%; height: 28px; margin: 4px 0 8px; accent-color: var(--accent); cursor: pointer; }
.ie-colorbox { width: 44px; height: 40px; padding: 3px; flex-shrink: 0; background: var(--field); border: 1px solid var(--border); border-radius: 12px; cursor: pointer; }

.ie-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 40px; padding: 0 18px; font-size: 14px; font-weight: 700; font-family: var(--font-body);
  border-radius: 12px; border: 1px solid var(--border); background: var(--surface); color: var(--text); cursor: pointer; white-space: nowrap;
  transition: background .15s, border-color .15s, transform .08s; }
.ie-btn:hover { background: var(--surface-2); border-color: var(--border-strong); }
.ie-btn:active { transform: translateY(1px); }
.ie-btn:disabled { opacity: .55; cursor: not-allowed; transform: none; }
.ie-btn--primary { background: linear-gradient(90deg, var(--accent), var(--accent-soft)); border-color: transparent; color: var(--accent-text); box-shadow: 0 6px 18px color-mix(in srgb, var(--accent) 28%, transparent); }
.ie-btn--primary:hover { background: linear-gradient(90deg, var(--accent), var(--accent-soft)); border-color: transparent; filter: brightness(1.06); }
.ie-btn--ghost { background: transparent; border-color: var(--border); }
.ie-btn--sm { min-height: 32px; padding: 0 12px; font-size: 12.5px; border-radius: 10px; }
.ie-btn:focus-visible, .ie-tile:focus-visible, .ie-step:focus-visible, .ie-swatch:focus-visible, .ie-emoji:focus-visible, .ie-chip:focus-visible, .ie-mini:focus-visible, .ie-adv-head:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

.ie-tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 12px; }
.ie-tiles--anim { grid-template-columns: repeat(2, 1fr); }
.ie-tile { display: flex; flex-direction: column; gap: 6px; text-align: left; padding: 16px; border-radius: 16px; border: 1.5px solid var(--border); background: var(--surface); color: var(--text);
  cursor: pointer; font-family: var(--font-body); transition: border-color .15s, background .15s, box-shadow .15s; }
.ie-tile:hover { border-color: var(--border-strong); background: var(--surface-2); }
.ie-tile--on { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 10%, var(--surface)); box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 16%, transparent); }
.ie-tile-icon { font-size: 28px; line-height: 1; }
.ie-tile-label { font-size: 15px; font-weight: 700; line-height: 1.2; }
.ie-tile-gives { font-size: 12.5px; line-height: 1.4; color: var(--text-muted); }
.ie-tile-tunes { font-size: 11.5px; line-height: 1.3; color: var(--accent); margin-top: auto; }

.ie-emoji-grid { display: grid; gap: 4px; }
.ie-emoji-grid--6 { grid-template-columns: repeat(auto-fill, 44px); }
.ie-emoji-grid--8 { grid-template-columns: repeat(auto-fill, 44px); }
.ie-emoji { width: 44px; height: 44px; font-size: 26px; border-radius: 12px; border: 1px solid transparent; background: transparent; cursor: pointer;
  display: inline-flex; align-items: center; justify-content: center; position: relative; line-height: 1; transition: background .12s, border-color .12s; }
.ie-emoji:hover { background: var(--surface-2); border-color: var(--border); }
.ie-emoji--on { background: color-mix(in srgb, var(--accent) 16%, transparent); border-color: var(--accent); }
.ie-emoji:disabled { opacity: .3; cursor: not-allowed; }
.ie-emoji--free::after { content: ''; position: absolute; top: 5px; right: 5px; width: 7px; height: 7px; border-radius: 50%; background: var(--ok); box-shadow: 0 0 0 1.5px var(--surface); }

.ie-picks { display: flex; flex-wrap: wrap; gap: 8px; }
.ie-pick { display: inline-flex; align-items: center; gap: 6px; padding: 6px 6px 6px 8px; border-radius: 12px; background: var(--bg-deep); border: 1px solid var(--border); }
.ie-pick--case { padding: 8px 10px; font-size: 13px; }
.ie-pick-emoji { font-size: 24px; line-height: 1; }
.ie-pick-num { font-size: 11px; font-weight: 700; color: var(--accent); }
.ie-pick-btns { display: inline-flex; gap: 2px; }
.ie-mini { min-width: 26px; height: 26px; padding: 0 7px; border-radius: 8px; border: 1px solid var(--border); background: var(--surface); color: var(--text); font-size: 12px; font-weight: 700; cursor: pointer; white-space: nowrap; }
.ie-mini:hover { background: var(--surface-2); border-color: var(--border-strong); }
.ie-mini:disabled { opacity: .35; cursor: not-allowed; }
.ie-mini--on { border-color: var(--accent); color: var(--accent); }
.ie-mini--x:hover { border-color: var(--danger); color: var(--danger); }

.ie-chip { display: inline-flex; align-items: center; gap: 8px; min-height: 40px; padding: 0 14px; border-radius: 12px; border: 1.5px solid var(--border); background: var(--surface); color: var(--text);
  font-size: 14px; font-weight: 700; font-family: var(--font-body); cursor: pointer; transition: border-color .15s, background .15s; }
.ie-chip:hover { border-color: var(--border-strong); background: var(--surface-2); }
.ie-chip.on { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 10%, var(--surface)); }
.ie-chip-dot { width: 12px; height: 12px; border-radius: 50%; flex-shrink: 0; }
.ie-chip--add { color: var(--violet); border-color: color-mix(in srgb, var(--violet) 45%, transparent); font-weight: 600; }

.ie-swatches { display: grid; grid-template-columns: repeat(6, 30px); gap: 10px 8px; align-items: center; justify-content: start; margin-top: 10px; }
.ie-swatch { width: 30px; height: 30px; padding: 0; border: none; background: transparent; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; }
.ie-swatch-dot { display: block; width: 24px; height: 24px; border-radius: 50%; border: 2px solid var(--surface); box-shadow: 0 0 0 1px var(--border-strong); transition: transform .1s, box-shadow .1s; }
.ie-swatch:hover .ie-swatch-dot { transform: scale(1.12); }
.ie-swatch--on .ie-swatch-dot { box-shadow: 0 0 0 2px var(--accent); transform: scale(1.12); }
.ie-swatches .ie-tag { grid-column: 1 / -1; justify-self: start; }

.ie-seg { display: inline-flex; padding: 4px; gap: 2px; background: var(--bg-deep); border: 1px solid var(--border); border-radius: 12px; }
.ie-seg button { min-height: 32px; padding: 0 14px; border: none; border-radius: 9px; background: transparent; color: var(--text-muted); font-size: 13px; font-weight: 600; font-family: var(--font-body); cursor: pointer; transition: background .15s, color .15s; }
.ie-seg button:hover { color: var(--text); }
.ie-seg button.on { background: var(--accent); color: var(--accent-text); }

.ie-toggle { display: flex; align-items: center; gap: 12px; padding: 6px 0; cursor: pointer; }
.ie-toggle + .ie-toggle { border-top: 1px solid var(--border-soft); }
.ie-toggle-input { position: absolute; opacity: 0; width: 1px; height: 1px; }
.ie-switch { position: relative; width: 44px; height: 24px; flex-shrink: 0; border-radius: 999px; border: 1px solid var(--border-strong); background: var(--surface-2); transition: background .15s, border-color .15s; }
.ie-switch::after { content: ''; position: absolute; top: 2px; left: 2px; width: 18px; height: 18px; border-radius: 50%; background: var(--text-muted); transition: transform .15s, background .15s; }
.ie-toggle-input:checked + .ie-switch { background: var(--accent); border-color: var(--accent); }
.ie-toggle-input:checked + .ie-switch::after { transform: translateX(20px); background: var(--accent-text); }
.ie-toggle-input:focus-visible + .ie-switch { outline: 2px solid var(--accent); outline-offset: 2px; }
.ie-toggle-text { display: block; font-size: 14.5px; font-weight: 600; color: var(--text); line-height: 1.3; }
.ie-toggle-sub { display: block; font-size: 12.5px; color: var(--text-muted); line-height: 1.4; margin-top: 1px; }

.ie-status { font-size: 13px; line-height: 1.4; }
.ie-status--ok { color: var(--ok); }
.ie-status--bad { color: var(--danger); }
.ie-status--warn { color: var(--warn); }
.ie-status--muted { color: var(--text-muted); }
.ie-check { display: flex; align-items: center; gap: 8px; font-size: 13px; line-height: 1.45; padding: 6px 0; }
.ie-check + .ie-check { border-top: 1px solid var(--border-soft); }
.ie-check--err { color: var(--danger); }
.ie-check--warn { color: var(--warn); }
.ie-thumb { width: 100%; height: 96px; border-radius: 14px; overflow: hidden; border: 1px solid var(--border); background: var(--bg-deep); }

.ie-adv { padding: 0; overflow: hidden; transition: background .15s, border-color .15s; }
.ie-adv--closed:hover { background: var(--surface-2); }
.ie-adv--error { border-color: var(--danger); }
.ie-adv-head { width: 100%; display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 16px 20px; background: transparent; border: none; color: var(--text); text-align: left; cursor: pointer; font-family: var(--font-body); }
.ie-adv-head > span:first-child { display: flex; flex-direction: column; gap: 2px; }
.ie-adv-sub { font-size: 12.5px; color: var(--text-muted); }
.ie-adv--error .ie-adv-sub { color: var(--danger); }
.ie-adv-chev { font-size: 18px; color: var(--text-muted); transition: transform .15s; }
.ie-adv > div:last-child { padding: 0 20px 20px; }

.ie-foot { display: flex; align-items: center; gap: 16px; padding: 14px 20px; border-top: 1px solid var(--border-soft); background: var(--surface); }
.ie-foot-status { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }

.ie-preview-caption { font-size: 12px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: var(--text-muted); margin-bottom: 10px; }
.ie-stage { display: flex; justify-content: center; padding: 16px; border-radius: 16px; background: radial-gradient(circle at 50% 20%, var(--surface-2), var(--bg-deep)); border: 1px solid var(--border); }
.ie-stage span { line-height: 1; }
.ie-screen { width: 100%; display: flex; flex-direction: column; align-items: center; gap: 14px; padding: 14px; border-radius: 14px; }
.ie-context { display: flex; align-items: center; gap: 10px; }
.ie-context--col { flex-direction: column; gap: 4px; }
.ie-invcard { width: 150px; padding: 14px 10px 12px; box-sizing: border-box; border-radius: 16px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 6px; overflow: hidden; }
.ie-invcard-name { font-size: 14px; font-weight: 600; line-height: 1.25; min-height: 35px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.ie-invcard-rarity { font-size: 10.5px; letter-spacing: .8px; text-transform: uppercase; font-weight: 700; }
.ie-invcard-slot { font-size: 11px; opacity: .7; }
.ie-tv-card { display: flex; align-items: center; gap: 10px; width: 100%; padding: 10px 12px; border-radius: 14px; box-sizing: border-box; }
.ie-tv-avatar { width: 30px; height: 30px; flex-shrink: 0; border-radius: 50%; border: 1.5px solid; display: inline-flex; align-items: center; justify-content: center; font-size: 15px; }
.ie-tv-name { display: block; font-size: 12.5px; font-weight: 800; line-height: 1.15; }
.ie-tv-title { display: block; font-size: 9.5px; }
.ie-preview-note { font-size: 12.5px; color: var(--text-muted); line-height: 1.45; margin-top: 10px; }

/* Рамка «готовности» на ТВ — копия tv-ready-pulse из clients/tv/src/tvAnims.ts */
@keyframes ieTvPulse { 0%,100% { box-shadow: 0 0 0 1px rgba(74,222,128,.35); } 50% { box-shadow: 0 0 0 3px rgba(74,222,128,.6); } }
@keyframes ieTvJump { 0%,100% { transform: translateY(0); } 40% { transform: translateY(-8px) scale(1.04); } 60% { transform: translateY(-5px); } }
@keyframes ieTvSpin { 0% { transform: rotate(0); } 100% { transform: rotate(360deg); } }

/* Рамка телефона (тема): ширина задаётся классом, чтобы уменьшить её в узкой панели */
.ie-phone { width: 100%; max-width: 204px; aspect-ratio: 9 / 16; padding: 5px;
  background: var(--surface-2); border: 1px solid var(--border); border-radius: 30px; }

/* Узкая панель (< 900 px): одна колонка, превью сверху, но компактное — не закрывает форму */
@media (max-width: 940px) {
  .ie-overlay { padding: 12px; }
  .ie-head { padding: 12px 16px 8px; }
  .ie-steps { grid-template-columns: repeat(3, 1fr); padding: 0 16px 10px; gap: 6px; }
  .ie-step { padding: 8px 10px; gap: 8px; }
  .ie-step-hint { display: none; }
  .ie-step--error .ie-step-hint { display: block; white-space: normal; }
  .ie-grid { grid-template-columns: 1fr; gap: 20px; }
  .ie-preview-col { position: static; order: -1; }
  .ie-preview-caption { margin-bottom: 8px; }
  .ie-stage { padding: 12px; }
  .ie-screen { flex-direction: row; justify-content: center; gap: 16px; padding: 10px 12px; }
  .ie-context, .ie-context--col { gap: 8px; }
  .ie-tv-card { width: auto; min-width: 170px; }
  .ie-phone { max-width: 132px; border-radius: 22px; }
  .ie-preview-note { display: none; }
  .ie-body { padding: 16px 16px 20px; }
  .ie-foot { flex-wrap: wrap; }
}
@media (prefers-reduced-motion: reduce) { .ie-btn, .ie-tile, .ie-step, .ie-swatch, .ie-switch, .ie-switch::after, .ie-adv-chev { transition: none; } }
`;
