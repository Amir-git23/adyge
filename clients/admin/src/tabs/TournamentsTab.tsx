import { useEffect, useState, type CSSProperties } from 'react';
import { api } from '../api';
import { toast } from '../components/Toast';
import { CHESS_DEFAULTS, chessSettingsFrom, TimeControlFields, formatTimeControl, sectionTitleStyle } from '../components/ChessSettings';
import { isAdminMockHash, MOCK_MODULES, MOCK_USERS, MOCK_TOURNAMENTS, mockTournamentDetails } from '../chessMock';

export function TournamentsTab() {
  const [list, setList] = useState<any[]>([]);
  const [modules, setModules] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [showNew, setShowNew] = useState(false);
  const mock = isAdminMockHash();

  async function load() {
    if (mock) {
      // мок без сервера (#tournaments-mock): список и модули из chessMock.ts
      setList(MOCK_TOURNAMENTS); setModules(MOCK_MODULES); setUsers(MOCK_USERS);
      return;
    }
    const [l, m, u] = await Promise.all([
      api('/api/admin/tournaments'),
      api('/api/admin/modules'),
      api('/api/admin/users?limit=200'),
    ]);
    setList(l.tournaments); setModules(m.modules); setUsers(u.users);
  }
  useEffect(() => { load(); }, []);

  if (selected !== null) {
    return <TournamentDetail id={selected} onBack={() => { setSelected(null); load(); }} />;
  }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <h1 style={{ fontSize: 26, margin: 0 }}>Турниры</h1>
        <button onClick={() => setShowNew(!showNew)} style={btn}>{showNew ? 'Отмена' : '+ Новый турнир'}</button>
      </div>

      {showNew && <NewTournament modules={modules} onCreated={() => { setShowNew(false); load(); }} />}

      <div style={cardStyle}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr style={thead}><th style={th}>ID</th><th style={th}>Название</th><th style={th}>Игра</th><th style={th}>Раунды</th><th style={th}>Участников</th><th style={th}>Статус</th><th style={th}></th></tr></thead>
          <tbody>
            {list.map(t => (
              <tr key={t.id} style={tbody}>
                <td style={td}>{t.id}</td>
                <td style={td}>{t.name}</td>
                <td style={td}>{t.gameName}</td>
                <td style={td}>{t.currentRound} / {t.roundsPlanned}</td>
                <td style={td}>{t.participantsCount}</td>
                <td style={td}><StatusBadge status={t.status} /></td>
                <td style={td}><button onClick={() => setSelected(t.id)} style={sBtn}>Открыть</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        {list.length === 0 && <div style={{ padding: 16, opacity: 0.6, fontSize: 14 }}>Турниров нет</div>}
      </div>
    </div>
  );
}

// ==================== СОЗДАНИЕ ТУРНИРА ====================

const FORMAT_OPTIONS: Array<{ value: string; label: string; hint: string }> = [
  { value: 'rounds', label: 'Турнирная таблица', hint: 'классика — раунды и общая таблица очков' },
  { value: 'swiss', label: 'Швейцарская система', hint: 'швейцарка для 50+ игроков' },
  { value: 'single_elim', label: 'Сетка на вылет', hint: 'сетки для 1на1 и столов' },
  { value: 'double_elim', label: 'Двойное выбывание', hint: 'проигравшие попадают в нижнюю сетку' },
];
const isElimFormat = (f: string) => f === 'single_elim' || f === 'double_elim';

function FormatSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const opt = FORMAT_OPTIONS.find(o => o.value === value);
  return (
    <div>
      <select value={value} onChange={e => onChange(e.target.value)} style={inp()}>
        {FORMAT_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      {opt && <div style={{ fontSize: 12, opacity: 0.55, marginTop: 5 }}>{opt.hint}</div>}
    </div>
  );
}

/** Флажок с подписью и подсказкой */
function CheckField({ label, hint, checked, onChange, disabled }: {
  label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean;
}) {
  return (
    <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10, cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.55 : 1 }}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)}
        style={{ marginTop: 3, width: 16, height: 16, accentColor: 'var(--accent)' }} />
      <span>
        <span style={{ fontSize: 14, fontWeight: 600 }}>{label}</span>
        {hint && <span style={{ display: 'block', fontSize: 12, opacity: 0.6, marginTop: 2, lineHeight: 1.4 }}>{hint}</span>}
      </span>
    </label>
  );
}

