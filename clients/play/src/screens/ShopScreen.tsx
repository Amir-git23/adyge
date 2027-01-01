import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { toast, confirmDialog } from '../components/Toast';
import { api } from '../api';
import { ItemPreview } from '../components/ItemPreview';
import { BazaarScreen } from './BazaarScreen';
import { ShopTanks } from '../Tanks';

export function ShopScreen({ onOpenGarage, onBalance }: { onOpenGarage?: () => void; onBalance?: (b: number) => void } = {}) {
  const [tab, setTab] = useState<'items' | 'tanks' | 'bazaar' | 'promo'>('items');
  return (
    <div style={{ padding: 16 }}>
      <div className="lg" style={{ display: 'flex', gap: 4, marginBottom: 16, background: 'var(--card-bg)', borderRadius: 12, padding: 4 }}>
        <button onClick={() => setTab('items')} style={segBtn(tab === 'items')}>Витрина</button>
        <button onClick={() => setTab('tanks')} style={segBtn(tab === 'tanks')}>🪖 Танки</button>
        <button onClick={() => setTab('bazaar')} style={segBtn(tab === 'bazaar')}>Бэзэр</button>
        <button onClick={() => setTab('promo')} style={segBtn(tab === 'promo')}>Промокод</button>
      </div>
      {tab === 'items' && <ShopItems />}
      {tab === 'tanks' && <ShopTanks onOpenGarage={onOpenGarage} onBalance={onBalance} />}
      {tab === 'bazaar' && <BazaarScreen />}
      {tab === 'promo' && <PromoRedeem />}
    </div>
  );
}

const CATEGORY_META: Record<string, { label: string; icon: string }> = {
  cosmetic_theme: { label: 'Темы', icon: '🎨' },
  cosmetic_emote: { label: 'Эмоции', icon: '😀' },
  cosmetic_animation: { label: 'Анимации', icon: '✨' },
  avatar: { label: 'Аватары', icon: '👤' },
  title: { label: 'Титулы', icon: '🏷' },
  key: { label: 'Ключи', icon: '🔑' },
  other: { label: 'Прочее', icon: '📦' },
};

