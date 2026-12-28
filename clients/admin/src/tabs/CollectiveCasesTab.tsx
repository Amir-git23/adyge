import { useEffect, useState, type CSSProperties } from 'react';
import { api } from '../api';
import { toast } from '../components/Toast';

export function CollectiveCasesTab() {
  const [list, setList] = useState<any[]>([]);
  const [rooms, setRooms] = useState<any[]>([]);
  const [cases, setCases] = useState<any[]>([]);
  const [showNew, setShowNew] = useState(false);

  async function load() {
    const [l, r, c] = await Promise.all([
      api('/api/admin/collective-cases'),
      api('/api/admin/rooms'),
      api('/api/admin/cases'),
    ]);
    setList(l.collectiveCases); setRooms(r.rooms); setCases(c.cases);
  }
  useEffect(() => { load(); }, []);

  async function cancel(id: number) {
    if (!confirm('Отменить коллективный кейс? Ключи вернутся участникам.')) return;
    try { await api(`/api/admin/collective-cases/${id}/cancel`, { method: 'POST' }); await load(); }
    catch (e: any) { toast(e.message, 'error'); }
  }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <h1 style={{ fontSize: 26, margin: 0 }}>Коллективные кейсы</h1>
        <button onClick={() => setShowNew(!showNew)} style={btn}>{showNew ? 'Отмена' : '+ Новый'}</button>
      </div>

      {showNew && <NewCollective rooms={rooms} cases={cases} onCreated={() => { setShowNew(false); load(); }} />}

      <div style={cardStyle}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr style={thead}><th style={th}>ID</th><th style={th}>Комната</th><th style={th}>Кейс</th><th style={th}>Режим</th><th style={th}>Ключи</th><th style={th}>Статус</th><th style={th}></th></tr></thead>
          <tbody>
            {list.map(cc => (
              <tr key={cc.id} style={tbody}>
                <td style={td}>{cc.id}</td>
                <td style={td}>{cc.roomCode} <span style={{ opacity: 0.6 }}>#{cc.roomId}</span></td>
                <td style={td}>{cc.caseName}</td>
                <td style={td}><span style={{ color: cc.distribution === 'even' ? 'var(--accent)' : cc.distribution === 'winner' ? 'var(--warn)' : 'var(--pink)' }}>{cc.distribution}</span></td>
                <td style={td}>{cc.keysCollected} / {cc.keysNeeded}</td>
                <td style={td}><StatusBadge status={cc.status} /></td>
                <td style={td}>
                  {cc.status === 'collecting' && (
                    <button onClick={() => cancel(cc.id)} style={{ ...sBtn, background: 'var(--danger)', color: 'var(--on-accent)' }}>Отменить</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {list.length === 0 && <div style={{ padding: 16, opacity: 0.6, fontSize: 14 }}>Нет коллективных кейсов</div>}
      </div>
    </div>
  );
}

function NewCollective({ rooms, cases, onCreated }: any) {
  const [roomId, setRoomId] = useState('');
  const [caseId, setCaseId] = useState('');
  const [keysNeeded, setKeysNeeded] = useState('2');
  const [distribution, setDistribution] = useState<'random' | 'winner' | 'even'>('random');

  useEffect(() => {
    if (rooms[0] && !roomId) setRoomId(String(rooms[0].id));
    if (cases[0] && !caseId) setCaseId(String(cases[0].id));
  }, [rooms, cases]);

  async function create() {
    if (!roomId || !caseId) return toast('Заполни поля', 'error');
    try {
      await api('/api/admin/collective-cases', {
        method: 'POST',
        body: JSON.stringify({
          roomId: parseInt(roomId, 10),
          caseId: parseInt(caseId, 10),
          keysNeeded: parseInt(keysNeeded, 10) || 2,
          distribution,
        }),
      });
      onCreated();
    } catch (e: any) { toast(e.message, 'error'); }
  }

  return (
    <div style={{ ...cardStyle, marginBottom: 20, border: '1px solid color-mix(in srgb, var(--pink) 33%, transparent)' }}>
      <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 14 }}>Новый коллективный кейс</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, marginBottom: 12 }}>
        <select value={roomId} onChange={e => setRoomId(e.target.value)} style={inp()}>
          <option value="">— комната —</option>
          {rooms.filter((r: any) => r.status === 'lobby' || r.status === 'playing').map((r: any) => (
            <option key={r.id} value={r.id}>#{r.id} · {r.gameName} · код {r.joinCode}</option>
          ))}
        </select>
        <select value={caseId} onChange={e => setCaseId(e.target.value)} style={inp()}>
          <option value="">— кейс —</option>
          {cases.filter((c: any) => c.active).map((c: any) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <input placeholder="Нужно ключей" type="number" min={1} max={50} value={keysNeeded} onChange={e => setKeysNeeded(e.target.value)} style={inp()} />
        <select value={distribution} onChange={e => setDistribution(e.target.value as any)} style={inp()}>
          <option value="random">🎲 Случайному игроку</option>
          <option value="winner">👑 Кто внёс больше всех</option>
          <option value="even">⚖ Поровну (валютой)</option>
        </select>
      </div>
      <button onClick={create} style={btn}>Создать</button>
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const colors: Record<string, string> = { collecting: 'var(--orange)', opened: 'var(--ok)', cancelled: 'var(--danger)' };
  const labels: Record<string, string> = { collecting: 'сбор', opened: 'открыт', cancelled: 'отменён' };
  return <span style={{ padding: '2px 8px', fontSize: 12, fontWeight: 700, background: `${colors[status] || 'var(--text-muted)'}22`, color: colors[status] || 'var(--text-muted)', borderRadius: 6 }}>{labels[status] || status}</span>;
}

const cardStyle: CSSProperties = { background: 'linear-gradient(145deg, var(--surface) 0%, var(--bg-deep) 100%)', border: '1px solid var(--border-soft)', borderRadius: 18, padding: 18 };
const thead: CSSProperties = { textAlign: 'left', fontSize: 12 };
const tbody: CSSProperties = { borderTop: '1px solid var(--surface-2)', fontSize: 12 };
const th: CSSProperties = { padding: '8px 10px', fontWeight: 600 };
const td: CSSProperties = { padding: '9px 10px' };
const inp = (): CSSProperties => ({ padding: 10, fontSize: 14, background: 'var(--bg-deep)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 9, outline: 'none', width: '100%' });
const btn: CSSProperties = { padding: '10px 18px', fontSize: 14, fontWeight: 700, background: 'linear-gradient(90deg,var(--accent),var(--violet))', color: 'var(--accent-text)', border: 'none', borderRadius: 9, cursor: 'pointer' };
const sBtn: CSSProperties = { padding: '6px 10px', fontSize: 12, fontWeight: 700, background: 'var(--accent)', color: 'var(--on-accent)', border: 'none', borderRadius: 6, cursor: 'pointer' };