function NewTournament({ modules, onCreated }: any) {
  const [name, setName] = useState('');
  const [moduleId, setModuleId] = useState('');
  const [rounds, setRounds] = useState('3');
  const [format, setFormat] = useState('rounds');
  // шахматные настройки — уходят в settings турнира (контракт §1 + §3: autoAdvance)
  const [chess, setChess] = useState<any>({ ...CHESS_DEFAULTS });
  const [autoAdvance, setAutoAdvance] = useState(true);
  const mock = isAdminMockHash();

  useEffect(() => { if (modules[0]) setModuleId(modules[0].id); }, [modules]);

  const isChess = modules.find((m: any) => m.id === moduleId)?.id === 'chess';
  const isElim = isElimFormat(format);
  const chessForm = chessSettingsFrom(chess);

  async function create() {
    if (!name.trim() || !moduleId) return toast('Заполни поля', 'error');
    try {
      if (mock) { toast(`Турнир «${name.trim()}» создан (мок, без сервера)`, 'info'); onCreated(); return; }
      const settings: any = isChess
        ? { ...chessForm, tiebreak: isElim ? !!chessForm.tiebreak : false, autoAdvance }
        : undefined;
      const r = await api('/api/admin/tournaments', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(), gameModuleId: moduleId,
          roundsPlanned: parseInt(rounds, 10) || 3,
          format,
          ...(settings ? { settings } : {}),
        }),
      });
      toast(`Турнир создан (#${r.id})`);
      onCreated();
    } catch (e: any) { toast(e.message, 'error'); }
  }

  return (
    <div style={{ ...cardStyle, marginBottom: 20, border: '1px solid color-mix(in srgb, var(--accent) 33%, transparent)' }}>
      <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 14 }}>Новый турнир</div>
      <div style={{ display: 'grid', gridTemplateColumns: '2fr 2fr 1fr 1.4fr', gap: 8, alignItems: 'start' }}>
        <input placeholder="Название (Вечерний турнир)" value={name} onChange={e => setName(e.target.value)} style={inp()} />
        <select value={moduleId} onChange={e => setModuleId(e.target.value)} style={inp()}>
          {modules.map((m: any) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        <input placeholder="Раундов" type="number" value={rounds} onChange={e => setRounds(e.target.value)} style={inp()} />
        <FormatSelect value={format} onChange={setFormat} />
      </div>
      {format === 'single_elim' && (
        <div style={{ fontSize: 12, opacity: 0.75, marginTop: 10, padding: '7px 10px', background: 'var(--bg-deep)', borderRadius: 8 }}>
          Сетка seeding по рейтингу; байи — верхним сеяным. Размер сетки — степень двойки, победители соседних пар встречаются в следующем туре.
        </div>
      )}

      {isChess && (
        <div style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--border-soft)' }}>
          <div style={{ ...sectionTitleStyle, marginBottom: 10 }}>♞ Шахматные настройки турнира</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.7fr) minmax(240px, 1fr)', gap: 18, alignItems: 'start' }}>
            {/* поля контроля — в одном контейнере: иначе фрагмент растянется по ячейкам сетки */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <TimeControlFields form={chessForm} set={(k, val) => setChess((f: any) => ({ ...f, [k]: val }))} />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <CheckField
                label="Армагеддон при ничьей в сетке"
                hint={isElim
                  ? `Ничья в партии сетки → тай-брейк на том же столе: белые ${chessForm.armageddon.whiteMinutes} мин против ${chessForm.armageddon.blackMinutes} мин у чёрных, ничья в тай-брейке = победа чёрных.`
                  : 'Только для сетки на вылет: в таблице и швейцарке ничья даёт по ½ очка.'}
                checked={!!chessForm.tiebreak} disabled={!isElim}
                onChange={v => setChess((f: any) => ({ ...f, tiebreak: v }))}
              />
              <CheckField
                label="Автоматически начинать следующий тур"
                hint={autoAdvance ? 'Следующий тур создаётся сам, когда все столы завершены.' : 'Следующий тур — только по кнопке «Следующий тур».'}
                checked={autoAdvance} onChange={setAutoAdvance}
              />
              <div style={{ fontSize: 12, opacity: 0.75, padding: '7px 10px', background: 'var(--bg-deep)', borderRadius: 8 }}>
                Партии турнира: <b>{formatTimeControl(chessForm.baseMinutes, chessForm.incrementSeconds)}</b>
                {' · '}{chessForm.variant === '960' ? 'Шахматы-960' : 'классические шахматы'}
              </div>
            </div>
          </div>
        </div>
      )}

      <button onClick={create} style={{ ...btn, marginTop: 12 }}>Создать</button>
    </div>
  );
}

// ==================== ДЕТАЛИ ТУРНИРА ====================

