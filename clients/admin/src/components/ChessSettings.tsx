import type { CSSProperties } from 'react';

// ============================================================
//  НАСТРОЙКИ ШАМАТОВ В АДМИНКЕ — общая форма для комнаты (RoomsTab)
//  и для турнира (TournamentsTab). Ключи — плоские, как в контракте
//  agent-ctx/3-chess-contract.md §1: baseMinutes, incrementSeconds,
//  variant, whiteUserId, tiebreak, armageddon. Цвета — только через
//  CSS-переменные темы (светлая «день» / тёмная «вечер»).
// ============================================================

/** Партии один на один (шахматы, шашки): одна и та же форма настроек — контроль, цвет белых, тай-брейк */
export type DuelGame = 'chess' | 'checkers';
export const isDuelModule = (id: string | null | undefined): boolean => id === 'chess' || id === 'checkers';
export const DUEL_GAME_META: Record<DuelGame, { name: string; icon: string; variantLabel: (s: ChessSettings) => string }> = {
  chess: { name: 'Шахматы', icon: '♞', variantLabel: s => (s.variant === '960' ? 'Шахматы-960' : 'классические шахматы') },
  checkers: { name: 'Шашки', icon: '◉', variantLabel: () => 'русские шашки' },
};

export interface ChessArmageddon { whiteMinutes: number; blackMinutes: number }

export interface ChessSettings {
  baseMinutes: number;
  incrementSeconds: number;
  variant: 'standard' | '960';
  whiteUserId: number | null;
  tiebreak: boolean;
  armageddon: ChessArmageddon;
}

export const CHESS_DEFAULTS: ChessSettings = {
  baseMinutes: 10,
  incrementSeconds: 5,
  variant: 'standard',
  whiteUserId: null,
  tiebreak: false,
  armageddon: { whiteMinutes: 3, blackMinutes: 2 },
};

export const CHESS_TIME_PRESETS: Array<{ id: string; name: string; baseMinutes: number; incrementSeconds: number; hint: string }> = [
  { id: 'bullet', name: 'Пуля 1+0', baseMinutes: 1, incrementSeconds: 0, hint: 'Одна минута, без добавки — самая быстрая игра' },
  { id: 'blitz', name: 'Блиц 3+2', baseMinutes: 3, incrementSeconds: 2, hint: 'Три минуты и 2 секунды за каждый ход' },
  { id: 'rapid10', name: 'Рапид 10+5', baseMinutes: 10, incrementSeconds: 5, hint: 'Десять минут и 5 секунд за ход — по умолчанию' },
  { id: 'rapid15', name: 'Рапид 15+10', baseMinutes: 15, incrementSeconds: 10, hint: 'Пятнадцать минут и 10 секунд за ход' },
  { id: 'classical', name: 'Классика 30+0', baseMinutes: 30, incrementSeconds: 0, hint: 'Полчаса на партию, без добавки' },
  { id: 'noclock', name: 'Без часов', baseMinutes: 0, incrementSeconds: 0, hint: 'Товарищеская партия — время не учитывается' },
];

/** Настройки шахмат из произвольного объекта (настройки комнаты/турнира) с значениями по умолчанию */
export function chessSettingsFrom(raw: any): ChessSettings {
  const s = raw || {};
  const num = (x: any, d: number) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : d);
  const arm = s.armageddon && typeof s.armageddon === 'object' ? s.armageddon : {};
  return {
    baseMinutes: num(s.baseMinutes, CHESS_DEFAULTS.baseMinutes),
    incrementSeconds: num(s.incrementSeconds, CHESS_DEFAULTS.incrementSeconds),
    variant: s.variant === '960' ? '960' : 'standard',
    whiteUserId: typeof s.whiteUserId === 'number' ? s.whiteUserId : null,
    tiebreak: s.tiebreak === true,
    armageddon: {
      whiteMinutes: num(arm.whiteMinutes, CHESS_DEFAULTS.armageddon.whiteMinutes),
      blackMinutes: num(arm.blackMinutes, CHESS_DEFAULTS.armageddon.blackMinutes),
    },
  };
}

/** «10+5», «3+2», «Без часов» */
export function formatTimeControl(baseMinutes: number | null | undefined, incrementSeconds: number | null | undefined): string {
  const b = Number(baseMinutes) || 0;
  const i = Number(incrementSeconds) || 0;
  if (!b && !i) return 'Без часов';
  return `${b}+${i}`;
}

/** Название контроля: пуля / блиц / рапид / классика */
export function timeControlKind(baseMinutes: number, incrementSeconds: number): string {
  const total = (Number(baseMinutes) || 0) * 60 + (Number(incrementSeconds) || 0) * 40;
  if (!total) return 'без часов';
  if (total < 180) return 'пуля';
  if (total < 480) return 'блиц';
  if (total < 1500) return 'рапид';
  return 'классика';
}

