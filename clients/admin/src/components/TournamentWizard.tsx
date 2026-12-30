import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { toast } from './Toast';
import { CHESS_DEFAULTS, CHESS_TIME_PRESETS, chessSettingsFrom, formatTimeControl, isDuelModule, type ChessSettings } from './ChessSettings';
import { isAdminMockHash } from '../chessMock';
import { api } from '../api';

// ============================================================
//  НОВЫЙ ТУРНИР — визуальный конструктор
//  Вместо четырёх полей в ряд — карточки с выбором (игра, формат,
//  контроль времени), шагатель числа туров и живой предпросмотр
//  того, что получится. В сервер уходит тот же запрос, что и раньше:
//  POST /api/admin/tournaments { name, gameModuleId, roundsPlanned, format, settings? }.
// ============================================================

type Format = 'rounds' | 'swiss' | 'single_elim' | 'double_elim';
const isElim = (f: string) => f === 'single_elim' || f === 'double_elim';

const FORMATS: Array<{ id: Format; label: string; short: string; hint: string; fit: string }> = [
  { id: 'rounds', label: 'Турнирная таблица', short: 'Таблица', hint: 'Каждый тур — новые случайные столы. Все играют все туры, очки копятся в общей таблице.', fit: 'Для компании, где каждый должен сыграть со многими' },
  { id: 'swiss', label: 'Швейцарская система', short: 'Швейцарка', hint: 'Пары подбираются по очкам: лидеры играют с лидерами. В шахматах цвета чередуются.', fit: 'Для больших турниров без выбывания' },
  { id: 'single_elim', label: 'Сетка на вылет', short: 'Сетка', hint: 'Проигравший выбывает. Посев по рейтингу, у верхних сеяных — бай в первом туре.', fit: 'Для напряжённой борьбы до финала' },
  { id: 'double_elim', label: 'Двойное выбывание', short: 'Двойная сетка', hint: 'У каждого две жизни: после первого поражения игрок попадает в нижнюю сетку.', fit: 'Чтобы одна осечка не выбивала из борьбы' },
];

const GAME_META: Record<string, { icon: string; tag: string }> = {
  chess: { icon: '♞', tag: '2 игрока · партия на двух телефонах' },
  checkers: { icon: '◉', tag: '2 игрока · русские шашки, взятие обязательно' },
  mountain_aul: { icon: '🏔', tag: '5–50 игроков за столом' },
};

// ─── Мини-схемы форматов (SVG 120×70) ───────────────────────────────────────