function ShopItems() {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [preview, setPreview] = useState<any>(null);
  const [cat, setCat] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [boughtId, setBoughtId] = useState<number | null>(null);

  async function load() {
    setLoading(true);
    const d = await api('/api/shop');
    setItems(d.items || []);
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  async function buy(itemId: number, name: string) {
    if (!(await confirmDialog(`Купить «${name}»?`))) return;
    try {
      await api('/api/shop/buy', { method: 'POST', body: JSON.stringify({ itemId, quantity: 1 }) });
      setBoughtId(itemId);
      setTimeout(() => setBoughtId(null), 1600);
      load();
    } catch (e: any) { toast(e.message, 'error'); }
  }

  const categories = useMemo(() => {
    const set = new Map<string, number>();
    for (const it of items) set.set(it.category, (set.get(it.category) || 0) + 1);
    return Array.from(set.entries());
  }, [items]);

  const visible = useMemo(() => {
    let list = items;
    if (cat !== 'all') list = list.filter(i => i.category === cat);
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      list = list.filter(i => String(i.name).toLowerCase().includes(q) || String(i.description || '').toLowerCase().includes(q));
    }
    // редкие выше, внутри — дешевле
    return [...list].sort((a, b) =>
      (b.rarityOrder ?? 0) - (a.rarityOrder ?? 0) || (a.price ?? 0) - (b.price ?? 0));
  }, [items, cat, query]);

  if (loading) return <div style={{ opacity: 0.6 }}>Загрузка…</div>;
  if (items.length === 0) return (
    <div className="lg" style={{ padding: 34, background: 'var(--card-bg)', borderRadius: 16, textAlign: 'center' }}>
      <div style={{ fontSize: 40, marginBottom: 10 }}>🏪</div>
      <div style={{ fontWeight: 700, marginBottom: 6 }}>Витрина пока пуста</div>
      <div style={{ fontSize: 12, opacity: 0.6 }}>Ведущий скоро наполнит магазин товарами — загляни чуть позже</div>
    </div>
  );

  return (
    <div>
      {/* Поиск + фильтры категорий */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
        <input
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="Поиск товара…"
          style={{
            flex: 1, minWidth: 160, padding: '10px 14px', fontSize: 14,
            background: 'var(--bg-input)', color: 'var(--text)',
            border: '1px solid var(--card-border)', borderRadius: 12, outline: 'none',
          }}
        />
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 18 }}>
        <button onClick={() => setCat('all')} style={chip(cat === 'all')}>
          Всё · {items.length}
        </button>
        {categories.map(([c, n]) => (
          <button key={c} onClick={() => setCat(c)} style={chip(cat === c)}>
            {CATEGORY_META[c]?.icon || '📦'} {CATEGORY_META[c]?.label || c} · {n}
          </button>
        ))}
      </div>

      {/* Сетка товаров */}
      {visible.length === 0 ? (
        <div className="lg" style={{ padding: 22, background: 'var(--card-bg)', borderRadius: 14, opacity: 0.65, textAlign: 'center', fontSize: 13 }}>
          Ничего не найдено
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 12 }}>
          {visible.map(it => {
            const rc = it.rarityColor || '#2a3042';
            const justBought = boughtId === it.id;
            return (
              <div className="lg" key={it.id} style={{
                position: 'relative', padding: 14, background: 'var(--card-bg)',
                borderRadius: 'var(--radius)', border: `1px solid ${rc}55`,
                boxShadow: `0 0 16px ${rc}22, inset 0 2px 0 ${rc}66`,
                display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'center',
                textAlign: 'center', overflow: 'hidden',
              }}>
                {/* Бейдж редкости */}
                {it.rarityName && (
                  <div style={{
                    position: 'absolute', top: 8, left: 8, fontSize: 9, fontWeight: 800,
                    letterSpacing: 0.6, padding: '2px 7px', borderRadius: 6,
                    background: `${rc}2e`, border: `1px solid ${rc}88`, color: rc,
                  }}>{it.rarityName.toUpperCase()}</div>
                )}
                {/* Категория */}
                <div style={{ position: 'absolute', top: 8, right: 8, fontSize: 10, opacity: 0.45 }}>
                  {CATEGORY_META[it.category]?.icon || '📦'}
                </div>

                <div style={{ margin: '18px 0 2px', cursor: 'pointer' }} onClick={() => setPreview(it)}>
                  <ItemPreview item={it} size="md" />
                </div>
                <div style={{ fontWeight: 800, fontSize: 13, lineHeight: 1.25, minHeight: 32, display: 'flex', alignItems: 'center' }}>
                  {it.name}
                </div>
                {it.description && (
                  <div style={{ fontSize: 10, opacity: 0.55, lineHeight: 1.35, minHeight: 26 }}>
                    {it.description.length > 52 ? it.description.slice(0, 52) + '…' : it.description}
                  </div>
                )}
                <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--accent)', letterSpacing: 0.4 }}>
                  {it.price} <span style={{ fontSize: 10, opacity: 0.7 }}>жьгъе</span>
                </div>
                <div style={{ display: 'flex', gap: 6, width: '100%' }}>
                  <button onClick={() => setPreview(it)} style={{
                    flexShrink: 0, width: 38, fontSize: 13, background: 'rgba(0,0,0,0.3)', color: 'var(--text)',
                    border: '1px solid var(--card-border)', borderRadius: 9, cursor: 'pointer',
                  }}>👁</button>
                  <button onClick={() => buy(it.id, it.name)} style={{
                    flex: 1, padding: '9px 0', fontSize: 12.5, fontWeight: 800,
                    background: justBought
                      ? 'linear-gradient(90deg,#22c55e,#16a34a)'
                      : 'linear-gradient(90deg,var(--accent),var(--gradient))',
                    color: '#fff', border: 'none', borderRadius: 9, cursor: 'pointer',
                    transition: 'background 0.3s',
                  }}>{justBought ? '✓ Куплено' : 'Купить'}</button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {preview && (
        <div onClick={() => setPreview(null)} style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', zIndex: 9999,
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20,
        }}>
          <div className="lg" onClick={e => e.stopPropagation()} style={{
            position: 'relative', padding: 26, background: 'var(--card-bg)',
            borderRadius: 22, border: `2px solid ${preview.rarityColor || 'var(--accent)'}`,
            boxShadow: `0 0 48px ${preview.rarityColor || 'var(--accent)'}66`,
            maxWidth: 340, width: '100%', textAlign: 'center',
          }}>
            {preview.rarityName && (
              <div style={{
                display: 'inline-block', fontSize: 10, fontWeight: 800, letterSpacing: 1.2,
                padding: '4px 12px', borderRadius: 8,
                background: `${preview.rarityColor}26`, border: `1px solid ${preview.rarityColor}`,
                color: preview.rarityColor, marginBottom: 6,
              }}>{preview.rarityName.toUpperCase()}</div>
            )}
            <div style={{ fontSize: 11, opacity: 0.6, letterSpacing: 1, textTransform: 'uppercase' }}>
              {CATEGORY_META[preview.category]?.icon} {CATEGORY_META[preview.category]?.label || preview.category}
            </div>
            <div style={{ margin: '18px 0', display: 'flex', justifyContent: 'center' }}>
              <ItemPreview item={preview} size="lg" />
            </div>
            <div style={{ fontSize: 20, fontWeight: 800 }}>{preview.name}</div>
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
    <div className="lg" style={{ padding: 20, background: 'var(--card-bg)', borderRadius: 14 }}>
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

const chip = (active: boolean): CSSProperties => ({
  padding: '8px 13px', fontSize: 12.5, fontWeight: 700, borderRadius: 10, cursor: 'pointer',
  background: active ? 'linear-gradient(90deg,var(--accent),var(--gradient))' : 'var(--card-bg)',
  color: active ? '#fff' : 'var(--text)', opacity: active ? 1 : 0.75,
  border: `1px solid ${active ? 'transparent' : 'var(--card-border)'}`,
});

const segBtn = (active: boolean): CSSProperties => ({
  flex: 1, padding: 10, fontSize: 12, fontWeight: 700, border: 'none', borderRadius: 8, cursor: 'pointer',
  background: active ? 'linear-gradient(90deg,#22d3ee,#8b5cf6)' : 'transparent',
  color: active ? '#fff' : '#a9b2cc',
});
