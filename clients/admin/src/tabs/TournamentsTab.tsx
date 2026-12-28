import { useEffect, useState, type CSSProperties } from 'react';
import { api } from '../api';
import { toast } from '../components/Toast';

export function TournamentsTab() {
  const [list, setList] = useState<any[]>([]);
  const [modules, setModules] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [showNew, setShowNew] = useState(false);

  async function load() {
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

const FORMAT_OPTIONS: Array<{ value: string; label: string; hint: string }> = [
  { value: 'rounds', label: 'Турнирная таблица', hint: 'классика — раунды и общая таблица очков' },
  { value: 'swiss', label: 'Швейцарская система', hint: 'швейцарка для 50+ игроков' },
  { value: 'single_elim', label: 'Сетка на вылет', hint: 'сетки для 1на1 и столов' },
  { value: 'double_elim', label: 'Двойное выбывание', hint: 'проигравшие попадают в нижнюю сетку' },
];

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

function NewTournament({ modules, onCreated }: any) {
  const [name, setName] = useState('');
  const [moduleId, setModuleId] = useState('');
  const [rounds, setRounds] = useState('3');
  const [format, setFormat] = useState('rounds');

  useEffect(() => { if (modules[0]) setModuleId(modules[0].id); }, [modules]);

  async function create() {
    if (!name.trim() || !moduleId) return toast('Заполни поля', 'error');
    try {
      const r = await api('/api/admin/tournaments', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(), gameModuleId: moduleId,
          roundsPlanned: parseInt(rounds, 10) || 3,
          format,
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
      <button onClick={create} style={{ ...btn, marginTop: 12 }}>Создать</button>
    </div>
  );
}

function TournamentDetail({ id, onBack }: any) {
  const [t, setT] = useState<any>(null);
  const [users, setUsers] = useState<any[]>([]);
  const [selUser, setSelUser] = useState('');

  async function load() {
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
      await api(`/api/admin/tournaments/${id}/participants`, { method: 'POST', body: JSON.stringify({ userId: parseInt(selUser, 10) }) });
      setSelUser(''); await load();
    } catch (e: any) { toast(e.message, 'error'); }
  }
  async function removeParticipant(uid: number) {
    try {
      await api(`/api/admin/tournaments/${id}/participants/${uid}`, { method: 'DELETE' });
      await load();
    } catch (e: any) { toast(e.message, 'error'); }
  }
  async function start() {
    if (!confirm('Запустить турнир? Сетка сформируется автоматически.')) return;
    try { await api(`/api/admin/tournaments/${id}/start`, { method: 'POST' }); await load(); }
    catch (e: any) { toast(e.message, 'error'); }
  }
  async function advance() {
    try { await api(`/api/admin/tournaments/${id}/advance`, { method: 'POST' }); await load(); }
    catch (e: any) { toast(e.message, 'error'); }
  }
  async function cancel() {
    if (!confirm('Отменить турнир? Все активные столы будут закрыты.')) return;
    try { await api(`/api/admin/tournaments/${id}/cancel`, { method: 'POST', body: JSON.stringify({ reason: 'cancelled' }) }); await load(); }
    catch (e: any) { toast(e.message, 'error'); }
  }

  if (!t) return <div>Загрузка…</div>;

  return (
    <div>
      <button onClick={onBack} style={{ padding: '8px 14px', background: 'transparent', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 10, cursor: 'pointer', marginBottom: 16 }}>← Назад</button>
      <h1 style={{ fontSize: 26, marginBottom: 8 }}>{t.name}</h1>
      <div style={{ fontSize: 14, opacity: 0.6, marginBottom: 20, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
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
      </div>

      <div style={{ display: 'flex', gap: 8, marginBottom: 20, flexWrap: 'wrap' }}>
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
          <button onClick={advance} style={{ ...btn, background: 'linear-gradient(90deg,var(--orange),var(--pink))' }}>⏭ Принудительно следующий раунд</button>
        )}
        {(t.status === 'draft' || t.status === 'active') && (
          <button onClick={cancel} style={{ ...btn, background: 'var(--danger)' }}>Отменить</button>
        )}
      </div>

      <div style={cardStyle}>
        <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 10 }}>Участники ({t.participants.length})</div>
        {t.participants.length === 0 && <div style={{ opacity: 0.6, fontSize: 14 }}>Пока никого</div>}
        {t.participants.map((p: any, i: number) => (
          <div key={p.userId} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 0', borderBottom: '1px solid var(--surface-2)', fontSize: 14 }}>
            <div>
              <b>#{i + 1}</b> {p.nickname} <span style={{ opacity: 0.6 }}>#{p.userId}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span style={{ color: 'var(--accent)', fontWeight: 700 }}>{p.points} очк.</span>
              <span style={{ opacity: 0.6 }}>{p.wins} побед</span>
              {t.status === 'draft' && <button onClick={() => removeParticipant(p.userId)} style={{ ...sBtn, background: 'var(--danger)' }}>✕</button>}
            </div>
          </div>
        ))}
      </div>

      {t.status !== 'draft' && <ProgressSection tournament={t} />}
    </div>
  );
}

// ==================== ПРОГРЕСС ТУРНИРА ====================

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

function RoundStatusBadge({ status }: { status: string }) {
  const colors: Record<string, string> = {
    pending: 'var(--text-muted)', active: 'var(--ok)', finished: 'var(--accent)', cancelled: 'var(--danger)',
  };
  const labels: Record<string, string> = {
    pending: 'ожидается', active: 'идёт', finished: 'завершён', cancelled: 'отменён',
  };
  const c = colors[status] || 'var(--text-muted)';
  return (
    <span style={{
      padding: '2px 8px', fontSize: 12, fontWeight: 700,
      background: `${c}22`, color: c, borderRadius: 6, border: `1px solid ${c}55`,
    }}>{labels[status] || status}</span>
  );
}

function TableCard({ tb }: { tb: any }) {
  return (
    <div style={{
      padding: 10, background: 'var(--bg-deep)', borderRadius: 10,
      border: '1px solid var(--surface-2)', minWidth: 180, flex: 1,
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
        <div style={{ fontSize: 12, fontWeight: 700 }}>Стол #{tb.tableNumber}</div>
        {tb.joinCode && (
          <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--warn)', background: 'rgba(250,204,21,0.12)', border: '1px solid rgba(250,204,21,0.4)', borderRadius: 5, padding: '1px 6px' }}>
            код {tb.joinCode}
          </span>
        )}
      </div>
      <div style={{ marginBottom: 6 }}><TableStatusBadge status={tb.status} /></div>
      {tb.players.map((p: any) => (
        <div key={p.userId} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '2px 0', opacity: p.place != null ? 1 : 0.75 }}>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 110 }}>
            {p.place != null && <b style={{ color: p.place === 1 ? 'var(--ok)' : 'var(--violet)', marginRight: 4 }}>{p.place}</b>}
            {p.nickname}
          </span>
          <span style={{ color: 'var(--accent)', fontWeight: 600, marginLeft: 6 }}>{p.points}</span>
        </div>
      ))}
      {tb.players.length === 0 && <div style={{ fontSize: 12, opacity: 0.6 }}>Стол пуст</div>}
    </div>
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

