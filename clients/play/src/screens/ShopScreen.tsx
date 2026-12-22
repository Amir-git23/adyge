import { useEffect, useState, type CSSProperties } from 'react';
import { api } from '../api';
import { ItemPreview } from '../components/ItemPreview';
import { BazaarScreen } from './BazaarScreen';

export function ShopScreen() {
  const [tab, setTab] = useState<'items' | 'bazaar' | 'promo'>('items');
  return (
    <div style={{ padding: 16 }}>
      <div style={{ display: 'flex', gap: 4, marginBottom: 16, background: 'var(--card-bg)', borderRadius: 12, padding: 4 }}>
        <button onClick={() => setTab('items')} style={segBtn(tab === 'items')}>Витрина</button>
        <button onClick={() => setTab('bazaar')} style={segBtn(tab === 'bazaar')}>Бэзэр</button>
        <button onClick={() => setTab('promo')} style={segBtn(tab === 'promo')}>Промокод</button>
      </div>
      {tab === 'items' && <ShopItems />}
      {tab === 'bazaar' && <BazaarScreen />}
      {tab === 'promo' && <PromoRedeem />}
    </div>
  );
}

function ShopItems() {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [preview, setPreview] = useState<any>(null);

  async function load() {
    setLoading(true);
    const d = await api('/api/shop');
    setItems(d.items || []);
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  async function buy(itemId: number, name: string) {
    if (!confirm(`Купить «${name}»?`)) return;
    try {
      await api('/api/shop/buy', { method: 'POST', body: JSON.stringify({ itemId, quantity: 1 }) });
      load();
    } catch (e: any) { alert(e.message); }
  }

  if (loading) return <div style={{ opacity: 0.6 }}>Загрузка…</div>;
  if (items.length === 0) return <div style={{ padding: 20, background: 'var(--card-bg)', borderRadius: 12, opacity: 0.7 }}>Витрина пуста</div>;

  const groups: Record<string, any[]> = {};
  for (const it of items) {
    if (!groups[it.category]) groups[it.category] = [];
    groups[it.category].push(it);
  }

  return (
    <div>
      {Object.entries(groups).map(([cat, list]) => (
        <div key={cat} style={{ marginBottom: 22 }}>
          <div style={{ fontSize: 12, opacity: 0.6, marginBottom: 10, textTransform: 'uppercase', letterSpacing: 1 }}>
            {catLabel(cat)}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {list.map(it => (
              <div key={it.id} style={{
                padding: 14, background: 'var(--card-bg)',
                borderRadius: 'var(--radius)', border: '1px solid var(--card-border)',
                borderLeft: `4px solid ${it.rarityColor || '#2a3042'}`,
                display: 'flex', alignItems: 'center', gap: 14,
              }}>
                <div style={{ flexShrink: 0 }}><ItemPreview item={it} size="sm" /></div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>{it.name}</div>
                  <div style={{ fontSize: 11, color: it.rarityColor || '#8b8f99' }}>{it.rarityName}</div>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-end' }}>
                  <div style={{ fontSize: 13, color: 'var(--accent)', fontWeight: 700 }}>{it.price} жьгъе</div>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button onClick={() => setPreview(it)} style={{
                      padding: '6px 10px', fontSize: 12, background: 'rgba(0,0,0,0.3)', color: 'var(--text)',
                      border: '1px solid var(--card-border)', borderRadius: 8, cursor: 'pointer',
                    }}>👁</button>
                    <button onClick={() => buy(it.id, it.name)} style={{
                      padding: '6px 12px', fontSize: 12, fontWeight: 700,
                      background: 'linear-gradient(90deg,var(--accent),var(--gradient))', color: '#fff',
                      border: 'none', borderRadius: 8, cursor: 'pointer',
                    }}>Купить</button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}

      {preview && (
        <div onClick={() => setPreview(null)} style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', zIndex: 9999,
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20,
        }}>
          <div onClick={e => e.stopPropagation()} style={{
            padding: 24, background: 'var(--card-bg)',
            borderRadius: 20, border: `2px solid ${preview.rarityColor || 'var(--accent)'}`,
            boxShadow: `0 0 40px ${preview.rarityColor || 'var(--accent)'}55`,
            maxWidth: 340, width: '100%', textAlign: 'center',
          }}>
            <div style={{ fontSize: 11, opacity: 0.6, letterSpacing: 1, textTransform: 'uppercase' }}>
              Предпросмотр · {catLabel(preview.category)}
            </div>
            <div style={{ margin: '18px 0', display: 'flex', justifyContent: 'center' }}>
              <ItemPreview item={preview} size="lg" />
            </div>
            <div style={{ fontSize: 20, fontWeight: 800 }}>{preview.name}</div>
            <div style={{ fontSize: 13, color: preview.rarityColor, fontWeight: 700, marginTop: 2 }}>{preview.rarityName}</div>
            {preview.description && <div style={{ fontSize: 13, opacity: 0.7, marginTop: 10 }}>{preview.description}</div>}
            <div style={{ display: 'flex', gap: 8, marginTop: 18 }}>
              <button onClick={() => setPreview(null)} style={{
                flex: 1, padding: 12, background: 'transparent', color: 'var(--text)',
                border: '1px solid var(--card-border)', borderRadius: 10, cursor: 'pointer',
              }}>Закрыть</button>
              <button onClick={() => { buy(preview.id, preview.name); setPreview(null); }} style={{
                flex: 1, padding: 12, fontWeight: 700,
                background: 'linear-gradient(90deg,var(--accent),var(--gradient))', color: '#fff',
                border: 'none', borderRadius: 10, cursor: 'pointer',
              }}>Купить · {preview.price}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function PromoRedeem() {
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  async function redeem() {
    setErr(''); setOk('');
    try {
      await api('/api/promo/redeem', { method: 'POST', body: JSON.stringify({ code }) });
      setOk('Активировано!'); setCode('');
    } catch (e: any) { setErr(e.message || 'Ошибка'); }
  }
  return (
    <div style={{ padding: 20, background: 'var(--card-bg)', borderRadius: 14 }}>
      <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 12 }}>Активировать промокод</div>
      <input value={code} onChange={e => setCode(e.target.value.toUpperCase())} placeholder="КОД" style={{
        width: '100%', padding: 14, fontSize: 18, textAlign: 'center', letterSpacing: 4,
        background: 'var(--bg-input)', color: 'var(--text)', border: '1px solid var(--card-border)', borderRadius: 12, outline: 'none',
      }} />
      <button onClick={redeem} disabled={!code.trim()} style={{
        width: '100%', marginTop: 12, padding: 14, fontSize: 15, fontWeight: 700,
        background: 'linear-gradient(90deg,var(--accent),var(--gradient))', color: '#fff',
        border: 'none', borderRadius: 12, cursor: 'pointer', opacity: !code.trim() ? 0.5 : 1,
      }}>Активировать</button>
      {ok && <div style={{ color: '#4ade80', marginTop: 12 }}>{ok}</div>}
      {err && <div style={{ color: '#f87171', marginTop: 12 }}>{err}</div>}
    </div>
  );
}

function catLabel(c: string): string {
  return ({
    cosmetic_theme: 'Темы', cosmetic_emote: 'Эмоции', cosmetic_animation: 'Анимации',
    key: 'Ключи', avatar: 'Аватары', title: 'Титулы', other: 'Прочее',
  } as any)[c] || c;
}

const segBtn = (active: boolean): CSSProperties => ({
  flex: 1, padding: 10, fontSize: 12, fontWeight: 700, border: 'none', borderRadius: 8, cursor: 'pointer',
  background: active ? 'linear-gradient(90deg,#22d3ee,#8b5cf6)' : 'transparent',
  color: active ? '#fff' : '#a9b2cc',
});