function FormatDiagram({ id }: { id: Format }) {
  const c = 'var(--accent)', m = 'var(--violet)', d = 'var(--border)';
  if (id === 'rounds') {
    return (
      <svg viewBox="0 0 120 70" width="100%" height="100%" aria-hidden>
        {[0, 1, 2].map(r => [0, 1, 2, 3].map(i => (
          <circle key={`${r}-${i}`} cx={18 + i * 28} cy={14 + r * 21} r={6} fill={(r + i) % 2 ? m : c} opacity={0.85} />
        )))}
        <rect x="4" y="4" width="112" height="62" rx="8" fill="none" stroke={d} strokeDasharray="4 3" />
      </svg>
    );
  }
  if (id === 'swiss') {
    return (
      <svg viewBox="0 0 120 70" width="100%" height="100%" aria-hidden>
        {[0, 1, 2, 3].map(i => (
          <g key={i}>
            <rect x="10" y={9 + i * 15} width="46" height="9" rx="4.5" fill={c} opacity={0.9 - i * 0.12} />
            <rect x="64" y={9 + i * 15} width="46" height="9" rx="4.5" fill={m} opacity={0.9 - i * 0.12} />
            <line x1="56" y1={13.5 + i * 15} x2="64" y2={13.5 + i * 15} stroke={d} strokeWidth="2" />
          </g>
        ))}
      </svg>
    );
  }
  if (id === 'single_elim') {
    return (
      <svg viewBox="0 0 120 70" width="100%" height="100%" aria-hidden>
        {[0, 1, 2, 3].map(i => <rect key={`a${i}`} x="6" y={4 + i * 17} width="22" height="8" rx="4" fill={i % 2 ? m : c} opacity={0.9} />)}
        {[0, 1].map(i => <rect key={`b${i}`} x="46" y={12.5 + i * 34} width="22" height="8" rx="4" fill={c} />)}
        <rect x="86" y="29.5" width="22" height="8" rx="4" fill="#facc15" />
        {[0, 1, 2, 3].map(i => <path key={`l1-${i}`} d={`M28 ${8 + i * 17} H37 V${12.5 + Math.floor(i / 2) * 34 + 4} H46`} fill="none" stroke={d} strokeWidth="1.6" />)}
        {[0, 1].map(i => <path key={`l2-${i}`} d={`M68 ${16.5 + i * 34} H77 V33.5 H86`} fill="none" stroke={d} strokeWidth="1.6" />)}
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 120 70" width="100%" height="100%" aria-hidden>
      {[0, 1, 2, 3].map(i => <rect key={`a${i}`} x="4" y={3 + i * 9} width="18" height="5" rx="2.5" fill={i % 2 ? m : c} opacity={0.9} />)}
      {[0, 1].map(i => <rect key={`b${i}`} x="36" y={7.5 + i * 18} width="18" height="5" rx="2.5" fill={c} />)}
      <rect x="68" y="16" width="16" height="5" rx="2.5" fill="#facc15" />
      {[0, 1, 2, 3].map(i => <rect key={`c${i}`} x="4" y={44 + i * 6} width="18" height="4" rx="2" fill={m} opacity={0.6} />)}
      {[0, 1].map(i => <rect key={`d${i}`} x="36" y={47 + i * 12} width="18" height="4" rx="2" fill={m} opacity={0.8} />)}
      <rect x="68" y="53" width="16" height="4" rx="2" fill="#facc15" opacity={0.8} />
    </svg>
  );
}

// ─── Мелкие элементы ──────────────────────────────────────────────────────

const card: CSSProperties = {
  background: 'linear-gradient(145deg, var(--surface) 0%, var(--bg-deep) 100%)',
  border: '1px solid var(--border-soft)', borderRadius: 18, padding: 18,
};

function Step({ n, title, hint, children, done }: { n: number; title: string; hint?: string; children: ReactNode; done?: boolean }) {
  return (
    <section style={{ ...card, padding: '16px 18px 18px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
        <span style={{
          width: 30, height: 30, borderRadius: '50%', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: 14, fontWeight: 800,
          background: done ? 'var(--ok)' : 'var(--accent)', color: done ? '#fff' : 'var(--on-accent)',
          boxShadow: done ? 'none' : 'var(--glow)',
        }}>{done ? '✓' : n}</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 16, fontWeight: 800, color: 'var(--text)' }}>{title}</div>
          {hint && <div style={{ fontSize: 12, opacity: 0.6, marginTop: 2, lineHeight: 1.4 }}>{hint}</div>}
        </div>
      </div>
      {children}
    </section>
  );
}

function ChoiceCard({ active, onClick, title, sub, diagram, disabled }: {
  active: boolean; onClick: () => void; title: ReactNode; sub?: string; diagram?: ReactNode; disabled?: boolean;
}) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-pressed={active} style={{
      textAlign: 'left', cursor: disabled ? 'not-allowed' : 'pointer', padding: 14, borderRadius: 14, display: 'flex', flexDirection: 'column', gap: 8,
      background: active ? 'linear-gradient(145deg, var(--accent-soft, var(--surface)), var(--surface))' : 'var(--surface)',
      border: active ? '2px solid var(--accent)' : '2px solid var(--border)',
      boxShadow: active ? 'var(--glow)' : 'none', color: 'var(--text)', opacity: disabled ? 0.5 : 1,
      transition: 'transform 0.12s ease, box-shadow 0.2s ease', outline: 'none',
    }}>
      {diagram && <div style={{ height: 70, width: '100%' }}>{diagram}</div>}
      <div style={{ fontSize: 14, fontWeight: 800 }}>{title}</div>
      {sub && <div style={{ fontSize: 12, opacity: 0.65, lineHeight: 1.4 }}>{sub}</div>}
    </button>
  );
}