/** Строка для списка комнат: «10+5 · 960» */
export function chessRoomLabel(settings: any): string {
  const s = chessSettingsFrom(settings);
  return [formatTimeControl(s.baseMinutes, s.incrementSeconds), s.variant === '960' ? '960' : null, s.tiebreak ? 'тай-брейк' : null]
    .filter(Boolean).join(' · ');
}

// ─── Поля формы ────────────────────────────────────────────────────────────

type Set = (k: string, v: any) => void;

const inputStyle: CSSProperties = {
  width: '100%', padding: 8, fontSize: 14, background: 'var(--field)', color: 'var(--text)',
  border: '1px solid var(--border)', borderRadius: 8, outline: 'none',
};
const labelStyle: CSSProperties = { display: 'block', fontSize: 12, opacity: 0.7, marginBottom: 4 };
const hintStyle: CSSProperties = { fontSize: 12, opacity: 0.6, marginTop: 2, lineHeight: 1.45 };

function NumField({ label, value, min, max, step, onChange, hint }: {
  label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; hint?: string;
}) {
  return (
    <div>
      <label style={labelStyle}>{label}</label>
      <input type="number" min={min} max={max} step={step || 1} value={value}
        onChange={e => {
          const n = parseFloat(e.target.value);
          onChange(Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : min);
        }}
        style={inputStyle} />
      {hint && <div style={hintStyle}>{hint}</div>}
    </div>
  );
}

function BoolField({ label, hint, checked, onChange, disabled }: {
  label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean;
}) {
  return (
    <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10, cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.55 : 1 }}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)}
        style={{ marginTop: 3, width: 16, height: 16, cursor: disabled ? 'not-allowed' : 'pointer', accentColor: 'var(--accent)' }} />
      <span>
        <span style={{ fontSize: 14, fontWeight: 600 }}>{label}</span>
        {hint && <span style={{ display: 'block', fontSize: 12, opacity: 0.6, marginTop: 2, lineHeight: 1.4 }}>{hint}</span>}
      </span>
    </label>
  );
}

/** Пилюля-переключатель (пресет контроля, вариант) */
export function ChipButton({ active, onClick, children, title }: {
  active: boolean; onClick: () => void; children: any; title?: string;
}) {
  return (
    <button className="lg lg--quiet" type="button" onClick={onClick} title={title} aria-pressed={active} style={{
      padding: '7px 12px', fontSize: 13, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap',
      borderRadius: 999,
      background: active ? 'var(--accent)' : 'var(--surface)',
      color: active ? 'var(--on-accent)' : 'var(--text)',
      border: active ? '1px solid var(--accent)' : '1px solid var(--border)',
      boxShadow: active ? 'var(--glow)' : 'none',
    }}>{children}</button>
  );
}

export const sectionStyle: CSSProperties = {
  border: '1px solid var(--border)', borderRadius: 12, padding: 14, marginBottom: 12, background: 'var(--surface)',
};
export const sectionTitleStyle: CSSProperties = { fontSize: 14, fontWeight: 700, marginBottom: 6, color: 'var(--accent-ink)' };
export const sectionHintStyle: CSSProperties = { fontSize: 12, opacity: 0.65, marginBottom: 10, lineHeight: 1.5 };

/** Пресеты контроля времени + свои значения минут/секунд + вариант (классика / 960 — только для шахмат) */
export function TimeControlFields({ form, set, game = 'chess' }: { form: ChessSettings; set: Set; game?: DuelGame }) {
  const activePreset = CHESS_TIME_PRESETS.find(p => p.baseMinutes === form.baseMinutes && p.incrementSeconds === form.incrementSeconds);
  const noClock = !form.baseMinutes && !form.incrementSeconds;
  return (
    <>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        {CHESS_TIME_PRESETS.map(p => (
          <ChipButton key={p.id} active={activePreset?.id === p.id} title={p.hint}
            onClick={() => { set('baseMinutes', p.baseMinutes); set('incrementSeconds', p.incrementSeconds); }}>
            {p.name}
          </ChipButton>
        ))}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10, marginBottom: 12 }}>
        <NumField label="Минут на партию" value={form.baseMinutes} min={0} max={180} onChange={x => set('baseMinutes', x)}
          hint="0 — без часов" />
        <NumField label="Добавка за ход (сек)" value={form.incrementSeconds} min={0} max={60} onChange={x => set('incrementSeconds', x)}
          hint="Добавка Фишера после каждого хода" />
      </div>
      {game === 'chess' && (
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <span style={{ fontSize: 12, opacity: 0.7 }}>Вариант:</span>
        <ChipButton active={form.variant !== '960'} onClick={() => set('variant', 'standard')}>Классические шахматы</ChipButton>
        <ChipButton active={form.variant === '960'} onClick={() => set('variant', '960')} title="Фишер-960: стартовая расстановка фигур на первой горизонтали случайна">
          Шахматы-960
        </ChipButton>
        {!noClock && (
          <span style={{ marginLeft: 'auto', fontSize: 12, opacity: 0.7 }}>
            {formatTimeControl(form.baseMinutes, form.incrementSeconds)} · {timeControlKind(form.baseMinutes, form.incrementSeconds)}
          </span>
        )}
      </div>
      )}
      {game === 'checkers' && !noClock && (
        <div style={{ fontSize: 12, opacity: 0.7 }}>
          {formatTimeControl(form.baseMinutes, form.incrementSeconds)} · {timeControlKind(form.baseMinutes, form.incrementSeconds)} · взятие обязательно
        </div>
      )}
    </>
  );
}