function TournamentDetail({ id, onBack }: any) {
  const [t, setT] = useState<any>(null);
  const [users, setUsers] = useState<any[]>([]);
  const [selUser, setSelUser] = useState('');
  // стол, для которого открыто «Судейское решение»
  const [judgeTable, setJudgeTable] = useState<any>(null);
  const mock = isAdminMockHash();

  async function load() {
    if (mock) { setT(mockTournamentDetails(id)); setUsers(MOCK_USERS); return; }
    try {
      const [d, u] = await Promise.all([
        api(`/api/admin/tournaments/${id}`),
        api('/api/admin/users?limit=200'),
      ]);
      setT(d.tournament); setUsers(u.users);
    } catch (e: any) { toast(e.message, 'error'); }
  }
  useEffect(() => { load(); }, [id]);

  async function addParticipant() {
    if (!selUser) return;
    try {
      if (mock) { toast('Участник добавлен (мок, без сервера)', 'info'); setSelUser(''); return; }
      await api(`/api/admin/tournaments/${id}/participants`, { method: 'POST', body: JSON.stringify({ userId: parseInt(selUser, 10) }) });
      setSelUser(''); await load();
    } catch (e: any) { toast(e.message, 'error'); }
  }
  async function removeParticipant(uid: number) {
    try {
      if (mock) { toast('Участник убран (мок, без сервера)', 'info'); return; }
      await api(`/api/admin/tournaments/${id}/participants/${uid}`, { method: 'DELETE' });
      await load();
    } catch (e: any) { toast(e.message, 'error'); }
  }
  async function start() {
    if (!confirm('Запустить турнир? Сетка сформируется автоматически.')) return;
    try {
      if (mock) { toast('Турнир запущен (мок, без сервера)', 'info'); return; }
      await api(`/api/admin/tournaments/${id}/start`, { method: 'POST' }); await load();
    } catch (e: any) { toast(e.message, 'error'); }
  }
  async function advance() {
    try {
      if (mock) { toast('Следующий тур запущен (мок, без сервера)', 'info'); return; }
      await api(`/api/admin/tournaments/${id}/advance`, { method: 'POST' }); await load();
    } catch (e: any) { toast(e.message, 'error'); }
  }
  async function cancel() {
    if (!confirm('Отменить турнир? Все активные столы будут закрыты.')) return;
    try {
      if (mock) { toast('Турнир отменён (мок, без сервера)', 'info'); return; }
      await api(`/api/admin/tournaments/${id}/cancel`, { method: 'POST', body: JSON.stringify({ reason: 'cancelled' }) }); await load();
    } catch (e: any) { toast(e.message, 'error'); }
  }

  if (!t) return <div>Загрузка…</div>;

  const isChess = t.gameModuleId === 'chess';
  // autoAdvance по умолчанию true (контракт §3); «Следующий тур» доступна, когда тур не идёт сам или уже завершён
  const autoAdvance = t.autoAdvance !== false;
  const currentRound = (t.rounds || []).find((r: any) => r.roundNumber === t.currentRound);
  const roundFinished = currentRound?.status === 'finished';
  const canAdvance = t.status === 'active' && (!autoAdvance || roundFinished);
  const tablesById = new Map<number, any>(
    (t.rounds || []).flatMap((r: any) => r.tables || []).map((tb: any) => [tb.id, tb] as [number, any]),
  );
  const cs = chessSettingsFrom(t.settings);

  return (
    <div>
      <button onClick={onBack} style={{ padding: '8px 14px', background: 'transparent', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 10, cursor: 'pointer', marginBottom: 16 }}>← Назад</button>
      <h1 style={{ fontSize: 26, marginBottom: 8 }}>{t.name}</h1>
      <div style={{ fontSize: 14, opacity: 0.75, marginBottom: 20, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span>{t.gameName}</span>
        <span>раунд {t.currentRound} / {t.roundsPlanned}</span>
        <FormatBadge format={t.format} label={t.formatLabel} />
        {t.lives != null && (
          <span style={{
            padding: '2px 8px', fontSize: 12, fontWeight: 700,
            background: 'rgba(245,158,11,0.15)', color: 'var(--orange)',
            borderRadius: 6, border: '1px solid rgba(245,158,11,0.45)',
          }}>жизней: {t.lives}</span>
        )}
        <StatusBadge status={t.status} />
        {isChess && (
          <span style={{ fontSize: 12 }}>
            {formatTimeControl(cs.baseMinutes, cs.incrementSeconds)}
            {cs.variant === '960' ? ' · 960' : ''}
            {cs.tiebreak ? ` · Армагеддон ${cs.armageddon.whiteMinutes}+0 / ${cs.armageddon.blackMinutes}+0` : ''}
            {' · '}{autoAdvance ? 'туры автоматически' : 'туры вручную'}
          </span>
        )}
      </div>

      <div style={{ display: 'flex', gap: 8, marginBottom: 20, flexWrap: 'wrap', alignItems: 'center' }}>
        {t.status === 'draft' && (
          <>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', padding: 10, background: 'var(--surface)', borderRadius: 10 }}>
              <select value={selUser} onChange={e => setSelUser(e.target.value)} style={inp(220)}>
                <option value="">— выбрать игрока —</option>
                {users.filter((u: any) => !t.participants.find((p: any) => p.userId === u.id)).map((u: any) => (
                  <option key={u.id} value={u.id}>{u.nickname} (#{u.id})</option>
                ))}
              </select>
              <button onClick={addParticipant} disabled={!selUser} style={sBtn}>Добавить</button>
            </div>
            <button onClick={start} style={{ ...btn, background: 'linear-gradient(90deg,var(--ok),var(--accent))' }}>🚀 Запустить турнир</button>
          </>
        )}
        {t.status === 'active' && (
          <button onClick={advance} disabled={!canAdvance}
            title={!autoAdvance
              ? 'Следующий тур начнётся по этой кнопке'
              : roundFinished ? 'Все столы тура завершены — можно начинать следующий' : 'Следующий тур начнётся автоматически, когда завершатся все столы'}
            style={{ ...btn, background: 'linear-gradient(90deg,var(--orange),var(--pink))', opacity: canAdvance ? 1 : 0.5, cursor: canAdvance ? 'pointer' : 'not-allowed' }}>
            ⏭ Следующий тур
          </button>
        )}
        {t.status === 'active' && !canAdvance && (
          <span style={{ fontSize: 12, opacity: 0.65 }}>тур начнётся сам, когда все столы сыграют</span>
        )}
        {(t.status === 'draft' || t.status === 'active') && (
          <button onClick={cancel} style={{ ...btn, background: 'var(--danger)' }}>Отменить</button>
        )}
      </div>

      <div style={cardStyle}>
        <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 10 }}>Участники ({t.participants.length})</div>
        {t.participants.length === 0 && <div style={{ opacity: 0.6, fontSize: 14 }}>Пока никого</div>}
        {t.status !== 'draft' ? (
          // после старта — компактная строка: подробности в «Турнирном положении» ниже
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {t.participants.map((p: any) => (
              <span key={p.userId} title={p.eliminated ? `выбыл (место ${p.outPlace ?? '—'})` : 'в игре'}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px', borderRadius: 8, background: 'var(--bg-deep)', fontSize: 13, opacity: p.eliminated ? 0.55 : 1 }}>
                {p.nickname} <span style={{ opacity: 0.5 }}>#{p.userId}</span>
                <b style={{ color: 'var(--accent)', fontVariantNumeric: 'tabular-nums' }}>{fmtPoints(p.points)}</b>
              </span>
            ))}
          </div>
        ) : t.participants.map((p: any, i: number) => (
          <div key={p.userId} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 0', borderBottom: '1px solid var(--surface-2)', fontSize: 14 }}>
            <div>
              <b>#{i + 1}</b> {p.nickname} <span style={{ opacity: 0.6 }}>#{p.userId}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span style={{ color: 'var(--accent)', fontWeight: 700 }}>{fmtPoints(p.points)} очк.</span>
              <span style={{ opacity: 0.6 }}>{p.wins ?? 0} побед</span>
              {t.status === 'draft' && <button onClick={() => removeParticipant(p.userId)} style={{ ...sBtn, background: 'var(--danger)' }}>✕</button>}
            </div>
          </div>
        ))}
      </div>

      {t.status !== 'draft' && (
        <ProgressSection tournament={t} tablesById={tablesById} onJudge={isChess ? setJudgeTable : undefined} />
      )}

      {judgeTable && (
        <JudgeModal t={t} table={judgeTable} onClose={() => setJudgeTable(null)} onDone={() => { setJudgeTable(null); load(); }} />
      )}
    </div>
  );
}

// ==================== ЧИСЛА И МЕЛКИЕ ЭЛЕМЕНТЫ ====================

/** Очки и тай-брейки могут быть дробными (½ очка) — без хвоста: 1, 1.5, 2 */
function fmtPoints(n: any): string {
  if (typeof n !== 'number' || !Number.isFinite(n)) return n == null ? '—' : String(n);
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

function FormatBadge({ format, label }: { format?: string; label?: string }) {
  const color = format === 'swiss' ? 'var(--violet)' : format === 'single_elim' ? 'var(--orange)'
    : format === 'double_elim' ? 'var(--pink)' : 'var(--accent)';
  return (
    <span style={{
      padding: '2px 8px', fontSize: 12, fontWeight: 700,
      background: `${color}22`, color, borderRadius: 6, border: `1px solid ${color}55`,
    }}>{label || format || '—'}</span>
  );
}

function StatusBadge({ status }: { status: string }) {
  const colors: Record<string, string> = {
    draft: 'var(--text-muted)', active: 'var(--ok)', finished: 'var(--accent)', cancelled: 'var(--danger)',
  };
  const labels: Record<string, string> = {
    draft: 'черновик', active: 'идёт', finished: 'завершён', cancelled: 'отменён',
  };
  return (
    <span style={{ padding: '2px 8px', fontSize: 12, fontWeight: 700, background: `${colors[status]}22`, color: colors[status], borderRadius: 6, border: `1px solid ${colors[status]}55` }}>
      {labels[status] || status}
    </span>
  );
}

function RoundStatusBadge({ status }: { status: string }) {
  const colors: Record<string, string> = {
    pending: 'var(--text-muted)', active: 'var(--ok)', playing: 'var(--ok)', finished: 'var(--accent)', cancelled: 'var(--danger)',
  };
  const labels: Record<string, string> = {
    pending: 'ожидается', active: 'идёт', playing: 'идёт', finished: 'завершён', cancelled: 'отменён',
  };
  const c = colors[status] || 'var(--text-muted)';
  return (
    <span style={{
      padding: '2px 8px', fontSize: 12, fontWeight: 700,
      background: `${c}22`, color: c, borderRadius: 6, border: `1px solid ${c}55`,
    }}>{labels[status] || status}</span>
  );
}

function TableStatusBadge({ status }: { status: string }) {
  const colors: Record<string, string> = {
    waiting: 'var(--text-muted)', active: 'var(--ok)', playing: 'var(--ok)', finished: 'var(--accent)', cancelled: 'var(--danger)',
  };
  const labels: Record<string, string> = {
    waiting: 'ожидание', active: 'идёт', playing: 'идёт', finished: 'завершён', cancelled: 'отменён',
  };
  const c = colors[status] || 'var(--text-muted)';
  return (
    <span style={{
      padding: '1px 7px', fontSize: 12, fontWeight: 700,
      background: `${c}22`, color: c, borderRadius: 5, border: `1px solid ${c}55`,
    }}>{labels[status] || status}</span>
  );
}

/** Пилюля «Тай-брейк»: текущая партия стола — Армагеддон; ×N — сколько тай-брейков уже сыграно */
function TiebreakBadge({ count }: { count?: number }) {
  return (
    <span style={{
      padding: '1px 7px', fontSize: 11, fontWeight: 800, whiteSpace: 'nowrap',
      background: 'color-mix(in srgb, var(--danger) 12%, transparent)', color: 'var(--danger)',
      border: '1px solid color-mix(in srgb, var(--danger) 45%, transparent)', borderRadius: 5,
    }}>⚔ Тай-брейк{count ? ` ×${count}` : ''}</span>
  );
}

/** Клетка цвета стороны (⬜ / ⬛) — для шахмат */
function SideChip({ side, title }: { side: 'w' | 'b' | null | undefined; title?: string }) {
  if (side !== 'w' && side !== 'b') return <span style={{ display: 'inline-block', width: 13, flexShrink: 0 }} />;
  const white = side === 'w';
  return (
    <span title={title || (white ? 'белые' : 'чёрные')} style={{
      display: 'inline-block', width: 12, height: 12, borderRadius: 3, flexShrink: 0,
      background: white ? '#ffffff' : '#111111', border: '1px solid #9aa3b5',
    }} />
  );
}

/** «⬜ 2» в таблице — сколько партий сыграно белыми/чёрными */
function ColourChip({ white, count }: { white: boolean; count: number | undefined }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontVariantNumeric: 'tabular-nums' }}>
      <span style={{ width: 11, height: 11, borderRadius: 3, background: white ? '#ffffff' : '#111111', border: '1px solid #9aa3b5', display: 'inline-block' }} />
      {count ?? 0}
    </span>
  );
}

