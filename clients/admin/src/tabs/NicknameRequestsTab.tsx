import { useEffect, useState, type CSSProperties } from 'react';
import { api } from '../api';
import { toast } from '../components/Toast';

export function NicknameRequestsTab() {
  const [status, setStatus] = useState<'pending' | 'approved' | 'rejected'>('pending');
  const [list, setList] = useState<any[]>([]);
  const [rejectId, setRejectId] = useState<number | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    const d = await api(`/api/admin/nickname-requests?status=${status}`);
    setList(d.requests || []);
  }
  useEffect(() => { load(); }, [status]);

  async function approve(id: number) {
    setBusy(true);
    try {
      await api(`/api/admin/nickname-requests/${id}/approve`, { method: 'POST' });
      await load();
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  }

  async function reject() {
    if (!rejectId || !rejectReason.trim()) return;
    setBusy(true);
    try {
      await api(`/api/admin/nickname-requests/${rejectId}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason: rejectReason.trim() }),
      });
      setRejectId(null);
      setRejectReason('');
      await load();
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  }

  return (
    <div>
      <h1 style={{ fontSize: 28, marginBottom: 16 }}>Заявки на смену ника</h1>
      <div style={{ display: 'flex', gap: 4, marginBottom: 20, background: 'var(--surface-2)', borderRadius: 12, padding: 4, maxWidth: 480 }}>
        {(['pending', 'approved', 'rejected'] as const).map(st => (
          <button key={st} onClick={() => setStatus(st)} style={seg(status === st)}>
            {st === 'pending' ? 'На рассмотрении' : st === 'approved' ? 'Одобренные' : 'Отклонённые'}
          </button>
        ))}
      </div>

      {list.length === 0 && (
        <div style={{ padding: 20, background: 'var(--surface-2)', borderRadius: 12, opacity: 0.7 }}>
          Заявок нет
        </div>
      )}

      <table>
        <thead>
          <tr><th>ID</th><th>Время</th><th>Игрок</th><th>Старый ник</th><th>Новый ник</th><th>Статус</th><th></th></tr>
        </thead>
        <tbody>
          {list.map(r => (
            <tr key={r.id}>
              <td>{r.id}</td>
              <td>{new Date(r.createdAt).toLocaleString('ru-RU')}</td>
              <td>{r.currentNickname} <span style={{ opacity: 0.6 }}>#{r.userId}</span></td>
              <td>{r.oldNickname}</td>
              <td style={{ color: 'var(--warn)' }}>{r.newNickname}</td>
              <td>{r.status}{r.rejectReason ? ` · ${r.rejectReason}` : ''}</td>
              <td style={{ display: 'flex', gap: 4 }}>
                {r.status === 'pending' && (
                  <>
                    <button onClick={() => approve(r.id)} disabled={busy} style={{ ...sBtn, background: 'var(--ok)' }}>Одобрить</button>
                    <button onClick={() => { setRejectId(r.id); setRejectReason(''); }} disabled={busy} style={{ ...sBtn, background: 'var(--danger)' }}>Отклонить</button>
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {rejectId !== null && (
        <div style={{ marginTop: 16, padding: 16, background: 'var(--surface-2)', borderRadius: 12 }}>
          <div style={{ fontSize: 14, marginBottom: 8 }}>Причина отклонения заявки #{rejectId}</div>
          <input value={rejectReason} onChange={e => setRejectReason(e.target.value)} placeholder="Причина"
            style={inp()} />
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button onClick={() => setRejectId(null)} style={sBtn}>Отмена</button>
            <button onClick={reject} disabled={busy || !rejectReason.trim()}
              style={{ ...sBtn, background: 'var(--warn)', opacity: !rejectReason.trim() ? 0.5 : 1 }}>
              Подтвердить
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

const seg = (active: boolean): CSSProperties => ({
  flex: 1, padding: 10, fontSize: 14, fontWeight: 600, border: 'none', borderRadius: 8,
  background: active ? 'var(--warn)' : 'transparent', color: active ? 'var(--on-accent)' : 'var(--text)',
});
const inp = (): CSSProperties => ({
  width: '100%', padding: 10, fontSize: 14, background: 'var(--bg-deep)', color: 'var(--text)',
  border: '1px solid var(--border)', borderRadius: 8, outline: 'none',
});
const sBtn: CSSProperties = {
  padding: '6px 10px', fontSize: 12, fontWeight: 600,
  background: 'var(--warn)', color: 'var(--on-accent)', border: 'none', borderRadius: 6,
};