/** «Белыми играет»: случайно или конкретный игрок комнаты */
function WhiteField({ form, set, players }: { form: ChessSettings; set: Set; players: any[] | null | undefined }) {
  const list = Array.isArray(players) ? players : [];
  const known = form.whiteUserId !== null && list.some(p => p.userId === form.whiteUserId);
  return (
    <div style={{ maxWidth: 360 }}>
      <label style={labelStyle}>Белыми играет</label>
      <select value={form.whiteUserId === null ? '' : String(form.whiteUserId)} onChange={e => set('whiteUserId', e.target.value ? Number(e.target.value) : null)}
        style={{ ...inputStyle, cursor: 'pointer' }}>
        <option value="">Случайно</option>
        {list.map(p => <option key={p.userId} value={p.userId}>{p.nickname} (#{p.userId})</option>)}
        {!known && form.whiteUserId !== null && <option value={form.whiteUserId}>#{form.whiteUserId} (покинул комнату)</option>}
      </select>
      <div style={hintStyle}>
        {list.length === 0
          ? 'Игроки появятся в лобби — цвет можно будет выбрать в настройках комнаты.'
          : 'Если игрок выйдет из комнаты, цвет определяется заново.'}
      </div>
    </div>
  );
}

/** Полная форма: контроль + вариант + цвет белых + Армагеддон (+ озвучка ТВ по желанию) */
export function ChessSettingsFields({ form, set, players, showVoice, voiceEnabled, isElim, onTiebreakChange, game = 'chess' }: {
  form: ChessSettings; set: Set; players?: any[] | null;
  /** какая игра: у шашек нет варианта 960 и другие подписи */
  game?: DuelGame;
  /** показать переключатель «Озвучка на ТВ» (для комнаты) */
  showVoice?: boolean; voiceEnabled?: boolean;
  /** тай-брейк имеет смысл только в сетке на вылет — вне её поле блокируется */
  isElim?: boolean; onTiebreakChange?: (v: boolean) => void;
}) {
  const tiebreakDisabled = isElim === false;
  const setTie = (v: boolean) => { set('tiebreak', v); onTiebreakChange?.(v); };
  return (
    <>
      <div style={sectionStyle}>
        <div style={sectionTitleStyle}>{game === 'checkers' ? '⏱ Контроль времени' : '⏱ Контроль времени и вариант'}</div>
        <div style={sectionHintStyle}>Часы идут на телефонах и на ТВ. Добавка Фишера прибавляется после каждого хода.</div>
        <TimeControlFields form={form} set={set} game={game} />
      </div>

      <div style={sectionStyle}>
        <div style={sectionTitleStyle}>{game === 'checkers' ? '🎨 Цвет шашек и тай-брейк' : '🎨 Цвет фигур и тай-брейк'}</div>
        {players !== undefined && (
          <div style={{ marginBottom: 12 }}>
            <WhiteField form={form} set={set} players={players} />
          </div>
        )}
        <BoolField
          label="Армагеддон-тай-брейк"
          hint={tiebreakDisabled
            ? 'Только для сетки на вылет: ничья в партии ведёт к тай-брейку на том же столе.'
            : 'Ничья в партии считается победой чёрных. Время: белые и чёрные получают разное — без добавки. В сетке на вылет ничья ведёт к тай-брейку на том же столе.'}
          checked={!!form.tiebreak} disabled={tiebreakDisabled} onChange={setTie}
        />
        {form.tiebreak && !tiebreakDisabled && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10, marginTop: 10, maxWidth: 520 }}>
            <NumField label="Белые: минут в Армагеддоне" value={form.armageddon.whiteMinutes} min={1} max={30} onChange={x => set('armageddon', { ...form.armageddon, whiteMinutes: x })} />
            <NumField label="Чёрные: минут в Армагеддоне" value={form.armageddon.blackMinutes} min={1} max={30} onChange={x => set('armageddon', { ...form.armageddon, blackMinutes: x })} />
          </div>
        )}
      </div>

      {showVoice && (
        <div style={sectionStyle}>
          <div style={sectionTitleStyle}>🔊 Телевизор</div>
          <BoolField label="Озвучка на ТВ" hint={game === 'checkers' ? 'Ведущий объявляет «Дамка», «Взято» и «Ничья» голосом.' : 'Ведущий объявляет «Шах», «Мат» и «Ничья» голосом.'} checked={voiceEnabled !== false} onChange={v => set('voiceEnabled', v)} />
        </div>
      )}
    </>
  );
}