function isTablePlaying(tb: any): boolean {
  return tb?.status === 'playing' || tb?.status === 'active';
}

const judgeBtnStyle: CSSProperties = {
  marginTop: 8, width: '100%',
  padding: '6px 10px', fontSize: 12, fontWeight: 700, borderRadius: 6, cursor: 'pointer',
  background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)',
};

// ==================== ТУРНИРНОЕ ПОЛОЖЕНИЕ ====================

function StandingsTable({ t }: { t: any }) {
  const ps: any[] = t.participants || [];
  const isChess = t.gameModuleId === 'chess' || ps.some(p => (p.whiteCount ?? 0) + (p.blackCount ?? 0) > 0);
  const hasTie = ps.some(p => p.tiebreaks && typeof p.tiebreaks.buchholz === 'number');
  const hasByes = ps.some(p => (p.byes ?? 0) > 0);
  return (
    <div style={{ ...cardStyle, padding: 0, overflow: 'auto' }}>
      <div style={{ fontSize: 14, fontWeight: 700, padding: '16px 18px 10px' }}>
        Турнирное положение
        {hasTie && <span style={{ fontSize: 12, fontWeight: 500, opacity: 0.6, marginLeft: 10 }}>очки → Бухгольц → Бергер → победы</span>}
      </div>
      {ps.length === 0 ? (
        <div style={{ opacity: 0.6, fontSize: 14, padding: 16 }}>Нет данных</div>
      ) : (
        <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 560 }}>
          <thead>
            <tr style={thead}>
              <th style={th}>Место</th>
              <th style={th}>Ник</th>
              <th style={th} title="Сыграно партий">И</th>
              <th style={th} title="Победы / ничьи / поражения">О / Н / П</th>
              <th style={th}>Очки</th>
              {hasTie && <th style={th} title="Бухгольц — сумма очков соперников">Бхц</th>}
              {hasTie && <th style={th} title="Бергер — очки побеждённых соперников">Брг</th>}
              {isChess && <th style={th} title="Партий белыми">⬜ бел.</th>}
              {isChess && <th style={th} title="Партий чёрными">⬛ чёрн.</th>}
              {hasByes && <th style={th}>Байи</th>}
              {!isChess && <th style={th}>Счёт</th>}
              <th style={th}>Рейтинг</th>
              <th style={th}>Статус</th>
            </tr>
          </thead>
          <tbody>
            {ps.map((p: any, i: number) => (
              <tr key={p.userId} style={{ ...tbody, opacity: p.eliminated ? 0.55 : 1 }}>
                <td style={{ ...td, fontWeight: 700, color: (p.rank ?? i + 1) === 1 ? 'var(--warn)' : 'var(--text)' }}>{p.rank ?? i + 1}</td>
                <td style={td}>{p.nickname} <span style={{ opacity: 0.5 }}>#{p.userId}</span></td>
                <td style={{ ...td, fontVariantNumeric: 'tabular-nums' }}>{(p.wins ?? 0) + (p.draws ?? 0) + (p.losses ?? 0)}</td>
                <td style={{ ...td, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{p.wins ?? 0} / {p.draws ?? 0} / {p.losses ?? 0}</td>
                <td style={{ ...td, color: 'var(--accent)', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{fmtPoints(p.points)}</td>
                {hasTie && <td style={{ ...td, fontVariantNumeric: 'tabular-nums' }}>{fmtPoints(p.tiebreaks?.buchholz)}</td>}
                {hasTie && <td style={{ ...td, fontVariantNumeric: 'tabular-nums' }}>{fmtPoints(p.tiebreaks?.berger)}</td>}
                {isChess && <td style={td}><ColourChip white count={p.whiteCount} /></td>}
                {isChess && <td style={td}><ColourChip white={false} count={p.blackCount} /></td>}
                {hasByes && <td style={{ ...td, fontVariantNumeric: 'tabular-nums' }}>{p.byes ?? 0}</td>}
                {!isChess && <td style={td}>{p.totalScore ?? '—'}</td>}
                <td style={td}>{p.rating ?? '—'}</td>
                <td style={td}>
                  {p.eliminated
                    ? <span style={{ color: 'var(--danger)', fontSize: 12 }}>выбыл (место {p.outPlace ?? '—'})</span>
                    : <span style={{ color: 'var(--ok)', fontSize: 12 }}>{t.status === 'finished' ? 'завершил' : 'в игре'}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

// ==================== СУДЕЙСКОЕ РЕШЕНИЕ ====================

/** Судейское решение по играющему столу: POST /api/admin/tournaments/:id/tables/:tableId/result
 *  с { winnerUserId } или { draw: true }. Цвета — по whiteUserId стола (запасной вариант — side игрока). */
function JudgeModal({ t, table, onClose, onDone }: { t: any; table: any; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const players: any[] = table.players || [];
  const whiteId = table.whiteUserId ?? players.find(p => p.side === 'w')?.userId ?? null;
  const white = whiteId !== null ? players.find(p => p.userId === whiteId) : null;
  const black = players.find(p => p.userId !== whiteId);
  const options: Array<{ key: string; label: string; sub?: string; body: any; swatch?: 'w' | 'b'; dark?: boolean }> =
    white && black
      ? [
        { key: 'w', label: 'Победа белых', sub: white.nickname, body: { winnerUserId: white.userId }, swatch: 'w' },
        { key: 'b', label: 'Победа чёрных', sub: black.nickname, body: { winnerUserId: black.userId }, swatch: 'b', dark: true },
        { key: 'd', label: 'Ничья', sub: '½–½ каждому', body: { draw: true } },
      ]
      : [
        ...players.map(p => ({ key: String(p.userId), label: `Победа: ${p.nickname}`, body: { winnerUserId: p.userId } })),
        { key: 'd', label: 'Ничья', sub: '½–½ каждому', body: { draw: true } },
      ];

  async function decide(body: any) {
    setBusy(true);
    try {
      if (isAdminMockHash()) { toast('Судейское решение записано (мок, без сервера)', 'info'); onDone(); return; }
      await api(`/api/admin/tournaments/${t.id}/tables/${table.id}/result`, { method: 'POST', body: JSON.stringify(body) });
      toast('Судейское решение записано');
      onDone();
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  }

  const optStyle = (dark?: boolean): CSSProperties => ({
    flex: 1, padding: 12, borderRadius: 10, cursor: busy ? 'wait' : 'pointer', textAlign: 'left',
    display: 'flex', flexDirection: 'column', gap: 2,
    background: dark ? '#1b1b1f' : 'var(--surface-2)',
    color: dark ? '#ffffff' : 'var(--text)',
    border: dark ? '1px solid #444' : '1px solid var(--border)',
  });

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10000 }} onClick={onClose}>
      <div style={{ background: 'var(--surface)', padding: 22, borderRadius: 16, width: 440, maxWidth: '94vw', border: '1px solid var(--border)', boxShadow: 'var(--shadow)' }} onClick={e => e.stopPropagation()}>
        <div style={{ fontSize: 17, fontWeight: 700, marginBottom: 4 }}>⚖ Судейское решение · стол #{table.tableNumber}</div>
        <div style={{ fontSize: 13, opacity: 0.75, marginBottom: 14 }}>
          {table.tiebreak ? 'Стол играет тай-брейк (Армагеддон). ' : ''}
          Решение закроет партию и запишет результат в таблицу турнира.
        </div>
        <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
          {players.map((p: any) => (
            <span key={p.userId} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px', borderRadius: 8, background: 'var(--bg-deep)', fontSize: 13, fontWeight: 600 }}>
              <SideChip side={whiteId === null ? p.side : (p.userId === whiteId ? 'w' : 'b')} /> {p.nickname}
            </span>
          ))}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {options.map(o => (
            <button key={o.key} disabled={busy} onClick={() => decide(o.body)} style={optStyle(o.dark)}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 15, fontWeight: 700 }}>
                {o.swatch && <SideChip side={o.swatch} />}
                {o.label}
              </span>
              {o.sub && <span style={{ fontSize: 12, opacity: 0.75 }}>{o.sub}</span>}
            </button>
          ))}
        </div>
        <button onClick={onClose} disabled={busy} style={{ width: '100%', marginTop: 12, padding: 10, background: 'transparent', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 10, cursor: 'pointer', fontSize: 14 }}>
          Отмена
        </button>
      </div>
    </div>
  );
}

// ==================== РАУНДЫ / СЕТКА ====================

function TableCard({ tb, isChess, onJudge }: { tb: any; isChess: boolean; onJudge?: (tb: any) => void }) {
  const players: any[] = tb.players || [];
  const playing = isTablePlaying(tb);
  const bye = players.length <= 1 && !playing;
  return (
    <div style={{
      padding: 10, background: 'var(--bg-deep)', borderRadius: 10,
      border: '1px solid var(--surface-2)', minWidth: 180, flex: 1,
      opacity: tb.status === 'cancelled' ? 0.5 : 1,
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, gap: 6, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 12, fontWeight: 700 }}>Стол #{tb.tableNumber}</div>
        <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
          {tb.tiebreak && <TiebreakBadge count={tb.rematchCount} />}
          {tb.joinCode && (
            <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--warn)', background: 'color-mix(in srgb, var(--warn) 12%, transparent)', border: '1px solid color-mix(in srgb, var(--warn) 40%, transparent)', borderRadius: 5, padding: '1px 6px' }}>
              код {tb.joinCode}
            </span>
          )}
        </div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6, flexWrap: 'wrap' }}>
        <TableStatusBadge status={tb.status} />
        {tb.scoreText && <b style={{ fontSize: 13, fontVariantNumeric: 'tabular-nums' }}>{tb.scoreText}</b>}
        {!tb.tiebreak && (tb.rematchCount ?? 0) > 0 && <span style={{ fontSize: 11, opacity: 0.65 }}>тай-брейков: {tb.rematchCount}</span>}
      </div>
      {players.map((p: any) => (
        <div key={p.userId} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, padding: '3px 0', opacity: p.place != null ? 1 : 0.85 }}>
          {isChess && <SideChip side={p.side} />}
          <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {p.place != null && <b style={{ color: p.place === 1 && !p.draw ? 'var(--ok)' : 'var(--violet)', marginRight: 4 }}>{p.place}</b>}
            {p.nickname}
            {p.draw && <span style={{ opacity: 0.6 }}> · ничья</span>}
          </span>
          <span style={{ color: 'var(--accent)', fontWeight: 600, marginLeft: 6, fontVariantNumeric: 'tabular-nums' }}>{fmtPoints(p.points)}</span>
        </div>
      ))}
      {players.length === 0 && <div style={{ fontSize: 12, opacity: 0.6 }}>Стол пуст</div>}
      {bye && <div style={{ fontSize: 12, opacity: 0.75, marginTop: 4 }}>Бай — свободный тур</div>}
      {isChess && playing && players.length === 2 && onJudge && (
        <button onClick={() => onJudge(tb)} style={judgeBtnStyle}>⚖ Судейское решение</button>
      )}
    </div>
  );
}

function BracketMatch({ m, t, tb, onJudge }: { m: any; t: any; tb: any; onJudge?: (tb: any) => void }) {
  const seeds = new Map<number, number>((t.bracket?.seeds || []).map((s: any) => [s.userId, s.seed]));
  const nick = (uid: number | null | undefined) => {
    if (uid == null) return null;
    return t.participants.find((p: any) => p.userId === uid)?.nickname ?? `#${uid}`;
  };
  const playing = isTablePlaying(tb);
  const slots: Array<number | null> = m.players || [null, null];
  const filled = slots.filter((x: number | null) => x != null).length;
  // Бай — только первый тур с одним известным сеяным (свободный тур). В поздних турах
  // один известный игрок означает, что соседняя пара ещё не сыграна: это не бай.
  const bye = filled === 1 && (m.scoreText === 'бай' || tb?.scoreText === 'бай' || (m.roundNumber === 1 && tb == null));
  const finished = tb?.status === 'finished' || m.winnerUserId != null;
  const connector = (top: boolean): CSSProperties => ({
    position: 'absolute', left: -16, width: 15, height: 1, background: 'var(--border-strong)',
    ...(top ? { top: 0 } : { bottom: 0 }),
  });
  return (
    <div style={{
      position: 'relative', padding: 10, borderRadius: 12, background: 'var(--bg-deep)', border: '1px solid var(--surface-2)',
      borderLeft: playing ? '3px solid var(--ok)' : undefined, flex: '0 0 auto',
    }}>
      {m.roundNumber > 1 && (
        <>
          <span style={connector(true)} />
          <span style={connector(false)} />
          <span style={{ position: 'absolute', left: -16, top: 0, bottom: 0, width: 1, background: 'var(--border-strong)' }} />
          <span style={{ position: 'absolute', left: -16, top: '50%', width: 15, height: 1, background: 'var(--border-strong)' }} />
        </>
      )}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, marginBottom: 6 }}>
        <span style={{ fontSize: 11, fontWeight: 700, opacity: 0.8 }}>Стол #{m.tableNumber}</span>
        <span style={{ display: 'flex', gap: 4 }}>
          {tb?.tiebreak && <TiebreakBadge count={tb.rematchCount} />}
          {bye && <span style={{ fontSize: 11, opacity: 0.8, background: 'var(--surface-2)', padding: '1px 6px', borderRadius: 5 }}>бай</span>}
        </span>
      </div>
      {slots.map((uid, i) => {
        const isWinner = uid != null && m.winnerUserId === uid;
        const lost = finished && uid != null && !isWinner;
        const seed = uid != null ? seeds.get(uid) : undefined;
        return (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, padding: '3px 0', opacity: lost ? 0.5 : 1 }}>
            <span style={{ width: 18, fontSize: 11, opacity: 0.6, fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>{seed != null ? `#${seed}` : ''}</span>
            <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: isWinner ? 800 : 500, color: isWinner ? 'var(--ok)' : 'var(--text)' }}>
              {uid == null ? (bye ? 'Бай' : '—') : nick(uid)}
            </span>
            {isWinner && <span style={{ color: 'var(--ok)', fontWeight: 800 }}>✓</span>}
          </div>
        );
      })}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
        <TableStatusBadge status={tb?.status || (finished ? 'finished' : 'waiting')} />
        {m.scoreText && <b style={{ fontSize: 12, fontVariantNumeric: 'tabular-nums' }}>{m.scoreText}</b>}
        {!m.scoreText && tb?.scoreText && <b style={{ fontSize: 12 }}>{tb.scoreText}</b>}
      </div>
      {onJudge && playing && filled === 2 && (
        <button onClick={() => onJudge(tb)} style={judgeBtnStyle}>⚖ Судейское решение</button>
      )}
    </div>
  );
}

