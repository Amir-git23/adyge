import { useEffect, useState, type CSSProperties } from 'react';
import { toast, confirmDialog } from '../components/Toast';
import { api, resolveAssetUrl } from '../api';
import { ItemPreview } from '../components/ItemPreview';

export function BazaarScreen() {
  const [tab, setTab] = useState<'active' | 'sell' | 'my'>('active');
  return (
    <div>
      <div className="lg" style={{ display: 'flex', gap: 4, marginBottom: 14, background: 'var(--card-bg)', borderRadius: 12, padding: 4 }}>
        <button onClick={() => setTab('active')} style={seg(tab === 'active')}>Бэзэр</button>
        <button onClick={() => setTab('sell')} style={seg(tab === 'sell')}>Продать</button>
        <button onClick={() => setTab('my')} style={seg(tab === 'my')}>Мои лоты</button>
      </div>
      {tab === 'active' && <ActiveList />}
      {tab === 'sell' && <SellForm onDone={() => setTab('my')} />}
      {tab === 'my' && <MyList />}
    </div>
  );
}

function ActiveList() {
  const [listings, setListings] = useState<any[]>([]);
  const [balance, setBalance] = useState(0);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const d = await api('/api/bazaar');
      setListings(d.listings || []);
      setBalance(d.myBalance || 0);
    } finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);

  async function buy(l: any) {
    if (!(await confirmDialog(`Купить «${l.itemName}» ×${l.quantity} за ${l.totalPrice} жьгъе?`))) return;
    try {
      await api(`/api/bazaar/${l.id}/buy`, { method: 'POST' });
      await load();
    } catch (e: any) { toast(e.message, 'error'); }
  }

  if (loading) return <div style={{ opacity: 0.6 }}>Загрузка…</div>;
  if (!listings.length) return (
    <div className="lg" style={{ padding: 20, background: 'var(--card-bg)', borderRadius: 12, opacity: 0.7 }}>
      Пока нет лотов на Бэзэре. Выставите первый!
    </div>
  );

  return (
    <div>
      <div style={{ fontSize: 12, opacity: 0.65, marginBottom: 10 }}>Ваш баланс: <b style={{ color: 'var(--accent)' }}>{balance} жьгъе</b></div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {listings.map(l => {
          const canBuy = !l.isMine && balance >= l.totalPrice;
          return (
            <div className="lg" key={l.id} style={{
              padding: 12, background: 'var(--card-bg)',
              borderRadius: 'var(--radius)', border: '1px solid var(--card-border)',
              borderLeft: `4px solid ${l.rarityColor || '#2a3042'}`,
              display: 'flex', alignItems: 'center', gap: 12,
            }}>
              <ItemPreview item={{
                category: l.itemCategory, name: l.itemName,
                previewConfig: l.previewConfig, rarityColor: l.rarityColor,
              }} size="sm" />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 14 }}>{l.itemName} ×{l.quantity}</div>
                <div style={{ fontSize: 11, color: l.rarityColor || '#8b8f99' }}>{l.rarityName}</div>
                <div style={{ fontSize: 11, opacity: 0.6 }}>Продавец: {l.sellerNick}</div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
                <div style={{ color: 'var(--accent)', fontWeight: 700, fontSize: 14 }}>{l.totalPrice}</div>
                <div style={{ fontSize: 10, opacity: 0.5 }}>жьгъе</div>
                {l.isMine ? (
                  <div style={{ fontSize: 10, opacity: 0.6 }}>ваш лот</div>
                ) : (
                  <button onClick={() => buy(l)} disabled={!canBuy} style={{
                    padding: '6px 12px', fontSize: 12, fontWeight: 700,
                    background: 'linear-gradient(90deg,var(--accent),var(--gradient))', color: '#fff',
                    border: 'none', borderRadius: 8, cursor: canBuy ? 'pointer' : 'not-allowed',
                    opacity: canBuy ? 1 : 0.4,
                  }}>Купить</button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function SellForm({ onDone }: { onDone: () => void }) {
  const [inv, setInv] = useState<any[]>([]);
  const [sel, setSel] = useState<any | null>(null);
  const [qty, setQty] = useState('1');
  const [price, setPrice] = useState('');

  useEffect(() => {
    api('/api/inventory').then(d => {
      const sellable = (d.items || []).filter((it: any) =>
        !it.soulbound && it.category !== 'key' && it.quantity > 0 && !it.archived,
      );
      setInv(sellable);
    }).catch(() => {});
  }, []);

  async function submit() {
    if (!sel) return;
    const q = parseInt(qty, 10) || 0;
    const p = parseInt(price, 10) || 0;
    if (q < 1 || q > sel.quantity) return toast('Некорректное количество', 'error');
    if (p < 1) return toast('Цена должна быть > 0', 'error');
    try {
      await api('/api/bazaar/list', {
        method: 'POST',
        body: JSON.stringify({ itemId: sel.itemId, quantity: q, pricePerUnit: p }),
      });
      toast('Лот отправлен на проверку админу');
      onDone();
    } catch (e: any) { toast(e.message, 'error'); }
  }

  return (
    <div className="lg" style={{ padding: 16, background: 'var(--card-bg)', borderRadius: 14, border: '1px solid var(--card-border)' }}>
      <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 12 }}>Выставить предмет на Бэзэр</div>
      <div style={{ fontSize: 11, opacity: 0.6, marginBottom: 10 }}>После отправки лот ждёт одобрения админа.</div>
      {!inv.length && <div style={{ opacity: 0.6, fontSize: 12 }}>Нет предметов, доступных для продажи (soulbound и ключи не продаются).</div>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {inv.map(it => (
          <button key={it.itemId} onClick={() => setSel(it)} style={{
            padding: 10, background: sel?.itemId === it.itemId ? 'rgba(34,211,238,0.15)' : 'var(--bg-input)',
            border: sel?.itemId === it.itemId ? '1px solid var(--accent)' : '1px solid var(--card-border)',
            borderRadius: 10, textAlign: 'left', color: 'var(--text)', cursor: 'pointer',
            display: 'flex', alignItems: 'center', gap: 10,
          }}>
            <ItemPreview item={it} size="sm" />
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 13, fontWeight: 700 }}>{it.name}</div>
              <div style={{ fontSize: 11, color: it.rarityColor || '#8b8f99' }}>{it.rarityName} · ×{it.quantity}</div>
            </div>
          </button>
        ))}
      </div>
      {sel && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 14 }}>
            <div>
              <label style={lbl}>Количество (max {sel.quantity})</label>
              <input value={qty} onChange={e => setQty(e.target.value.replace(/\D/g, ''))} style={inp()} inputMode="numeric" />
            </div>
            <div>
              <label style={lbl}>Цена за 1 шт (жьгъе)</label>
              <input value={price} onChange={e => setPrice(e.target.value.replace(/\D/g, ''))} style={inp()} inputMode="numeric" />
            </div>
          </div>
          <div style={{ fontSize: 11, opacity: 0.7, marginTop: 6 }}>
            Итого: <b style={{ color: 'var(--accent)' }}>{(parseInt(qty, 10) || 0) * (parseInt(price, 10) || 0)}</b> жьгъе
          </div>
          <button onClick={submit} style={{
            marginTop: 12, width: '100%', padding: 14, fontSize: 14, fontWeight: 700,
            background: 'linear-gradient(90deg,var(--accent),var(--gradient))', color: '#fff',
            border: 'none', borderRadius: 12, cursor: 'pointer',
          }}>Отправить на проверку</button>
        </>
      )}
    </div>
  );
}

