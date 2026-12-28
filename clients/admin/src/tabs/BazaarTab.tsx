import { useEffect, useState, type CSSProperties } from 'react';
import { api } from '../api';

export function BazaarTab() {
  const [status, setStatus] = useState<'pending' | 'active' | 'sold' | 'rejected' | 'cancelled' | ''>('pending');
  const [listings, setListings] = useState<any[]>([]);
  const [rejectId, setRejectId] = useState<number | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    const q = status ? `?status=${status}` : '';
    const d = await api(`/api/admin/bazaar${q}`);
    setListings(d.listings || []);
  }
  useEffect(() => { load(); }, [status]);

  async function approve(id: number) {
    setBusy(true);
    try {
      await api(`/api/admin/bazaar/${id}/approve`, { method: 'POST' });
      await load();
    } catch (e: any) { alert(e.message); }
    finally { setBusy(false); }
  }

  async function reject() {
    if (!rejectId || !reason.trim()) return;
    setBusy(true);
    try {
      await api(`/api/admin/bazaar/${rejectId}/reject`, {
        method: 'POST', body: JSON.stringify({ reason: reason.trim() }),
      });
      setRejectId(null); setReason('');
      await load();
    } catch (e: any) { alert(e.message); }
    finally { setBusy(false); }
  }

  async function revoke(id: number) {
    const r = prompt('Причина отзыва?');
    if (!r) return;
    try {
      await api(`/api/admin/bazaar/${id}/revoke`, { method: 'POST', body: JSON.stringify({ reason: r }) });
      await load();
    } catch (e: any) { alert(e.message); }
  }

  return (
    <div>
      <h1 style={{ fontSize: 26, marginBottom: 16 }}>Бэзэр — модерация</h1>

      <div style={{ display: 'flex', gap: 4, marginBottom: 20, background: '#12172e', borderRadius: 12, padding: 4, maxWidth: 720, flexWrap: 'wrap' }}>
        {(['pending', 'active', 'sold', 'rejected', 'cancelled', ''] as const).map(st => (
          <button key={st} onClick={() => setStatus(st)} style={seg(status === st)}>
            {st === 'pending' ? '⏳ На проверке' :
              st === 'active' ? '✅ Активные' :
              st === 'sold' ? '💰 Проданные' :
              st === 'rejected' ? '❌ Отклонённые' :
              st === 'cancelled' ? '✖ Отменённые' : 'Все'}
          </button>
        ))}
      </div>

      {listings.length === 0 && (
        <div style={{ padding: 20, background: '#12172e', borderRadius: 12, opacity: 0.7 }}>Записей нет</div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {listings.map(l => (
          <div key={l.id} style={{
            padding: 14, background: 'linear-gradient(145deg,#12172e,#0d1124)',
            borderRadius: 14, border: '1px solid #1f2544',
            borderLeft: `4px solid ${l.rarityColor || '#2a3042'}`,
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 14, fontWeight: 700 }}>
                  #{l.id} · {l.itemName} ×{l.quantity}
                </div>
                <div style={{ fontSize: 12, color: l.rarityColor || '#888', marginTop: 2 }}>{l.rarityName}</div>
                <div style={{ fontSize: 12, opacity: 0.7, marginTop: 4 }}>
                  Продавец: <b>{l.sellerNick}</b> (#{l.sellerId})
                </div>
                <div style={{ fontSize: 12, opacity: 0.7 }}>
                  Цена: {l.pricePerUnit} × {l.quantity} = <b style={{ color: '#22d3ee' }}>{l.totalPrice} жьгъе</b>
                </div>
                <div style={{ fontSize: 12, opacity: 0.55, marginTop: 4 }}>
                  Создано: {new Date(l.createdAt).toLocaleString()}
                </div>
                {l.buyerNick && (
                  <div style={{ fontSize: 12, opacity: 0.7, marginTop: 4 }}>
                    Покупатель: {l.buyerNick} · {new Date(l.soldAt).toLocaleString()}
                  </div>
                )}
                {l.reviewReason && (
                  <div style={{ fontSize: 12, color: '#f87171', marginTop: 4 }}>
                    Причина: {l.reviewReason}
                  </div>
                )}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {l.status === 'pending' && (
                  <>
                    <button onClick={() => approve(l.id)} disabled={busy} style={{ ...sBtn, background: '#4ade80' }}>Одобрить</button>
                    <button onClick={() => { setRejectId(l.id); setReason(''); }} disabled={busy} style={{ ...sBtn, background: '#f87171', color: '#0b0d12' }}>Отклонить</button>
                  </>
                )}
                {l.status === 'active' && (
                  <button onClick={() => revoke(l.id)} style={{ ...sBtn, background: '#f87171', color: '#0b0d12' }}>Отозвать</button>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>

      {rejectId !== null && (
        <div style={{ marginTop: 16, padding: 16, background: '#12172e', borderRadius: 12, border: '1px solid #f87171' }}>
          <div style={{ fontSize: 14, marginBottom: 8 }}>Причина отклонения лота #{rejectId}</div>
          <input value={reason} onChange={e => setReason(e.target.value)} placeholder="Причина" style={inp()} />
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button onClick={() => setRejectId(null)} style={sBtn}>Отмена</button>
            <button onClick={reject} disabled={busy || !reason.trim()}
              style={{ ...sBtn, background: '#f87171', color: '#0b0d12', opacity: !reason.trim() ? 0.5 : 1 }}>
              Отклонить
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

const seg = (active: boolean): CSSProperties => ({
  padding: '8px 14px', fontSize: 12, fontWeight: 700, border: 'none', borderRadius: 8, cursor: 'pointer',
  background: active ? 'linear-gradient(90deg,#22d3ee,#8b5cf6)' : 'transparent',
  color: active ? '#06121a' : '#a9b2cc',
});
const inp = (): CSSProperties => ({
  width: '100%', padding: 10, fontSize: 14, background: '#0a0e1f', color: '#e8ecf5',
  border: '1px solid #242b52', borderRadius: 9, outline: 'none',
});
const sBtn: CSSProperties = {
  padding: '6px 10px', fontSize: 12, fontWeight: 700,
  background: '#22d3ee', color: '#070912', border: 'none', borderRadius: 6, cursor: 'pointer',
};