function Switch({ checked, onChange, label, hint, disabled, icon }: {
  checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string; disabled?: boolean; icon?: string;
}) {
  return (
    <label className="lg lg--quiet" style={{
      display: 'flex', alignItems: 'center', gap: 12, padding: '10px 12px', borderRadius: 12, cursor: disabled ? 'not-allowed' : 'pointer',
      background: 'var(--surface)', border: '1px solid var(--border)', opacity: disabled ? 0.55 : 1, position: 'relative',
    }}>
      <span role="switch" aria-checked={checked} style={{
        width: 44, height: 26, borderRadius: 999, flexShrink: 0, position: 'relative', transition: 'background 0.2s ease',
        background: checked ? 'var(--ok)' : 'var(--border-strong, var(--border))',
      }}>
        <span style={{
          position: 'absolute', top: 3, left: checked ? 21 : 3, width: 20, height: 20, borderRadius: '50%', background: '#fff',
          boxShadow: '0 1px 3px rgba(0,0,0,0.35)', transition: 'left 0.2s ease',
        }} />
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ fontSize: 14, fontWeight: 700 }}>{icon ? `${icon} ` : ''}{label}</span>
        {hint && <span style={{ display: 'block', fontSize: 12, opacity: 0.6, marginTop: 2, lineHeight: 1.4 }}>{hint}</span>}
      </span>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)}
        style={{ position: 'absolute', opacity: 0, width: 0, height: 0, margin: 0, pointerEvents: 'none' }} />
    </label>
  );
}

function Stepper({ value, onChange, min, max, disabled, suffix }: {
  value: number; onChange: (v: number) => void; min: number; max: number; disabled?: boolean; suffix: (n: number) => string;
}) {
  const b: CSSProperties = {
    width: 44, height: 44, borderRadius: 12, fontSize: 22, fontWeight: 800, cursor: disabled ? 'not-allowed' : 'pointer',
    background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)',
  };
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
      <button type="button" style={b} disabled={disabled || value <= min} onClick={() => onChange(Math.max(min, value - 1))} aria-label="Меньше туров">−</button>
      <div style={{ textAlign: 'center', minWidth: 90 }}>
        <div style={{ fontSize: 30, fontWeight: 900, color: 'var(--accent)', lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>{disabled ? 'авто' : value}</div>
        <div style={{ fontSize: 12, opacity: 0.6, marginTop: 4 }}>{disabled ? 'по числу участников' : suffix(value)}</div>
      </div>
      <button type="button" style={b} disabled={disabled || value >= max} onClick={() => onChange(Math.min(max, value + 1))} aria-label="Больше туров">+</button>
    </div>
  );
}

const plural = (n: number, one: string, few: string, many: string) => {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
};

// ─── Конструктор ──────────────────────────────────────────────────────────