function MyList() {
  const [listings, setListings] = useState<any[]>([]);
  useEffect(() => {
    api('/api/bazaar/my').then(d => setListings(d.listings || [])).catch(() => {});
  }, []);

  async function cancel(id: number) {
    if (!(await confirmDialog('Отменить лот? Предмет вернётся в инвентарь.'))) return;
    try {
      await api(`/api/bazaar/${id}/cancel`, { method: 'POST' });
      const d = await api('/api/bazaar/my');
      setListings(d.listings || []);
    } catch (e: any) { toast(e.message, 'error'); }
  }

  if (!listings.length) return <div className="lg" style={{ padding: 16, background: 'var(--card-bg)', borderRadius: 12, opacity: 0.7, fontSize: 13 }}>Вы ещё не выставляли лоты</div>;

  const STATUS_LABEL: Record<string, string> = {
    pending: '⏳ На проверке', active: '✅ Активен', sold: '💰 Продан',
    rejected: '❌ Отклонён', cancelled: '✖ Отменён',
  };
  const STATUS_COLOR: Record<string, string> = {
    pending: '#f59e0b', active: '#4ade80', sold: '#22d3ee',
    rejected: '#f87171', cancelled: '#8b8f99',
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {listings.map(l => (
        <div className="lg" key={l.id} style={{
          padding: 12, background: 'var(--card-bg)', borderRadius: 12,
          border: `1px solid ${STATUS_COLOR[l.status]}55`,
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div style={{ fontSize: 13, fontWeight: 700 }}>{l.itemName} ×{l.quantity}</div>
              <div style={{ fontSize: 11, color: STATUS_COLOR[l.status] }}>{STATUS_LABEL[l.status]}</div>
              <div style={{ fontSize: 11, opacity: 0.6 }}>{l.pricePerUnit} × {l.quantity} = {l.totalPrice} жьгъе</div>
              {l.reviewReason && <div style={{ fontSize: 11, opacity: 0.6 }}>Причина: {l.reviewReason}</div>}
            </div>
            {['pending', 'active'].includes(l.status) && (
              <button onClick={() => cancel(l.id)} style={{
                padding: '6px 12px', fontSize: 12, fontWeight: 700,
                background: '#f87171', color: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer',
              }}>Отменить</button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

const seg = (active: boolean): CSSProperties => ({
  flex: 1, padding: 10, fontSize: 12, fontWeight: 700, border: 'none', borderRadius: 8, cursor: 'pointer',
  background: active ? 'linear-gradient(90deg,#22d3ee,#8b5cf6)' : 'transparent',
  color: active ? '#fff' : '#a9b2cc',
});
const inp = (): CSSProperties => ({
  width: '100%', padding: 10, fontSize: 14, background: 'var(--bg-input)', color: 'var(--text)',
  border: '1px solid var(--card-border)', borderRadius: 9, outline: 'none',
});
const lbl: CSSProperties = { display: 'block', fontSize: 11, opacity: 0.6, marginBottom: 4 };