function BracketView({ t, tablesById, onJudge }: { t: any; tablesById: Map<number, any>; onJudge?: (tb: any) => void }) {
  const b = t.bracket;
  const byRound = new Map<number, any[]>();
  for (const m of b?.matches || []) {
    const r = m.roundNumber ?? 1;
    if (!byRound.has(r)) byRound.set(r, []);
    byRound.get(r)!.push(m);
  }
  const rounds = [...byRound.keys()].sort((a, c) => a - c);
  const last = rounds.length;
  const roundName = (r: number) => (r === last ? 'Финал' : r === last - 1 ? 'Полуфинал' : r === last - 2 ? 'Четвертьфинал' : `Тур ${r}`);
  return (
    <div>
      <div style={{ fontSize: 12, opacity: 0.7, marginBottom: 10 }}>
        Посев по рейтингу: {b?.seeds?.length ?? 0} участников, размер сетки {b?.size ?? '—'}. Байи получают верхние сеяные; победители соседних пар встречаются в следующем туре.
      </div>
      <div style={{ display: 'flex', gap: 32, overflowX: 'auto', paddingBottom: 8, alignItems: 'stretch' }}>
        {rounds.map(r => (
          <div key={r} style={{ display: 'flex', flexDirection: 'column', minWidth: 236, flex: '1 0 236px', gap: 10 }}>
            <div style={{ textAlign: 'center', fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', letterSpacing: 0.04, textTransform: 'uppercase' }}>
              {roundName(r)}
            </div>
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-around', gap: 12 }}>
              {(byRound.get(r) || []).map((m: any) => (
                <BracketMatch key={m.tableId ?? `${r}-${m.tableNumber}`} m={m} t={t} tb={tablesById.get(m.tableId)} onJudge={onJudge} />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function ProgressSection({ tournament: t, tablesById, onJudge }: { tournament: any; tablesById: Map<number, any>; onJudge?: (tb: any) => void }) {
  const isElim = isElimFormat(t.format);
  const isChess = t.gameModuleId === 'chess';
  const hasBracket = !!t.bracket && Array.isArray(t.bracket.matches) && t.bracket.matches.length > 0;
  const rounds: any[] = t.rounds || [];
  return (
    <div style={{ marginTop: 16 }}>
      <StandingsTable t={t} />
      <div style={{ fontSize: 14, fontWeight: 700, margin: '16px 0 8px' }}>
        {hasBracket ? 'Сетка' : isElim ? 'Сетка по турам' : 'Раунды'}
      </div>
      {rounds.length === 0 && !hasBracket && (
        <div style={{ ...cardStyle, opacity: 0.55, fontSize: 14 }}>Сетка ещё не сформирована</div>
      )}
      {hasBracket && <BracketView t={t} tablesById={tablesById} onJudge={onJudge} />}
      {!hasBracket && rounds.length > 0 && (
        <div style={{ display: 'flex', gap: 12, overflowX: 'auto', paddingBottom: 8, alignItems: isElim ? 'stretch' : 'flex-start' }}>
          {rounds.map((r: any) => (
            <div key={r.roundNumber} style={{
              ...cardStyle,
              minWidth: isElim ? 220 : 320,
              maxWidth: isElim ? 220 : undefined,
              flex: isElim ? '0 0 auto' : '1 0 320px',
              display: 'flex', flexDirection: 'column', gap: 8,
              borderColor: isTablePlaying(r) ? 'rgba(74,222,128,0.4)' : 'var(--border-soft)',
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <div style={{ fontSize: 14, fontWeight: 700 }}>
                  {isElim ? `Тур ${r.roundNumber}` : `Раунд ${r.roundNumber}`}
                </div>
                <RoundStatusBadge status={r.status} />
              </div>
              {(r.tables || []).map((tb: any) => <TableCard key={tb.id} tb={tb} isChess={isChess} onJudge={onJudge} />)}
              {(r.tables || []).length === 0 && <div style={{ fontSize: 12, opacity: 0.6 }}>Столов нет</div>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ==================== СТИЛИ ====================

const cardStyle: CSSProperties = { background: 'linear-gradient(145deg, var(--surface) 0%, var(--bg-deep) 100%)', border: '1px solid var(--border-soft)', borderRadius: 18, padding: 18 };
const thead: CSSProperties = { textAlign: 'left', fontSize: 12 };
const tbody: CSSProperties = { borderTop: '1px solid var(--surface-2)', fontSize: 12 };
const th: CSSProperties = { padding: '8px 10px', fontWeight: 600 };
const td: CSSProperties = { padding: '9px 10px' };
const inp = (w?: number): CSSProperties => ({ padding: 10, fontSize: 14, background: 'var(--bg-deep)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 9, outline: 'none', width: w ?? '100%' });
const btn: CSSProperties = { padding: '10px 18px', fontSize: 14, fontWeight: 700, background: 'linear-gradient(90deg,var(--accent),var(--violet))', color: 'var(--accent-text)', border: 'none', borderRadius: 9, cursor: 'pointer' };
const sBtn: CSSProperties = { padding: '6px 10px', fontSize: 12, fontWeight: 700, background: 'var(--accent)', color: 'var(--on-accent)', border: 'none', borderRadius: 6, cursor: 'pointer' };