export function TournamentWizard({ modules, onCreated, onCancel }: { modules: any[]; onCreated: () => void; onCancel: () => void }) {
  const [name, setName] = useState('');
  const [moduleId, setModuleId] = useState(modules[0]?.id || '');
  const [rounds, setRounds] = useState(3);
  const [format, setFormat] = useState<Format>('rounds');
  const [chess, setChess] = useState<ChessSettings>({ ...CHESS_DEFAULTS });
  const [autoAdvance, setAutoAdvance] = useState(true);
  const [customTime, setCustomTime] = useState(false);
  const [busy, setBusy] = useState(false);
  const mock = isAdminMockHash();

  useEffect(() => { if (!moduleId && modules[0]) setModuleId(modules[0].id); }, [modules, moduleId]);

  const mod = modules.find((m: any) => m.id === moduleId);
  const isChess = isDuelModule(moduleId);
  const isCheckers = moduleId === 'checkers';
  const elim = isElim(format);
  const activePreset = CHESS_TIME_PRESETS.find(p => p.baseMinutes === chess.baseMinutes && p.incrementSeconds === chess.incrementSeconds);
  const fmt = FORMATS.find(f => f.id === format)!;
  const minP = mod?.min_players ?? 2, maxP = mod?.max_players ?? 2;

  const setChessField = (k: string, val: any) => setChess((f: any) => ({ ...f, [k]: val }));

  // Что получится: партий на игрока и примерная длительность
  const outlook = useMemo(() => {
    // в сетке число партий зависит от числа участников: 1–(туры сетки) при одиночном выбывании, вдвое больше при двойном
    const gamesPerPlayer = elim ? (format === 'single_elim' ? 'от 1 до конца сетки' : 'от 2 до конца сетки') : String(rounds);
    let minutes: number | null = null;
    if (isChess && chess.baseMinutes > 0) {
      const perGame = 2 * (chess.baseMinutes + (chess.incrementSeconds * 40) / 60);
      minutes = Math.round(perGame * (elim ? 2 : rounds));
    }
    return { gamesPerPlayer, minutes };
  }, [elim, format, rounds, isChess, chess.baseMinutes, chess.incrementSeconds]);

  async function create() {
    if (!name.trim()) { toast('Придумайте название турнира — например, «Вечерний турнир»', 'error'); return; }
    if (!moduleId) { toast('Выберите игру', 'error'); return; }
    setBusy(true);
    try {
      if (mock) { toast(`Турнир «${name.trim()}» создан (мок, без сервера)`, 'info'); onCreated(); return; }
      const settings: any = isChess
        ? { ...chess, tiebreak: elim ? !!chess.tiebreak : false, autoAdvance }
        : undefined;
      const r = await api('/api/admin/tournaments', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(), gameModuleId: moduleId,
          roundsPlanned: rounds,
          format,
          ...(settings ? { settings } : {}),
        }),
      });
      toast(`Турнир «${name.trim()}» создан (#${r.id}) — игроки видят его на телефонах сразу`);
      onCreated();
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  }

  const gameIcon = GAME_META[moduleId]?.icon || '🎲';
  const timeLabel = formatTimeControl(chess.baseMinutes, chess.incrementSeconds);

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 300px', gap: 16, alignItems: 'start' }}
      className="tw-grid">
      <style>{`@media (max-width: 1100px) { .tw-grid { grid-template-columns: 1fr !important; } }`}</style>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <Step n={1} title="Игра" hint="Что играется за столами турнира" done={!!moduleId}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
            {modules.map((m: any) => {
              const meta = GAME_META[m.id] || { icon: '🎲', tag: `${m.min_players ?? '—'}–${m.max_players ?? '—'} игроков` };
              return (
                <ChoiceCard key={m.id} active={moduleId === m.id} onClick={() => setModuleId(m.id)}
                  title={`${meta.icon} ${m.name}`} sub={meta.tag} />
              );
            })}
            {modules.length === 0 && <div style={{ opacity: 0.6, fontSize: 13 }}>Игровые модули загружаются…</div>}
          </div>
        </Step>

        <Step n={2} title="Формат" hint="Как игроки встречаются между турами" done>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
            {FORMATS.map(f => (
              <ChoiceCard key={f.id} active={format === f.id} onClick={() => setFormat(f.id)}
                title={f.label} sub={f.fit} diagram={<FormatDiagram id={f.id} />} />
            ))}
          </div>
          <div style={{ marginTop: 10, padding: '10px 12px', borderRadius: 12, background: 'var(--bg-deep)', fontSize: 13, lineHeight: 1.5, border: '1px solid var(--border-soft)' }}>
            <b style={{ color: 'var(--accent-ink, var(--accent))' }}>{fmt.label}.</b> {fmt.hint}
            {isChess && !elim && ' Ничья даёт ½ очка.'}
            {isChess && elim && chess.tiebreak && ' При ничьей — тай-брейк (Армагеддон) на том же столе.'}
          </div>
        </Step>

        <Step n={3} title="Название и туры" hint="Название видят игроки на телефонах и зрители на ТВ" done={!!name.trim()}>
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: 14, alignItems: 'center' }}>
            <div>
              <input placeholder="Название турнира — например, «Вечерний блиц»" value={name} maxLength={60} onChange={e => setName(e.target.value)}
                style={{ padding: '12px 14px', fontSize: 15, background: 'var(--field)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 12, outline: 'none', width: '100%', boxSizing: 'border-box' }} />
              <div style={{ fontSize: 12, opacity: 0.6, marginTop: 6 }}>
                {name.trim() ? `${name.trim().length}/60` : 'Без названия турнир не создать'}
              </div>
            </div>
            <div>
              {elim ? (
                <div className="lg" style={{ padding: '10px 12px', borderRadius: 12, background: 'var(--surface)', border: '1px solid var(--border)', textAlign: 'center' }}>
                  <div style={{ fontSize: 22, fontWeight: 900, color: 'var(--accent)' }}>авто</div>
                  <div style={{ fontSize: 12, opacity: 0.6 }}>число туров зависит от числа участников</div>
                </div>
              ) : (
                <Stepper value={rounds} onChange={setRounds} min={1} max={20} suffix={n => plural(n, 'тур', 'тура', 'туров')} />
              )}
            </div>
          </div>
        </Step>

        {isChess && (
          <Step n={4} title="Партия" hint={isCheckers ? 'Контроль времени и правила каждой партии шашек' : 'Контроль времени и правила каждой партии турнира'} done>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8 }}>
              {CHESS_TIME_PRESETS.map(p => (
                <ChoiceCard key={p.id} active={activePreset?.id === p.id && !customTime} onClick={() => { setChessField('baseMinutes', p.baseMinutes); setChessField('incrementSeconds', p.incrementSeconds); setCustomTime(false); }}
                  title={!p.baseMinutes && !p.incrementSeconds
                    ? <span style={{ fontSize: 20 }}>Без часов</span>
                    : <span style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}><span style={{ fontSize: 20, fontVariantNumeric: 'tabular-nums' }}>{formatTimeControl(p.baseMinutes, p.incrementSeconds)}</span><span style={{ fontSize: 12, opacity: 0.7 }}>{p.name.replace(/ [0-9]+\+[0-9]+$/, '')}</span></span>}
                  sub={p.hint} />
              ))}
              <ChoiceCard active={customTime || (!activePreset && chess.baseMinutes + chess.incrementSeconds > 0)} onClick={() => setCustomTime(true)} title="⏱ Свой контроль" sub="Минуты и добавка — вручную" />
            </div>
            {(customTime || !activePreset) && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 10 }}>
                {([
                  ['Минут на партию', 'baseMinutes', 0, 180],
                  ['Добавка за ход, сек', 'incrementSeconds', 0, 60],
                ] as Array<[string, string, number, number]>).map(([label, key, min, max]) => (
                  <label key={key} style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, opacity: 0.85 }}>
                    {label}
                    <input type="number" min={min} max={max} value={(chess as any)[key]}
                      onChange={e => setChessField(key, Math.max(min, Math.min(max, Number(e.target.value) || 0)))}
                      style={{ padding: 10, fontSize: 14, background: 'var(--field)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 10, outline: 'none' }} />
                  </label>
                ))}
              </div>
            )}
            {!isCheckers && (
            <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ fontSize: 12, opacity: 0.7 }}>Расстановка:</span>
              {([['standard', 'Классические шахматы'], ['960', 'Шахматы-960 · случайная расстановка']]).map(([v, l]) => (
                <button key={v} type="button" onClick={() => setChessField('variant', v)} aria-pressed={chess.variant === v} style={{
                  padding: '8px 14px', fontSize: 13, fontWeight: 700, cursor: 'pointer', borderRadius: 999,
                  background: chess.variant === v ? 'var(--accent)' : 'var(--surface)', color: chess.variant === v ? 'var(--on-accent)' : 'var(--text)',
                  border: chess.variant === v ? '1px solid var(--accent)' : '1px solid var(--border)', boxShadow: chess.variant === v ? 'var(--glow)' : 'none',
                }}>{l}</button>
              ))}
            </div>
            )}
            {isCheckers && (
              <div style={{ marginTop: 10, padding: '8px 12px', borderRadius: 10, background: 'color-mix(in srgb, var(--accent) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--accent) 35%, transparent)', fontSize: 12, lineHeight: 1.5 }}>
                <b>◉ Русские шашки:</b> взятие обязательно, бьём наибольшую связку, дамка ходит на любое число полей. Ничья — по соглашению, троекратному повторению или 15 ходам дамками без взятия.
              </div>
            )}
            <div style={{ display: 'grid', gap: 8, marginTop: 12 }}>
              <Switch checked={!!chess.tiebreak} disabled={!elim} onChange={v => setChessField('tiebreak', v)} icon="⚔"
                label="Армагеддон при ничьей в сетке"
                hint={elim
                  ? `Ничья в партии сетки → тай-брейк на том же столе: белые ${chess.armageddon.whiteMinutes} мин, чёрные ${chess.armageddon.blackMinutes} мин, ничья в тай-брейке = победа чёрных.`
                  : 'Только для сетки: в таблице и швейцарке ничья даёт ½ очка каждому'} />
              <Switch checked={autoAdvance} onChange={setAutoAdvance} icon="⏭"
                label="Начинать следующий тур автоматически"
                hint={autoAdvance ? 'Следующий тур создастся сам, когда все столы завершатся' : 'Следующий тур — по кнопке «Следующий тур» в турнире'} />
            </div>
          </Step>
        )}

        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <button type="button" onClick={create} disabled={busy}
            style={{ padding: '14px 26px', fontSize: 16, fontWeight: 800, cursor: busy ? 'wait' : 'pointer', border: 'none', borderRadius: 14,
              background: 'linear-gradient(90deg,var(--accent),var(--violet))', color: 'var(--accent-text)', boxShadow: 'var(--glow)', opacity: busy ? 0.7 : 1 }}>
            🏆 Создать турнир
          </button>
          <button type="button" onClick={onCancel} style={{ padding: '12px 18px', fontSize: 14, fontWeight: 700, cursor: 'pointer', background: 'transparent', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 12 }}>
            Отмена
          </button>
          <span style={{ fontSize: 12, opacity: 0.6 }}>Игроки увидят турнир на телефонах сразу — обновлять ничего не нужно</span>
        </div>
      </div>

      {/* Живой предпросмотр */}
      <aside style={{ ...card, position: 'sticky', top: 16, padding: 16 }}>
        <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: 2, opacity: 0.55, marginBottom: 10 }}>ЧТО ПОЛУЧИТСЯ</div>
        <div style={{ borderRadius: 16, padding: 16, background: 'linear-gradient(145deg, var(--bg-deep), color-mix(in srgb, var(--violet) 22%, var(--bg-deep)))', border: '1px solid var(--border)' }}>
          <div style={{ fontSize: 34, lineHeight: 1 }}>{gameIcon}</div>
          <div style={{ fontSize: 19, fontWeight: 900, marginTop: 8, lineHeight: 1.2, wordBreak: 'break-word' }}>{name.trim() || 'Название турнира'}</div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
            <span style={{ fontSize: 11, fontWeight: 800, padding: '3px 9px', borderRadius: 999, background: 'var(--accent-soft, var(--surface))', color: 'var(--accent-ink, var(--accent))', border: '1px solid var(--accent)' }}>{mod?.name || 'Игра'}</span>
            <span style={{ fontSize: 11, fontWeight: 800, padding: '3px 9px', borderRadius: 999, background: 'color-mix(in srgb, var(--violet) 18%, transparent)', color: 'var(--violet-light, var(--violet))', border: '1px solid var(--violet)' }}>{fmt.short}</span>
            {isChess && <span style={{ fontSize: 11, fontWeight: 800, padding: '3px 9px', borderRadius: 999, background: 'color-mix(in srgb, var(--orange) 18%, transparent)', color: 'var(--orange)', border: '1px solid var(--orange)' }}>⏱ {timeLabel}{!isCheckers && chess.variant === '960' ? ' · 960' : ''}</span>}
            <span className="lg lg--quiet" style={{ fontSize: 11, fontWeight: 800, padding: '3px 9px', borderRadius: 999, background: 'var(--surface)', border: '1px solid var(--border)' }}>
              {elim ? 'туры автоматически' : `${rounds} ${plural(rounds, 'тур', 'тура', 'туров')}`}
            </span>
          </div>
        </div>
        <ul style={{ listStyle: 'none', padding: 0, margin: '14px 0 0', display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13, lineHeight: 1.45 }}>
          <li>👥 {minP === maxP ? `${minP} ${plural(minP, 'игрок', 'игрока', 'игроков')}` : `${minP}–${maxP} ${plural(maxP, 'игрок', 'игрока', 'игроков')}`} за одним столом</li>
          <li>♟ Партий на игрока: <b>{outlook.gamesPerPlayer}</b></li>
          {outlook.minutes != null && <li>⏱ Примерно до <b>{outlook.minutes} мин</b> игры на игрока (один стол — около {Math.round(outlook.minutes / (elim ? 2 : rounds))} мин)</li>}
          {isChess && <li>½ Ничья — <b>½ очка</b>{elim && chess.tiebreak ? ', кроме сетки: там тай-брейк Армагеддон' : ''}</li>}
          <li>{autoAdvance ? '▶ Туры идут подряд, без пауз' : '⏸ Каждый тур запускает ведущий'}</li>
          <li style={{ opacity: 0.75 }}>📺 ТВ покажет турнирный эфир: столы, таблицу и результаты</li>
        </ul>
      </aside>
    </div>
  );
}

export default TournamentWizard;