function ProgressSection({ tournament: t }: { tournament: any }) {
  const isElim = t.format === 'single_elim' || t.format === 'double_elim';
  return (
    <div style={{ marginTop: 16 }}>
      {/* Таблица мест */}
      <div style={cardStyle}>
        <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 12 }}>Турнирное положение</div>
        {t.participants.length === 0 ? (
          <div style={{ opacity: 0.6, fontSize: 14 }}>Нет данных</div>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={thead}>
                <th style={th}>Место</th>
                <th style={th}>Ник</th>
                <th style={th}>Очки</th>
                <th style={th}>Победы</th>
                <th style={th}>Поражения</th>
                <th style={th}>Счёт</th>
                <th style={th}>Рейтинг</th>
                <th style={th}>Статус</th>
              </tr>
            </thead>
            <tbody>
              {t.participants.map((p: any, i: number) => (
                <tr key={p.userId} style={{
                  ...tbody,
                  opacity: p.eliminated ? 0.55 : 1,
                }}>
                  <td style={{ ...td, fontWeight: 700, color: (p.rank ?? i + 1) === 1 ? 'var(--warn)' : 'var(--text)' }}>
                    {p.rank ?? i + 1}
                  </td>
                  <td style={td}>
                    {p.nickname} <span style={{ opacity: 0.6 }}>#{p.userId}</span>
                  </td>
                  <td style={{ ...td, color: 'var(--accent)', fontWeight: 700 }}>{p.points}</td>
                  <td style={td}>{p.wins}</td>
                  <td style={td}>{p.losses}</td>
                  <td style={td}>{p.totalScore}</td>
                  <td style={td}>{p.rating}</td>
                  <td style={td}>
                    {p.eliminated
                      ? <span style={{ color: 'var(--danger)', fontSize: 12 }}>выбыл (место {p.outPlace ?? '—'})</span>
                      : <span style={{ color: 'var(--ok)', fontSize: 12 }}>в игре</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Раунды / сетка */}
      <div style={{ fontSize: 14, fontWeight: 700, margin: '16px 0 8px' }}>
        {isElim ? 'Сетка' : 'Раунды'}
      </div>
      {t.rounds.length === 0 && (
        <div style={{ ...cardStyle, opacity: 0.55, fontSize: 14 }}>Сетка ещё не сформирована</div>
      )}
      {t.rounds.length > 0 && (
        <div style={{
          display: 'flex', gap: 12, overflowX: 'auto', paddingBottom: 8,
          alignItems: isElim ? 'stretch' : 'flex-start',
        }}>
          {t.rounds.map((r: any) => (
            <div key={r.roundNumber} style={{
              ...cardStyle,
              minWidth: isElim ? 220 : 320,
              maxWidth: isElim ? 220 : undefined,
              flex: isElim ? '0 0 auto' : '1 0 320px',
              display: 'flex', flexDirection: 'column', gap: 8,
              borderColor: r.status === 'active' ? 'rgba(74,222,128,0.4)' : 'var(--border-soft)',
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <div style={{ fontSize: 14, fontWeight: 700 }}>
                  {isElim ? `R${r.roundNumber}` : `Раунд ${r.roundNumber}`}
                </div>
                <RoundStatusBadge status={r.status} />
              </div>
              {r.tables.map((tb: any) => <TableCard key={tb.id} tb={tb} />)}
              {r.tables.length === 0 && <div style={{ fontSize: 12, opacity: 0.6 }}>Столов нет</div>}
            </div>
          ))}
        </div>
      )}
    </div>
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

const cardStyle: CSSProperties = { background: 'linear-gradient(145deg, var(--surface) 0%, var(--bg-deep) 100%)', border: '1px solid var(--border-soft)', borderRadius: 18, padding: 18 };
const thead: CSSProperties = { textAlign: 'left', fontSize: 12 };
const tbody: CSSProperties = { borderTop: '1px solid var(--surface-2)', fontSize: 12 };
const th: CSSProperties = { padding: '8px 10px', fontWeight: 600 };
const td: CSSProperties = { padding: '9px 10px' };
const inp = (w?: number): CSSProperties => ({ padding: 10, fontSize: 14, background: 'var(--bg-deep)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 9, outline: 'none', width: w ?? '100%' });
const btn: CSSProperties = { padding: '10px 18px', fontSize: 14, fontWeight: 700, background: 'linear-gradient(90deg,var(--accent),var(--violet))', color: 'var(--accent-text)', border: 'none', borderRadius: 9, cursor: 'pointer' };
const sBtn: CSSProperties = { padding: '6px 10px', fontSize: 12, fontWeight: 700, background: 'var(--accent)', color: 'var(--on-accent)', border: 'none', borderRadius: 6, cursor: 'pointer' };