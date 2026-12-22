import { useEffect, useState, type CSSProperties } from 'react';
import { api } from '../api';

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
        {list.length === 0 && <div style={{ padding: 16, opacity: 0.5, fontSize: 13 }}>Турниров нет</div>}
      </div>
    </div>
  );
}

function NewTournament({ modules, onCreated }: any) {
  const [name, setName] = useState('');
  const [moduleId, setModuleId] = useState('');
  const [rounds, setRounds] = useState('3');

  useEffect(() => { if (modules[0]) setModuleId(modules[0].id); }, [modules]);

  async function create() {
    if (!name.trim() || !moduleId) return alert('Заполни поля');
    try {
      const r = await api('/api/admin/tournaments', {
        method: 'POST',
        body: JSON.stringify({ name: name.trim(), gameModuleId: moduleId, roundsPlanned: parseInt(rounds, 10) || 3 }),
      });
      alert(`Турнир создан (#${r.id})`);
      onCreated();
    } catch (e: any) { alert(e.message); }
  }

  return (
    <div style={{ ...cardStyle, marginBottom: 20, border: '1px solid #22d3ee55' }}>
      <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 14 }}>Новый турнир</div>
      <div style={{ display: 'grid', gridTemplateColumns: '2fr 2fr 1fr', gap: 8 }}>
        <input placeholder="Название (Вечерний турнир)" value={name} onChange={e => setName(e.target.value)} style={inp()} />
        <select value={moduleId} onChange={e => setModuleId(e.target.value)} style={inp()}>
          {modules.map((m: any) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        <input placeholder="Раундов" type="number" value={rounds} onChange={e => setRounds(e.target.value)} style={inp()} />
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
    } catch (e: any) { alert(e.message); }
  }
  useEffect(() => { load(); }, [id]);

  async function addParticipant() {
    if (!selUser) return;
    try {
      await api(`/api/admin/tournaments/${id}/participants`, { method: 'POST', body: JSON.stringify({ userId: parseInt(selUser, 10) }) });
      setSelUser(''); await load();
    } catch (e: any) { alert(e.message); }
  }
  async function removeParticipant(uid: number) {
    try {
      await api(`/api/admin/tournaments/${id}/participants/${uid}`, { method: 'DELETE' });
      await load();
    } catch (e: any) { alert(e.message); }
  }
  async function start() {
    if (!confirm('Запустить турнир? Сетка сформируется автоматически.')) return;
    try { await api(`/api/admin/tournaments/${id}/start`, { method: 'POST' }); await load(); }
    catch (e: any) { alert(e.message); }
  }
  async function advance() {
    try { await api(`/api/admin/tournaments/${id}/advance`, { method: 'POST' }); await load(); }
    catch (e: any) { alert(e.message); }
  }
  async function cancel() {
    if (!confirm('Отменить турнир? Все активные столы будут закрыты.')) return;
    try { await api(`/api/admin/tournaments/${id}/cancel`, { method: 'POST', body: JSON.stringify({ reason: 'cancelled' }) }); await load(); }
    catch (e: any) { alert(e.message); }
  }

  if (!t) return <div>Загрузка…</div>;

  return (
    <div>
      <button onClick={onBack} style={{ padding: '8px 14px', background: 'transparent', color: '#e8ecf5', border: '1px solid #242b52', borderRadius: 10, cursor: 'pointer', marginBottom: 16 }}>← Назад</button>
      <h1 style={{ fontSize: 26, marginBottom: 4 }}>{t.name}</h1>
      <div style={{ fontSize: 13, opacity: 0.6, marginBottom: 20 }}>
        {t.gameName} · раунд {t.currentRound} / {t.roundsPlanned} · <StatusBadge status={t.status} />
      </div>

      <div style={{ display: 'flex', gap: 8, marginBottom: 20, flexWrap: 'wrap' }}>
        {t.status === 'draft' && (
          <>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', padding: 10, background: '#12172e', borderRadius: 10 }}>
              <select value={selUser} onChange={e => setSelUser(e.target.value)} style={inp(220)}>
                <option value="">— выбрать игрока —</option>
                {users.filter((u: any) => !t.participants.find((p: any) => p.userId === u.id)).map((u: any) => (
                  <option key={u.id} value={u.id}>{u.nickname} (#{u.id})</option>
                ))}
              </select>
              <button onClick={addParticipant} disabled={!selUser} style={sBtn}>Добавить</button>
            </div>
            <button onClick={start} style={{ ...btn, background: 'linear-gradient(90deg,#4ade80,#22d3ee)' }}>🚀 Запустить турнир</button>
          </>
        )}
        {t.status === 'active' && (
          <button onClick={advance} style={{ ...btn, background: 'linear-gradient(90deg,#f59e0b,#ec4899)' }}>⏭ Принудительно следующий раунд</button>
        )}
        {(t.status === 'draft' || t.status === 'active') && (
          <button onClick={cancel} style={{ ...btn, background: '#f87171' }}>Отменить</button>
        )}
      </div>

      <div style={cardStyle}>
        <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 10 }}>Участники ({t.participants.length})</div>
        {t.participants.length === 0 && <div style={{ opacity: 0.5, fontSize: 13 }}>Пока никого</div>}
        {t.participants.map((p: any, i: number) => (
          <div key={p.userId} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 0', borderBottom: '1px solid #1a2040', fontSize: 13 }}>
            <div>
              <b>#{i + 1}</b> {p.nickname} <span style={{ opacity: 0.5 }}>#{p.userId}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span style={{ color: '#22d3ee', fontWeight: 700 }}>{p.points} очк.</span>
              <span style={{ opacity: 0.6 }}>{p.wins} побед</span>
              {t.status === 'draft' && <button onClick={() => removeParticipant(p.userId)} style={{ ...sBtn, background: '#f87171' }}>✕</button>}
            </div>
          </div>
        ))}
      </div>

      {t.rounds.map((r: any) => (
        <div key={r.roundNumber} style={{ ...cardStyle, marginTop: 16 }}>
          <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 10 }}>
            Раунд {r.roundNumber} <span style={{ fontSize: 11, opacity: 0.6, fontWeight: 400 }}>({r.status})</span>
          </div>
          {r.tables.map((tb: any) => (
            <div key={tb.id} style={{ padding: 10, marginBottom: 8, background: '#0a0e1f', borderRadius: 8, fontSize: 12 }}>
              <div style={{ fontWeight: 700, marginBottom: 4 }}>
                Стол #{tb.tableNumber} · {tb.status}
                {tb.joinCode && <> · код <b style={{ color: '#facc15' }}>{tb.joinCode}</b></>}
              </div>
              {tb.players.map((p: any) => (
                <div key={p.userId} style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>{p.nickname}</span>
                  <span style={{ opacity: 0.7 }}>место: {p.place ?? '—'} · {p.points} очк.</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const colors: Record<string, string> = {
    draft: '#94a3b8', active: '#4ade80', finished: '#22d3ee', cancelled: '#f87171',
  };
  const labels: Record<string, string> = {
    draft: 'черновик', active: 'идёт', finished: 'завершён', cancelled: 'отменён',
  };
  return (
    <span style={{ padding: '2px 8px', fontSize: 10, fontWeight: 700, background: `${colors[status]}22`, color: colors[status], borderRadius: 6, border: `1px solid ${colors[status]}55` }}>
      {labels[status] || status}
    </span>
  );
}

const cardStyle: CSSProperties = { background: 'linear-gradient(145deg, #12172e 0%, #0d1124 100%)', border: '1px solid #1f2544', borderRadius: 18, padding: 18 };
const thead: CSSProperties = { textAlign: 'left', opacity: 0.6, fontSize: 11 };
const tbody: CSSProperties = { borderTop: '1px solid #1a2040', fontSize: 12 };
const th: CSSProperties = { padding: '8px 10px', fontWeight: 600 };
const td: CSSProperties = { padding: '9px 10px' };
const inp = (w?: number): CSSProperties => ({ padding: 10, fontSize: 13, background: '#0a0e1f', color: '#e8ecf5', border: '1px solid #242b52', borderRadius: 9, outline: 'none', width: w ?? '100%' });
const btn: CSSProperties = { padding: '10px 18px', fontSize: 13, fontWeight: 700, background: 'linear-gradient(90deg,#22d3ee,#8b5cf6)', color: '#fff', border: 'none', borderRadius: 9, cursor: 'pointer' };
const sBtn: CSSProperties = { padding: '6px 10px', fontSize: 11, fontWeight: 700, background: '#22d3ee', color: '#070912', border: 'none', borderRadius: 6, cursor: 'pointer' };