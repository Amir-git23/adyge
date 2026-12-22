import { useEffect, useState, type CSSProperties } from 'react';
import { api } from '../api';

export function TournamentScreen({ onBack }: { onBack: () => void }) {
  const [list, setList] = useState<any[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [details, setDetails] = useState<any>(null);

  async function loadList() {
    const d = await api('/api/tournaments');
    setList(d.tournaments || []);
  }
  useEffect(() => { loadList(); }, []);

  async function loadDetails(id: number) {
    const d = await api(`/api/tournaments/${id}`);
    setDetails(d.tournament);
  }
  useEffect(() => {
    if (selected !== null) loadDetails(selected);
    const t = setInterval(() => { if (selected !== null) loadDetails(selected); }, 4000);
    return () => clearInterval(t);
  }, [selected]);

  async function join(id: number) {
    try {
      await api(`/api/tournaments/${id}/join`, { method: 'POST' });
      await loadDetails(id);
      await loadList();
    } catch (e: any) { alert(e.message); }
  }
  async function leave(id: number) {
    try {
      await api(`/api/tournaments/${id}/leave`, { method: 'POST' });
      await loadDetails(id);
      await loadList();
    } catch (e: any) { alert(e.message); }
  }

  if (selected !== null && details) {
    return (
      <div style={{ padding: 16 }}>
        <button onClick={() => { setSelected(null); setDetails(null); }} style={backBtn}>← Назад</button>
        <h2 style={{ fontSize: 20, margin: '12px 0 4px' }}>{details.name}</h2>
        <div style={{ fontSize: 12, opacity: 0.6, marginBottom: 14 }}>
          {details.gameName} · раунд {details.currentRound} / {details.roundsPlanned} · {details.status}
        </div>

        {details.status === 'draft' && (
          <button
            onClick={() => {
              const uid = details.participants?.find((p: any) => p.isMe);
              if (uid) leave(details.id); else join(details.id);
            }}
            style={{ ...btn, width: '100%', background: 'linear-gradient(90deg,var(--accent),var(--gradient))' }}>
            Участвовать
          </button>
        )}

        <h3 style={{ fontSize: 15, marginTop: 20, marginBottom: 10 }}>Участники ({details.participants.length})</h3>
        <div style={{ background: 'var(--card-bg)', borderRadius: 12, padding: 12, border: '1px solid var(--card-border)' }}>
          {details.participants.map((p: any, i: number) => (
            <div key={p.userId} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--card-border)', fontSize: 13 }}>
              <span>#{i + 1} {p.nickname}</span>
              <span style={{ color: 'var(--accent)', fontWeight: 700 }}>{p.points} очк.</span>
            </div>
          ))}
        </div>

        {details.rounds.map((r: any) => (
          <div key={r.roundNumber} style={{ marginTop: 16 }}>
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>Раунд {r.roundNumber} ({r.status})</div>
            {r.tables.map((tb: any) => (
              <div key={tb.id} style={{ padding: 10, background: 'var(--card-bg)', borderRadius: 8, marginBottom: 6, fontSize: 12, border: '1px solid var(--card-border)' }}>
                <div style={{ fontWeight: 700 }}>Стол #{tb.tableNumber}{tb.joinCode ? ` · код ${tb.joinCode}` : ''}</div>
                {tb.players.map((p: any) => (
                  <div key={p.userId} style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>{p.nickname}</span>
                    <span style={{ opacity: 0.7 }}>место: {p.place ?? '—'}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        ))}
      </div>
    );
  }

  return (
    <div style={{ padding: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <h1 style={{ fontSize: 22, margin: 0 }}>Турниры</h1>
        <button onClick={onBack} style={backBtn}>← Назад</button>
      </div>
      {list.length === 0 && <div style={{ padding: 20, background: 'var(--card-bg)', borderRadius: 12, opacity: 0.7 }}>Турниров пока нет</div>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {list.map(t => (
          <button key={t.id} onClick={() => setSelected(t.id)} style={{
            padding: 14, background: 'var(--card-bg)',
            borderRadius: 'var(--radius)', border: '1px solid var(--card-border)',
            textAlign: 'left', color: 'var(--text)', cursor: 'pointer',
            display: 'flex', alignItems: 'center', gap: 12,
          }}>
            <div style={{ fontSize: 28 }}>🏆</div>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 700, fontSize: 14 }}>{t.name}</div>
              <div style={{ fontSize: 11, opacity: 0.65, marginTop: 2 }}>
                {t.status === 'active' ? `Раунд ${t.currentRound}/${t.roundsPlanned}` : 'Скоро начнётся'}
                {' · '}{t.participantsCount} участн.
              </div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

const backBtn: CSSProperties = { padding: '8px 14px', background: 'transparent', color: 'var(--text)', border: '1px solid var(--card-border)', borderRadius: 10, cursor: 'pointer' };
const btn: CSSProperties = { padding: '12px 20px', fontSize: 14, fontWeight: 700, background: 'linear-gradient(90deg,#22d3ee,#8b5cf6)', color: '#fff', border: 'none', borderRadius: 10, cursor: 'pointer' };