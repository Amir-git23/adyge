import { useEffect, useState, type CSSProperties } from 'react';
import { api } from '../api';
import { ItemPreview } from '../components/ItemPreview';
import { CaseRevealModal } from '../components/CaseRevealModal';

type Sub = 'items' | 'cases';

export function InventoryScreen() {
  const [sub, setSub] = useState<Sub>('items');
  return (
    <div style={{ padding: 16 }}>
      <div style={{ display: 'flex', gap: 4, marginBottom: 16, background: 'var(--card-bg)', borderRadius: 12, padding: 4 }}>
        <button onClick={() => setSub('items')} style={segBtn(sub === 'items')}>Предметы</button>
        <button onClick={() => setSub('cases')} style={segBtn(sub === 'cases')}>Кейсы и ключи</button>
      </div>
      {sub === 'items' ? <ItemsSection /> : <CasesSection />}
    </div>
  );
}

function slotForItem(it: any): string | null {
  if (it.category === 'cosmetic_theme') {
    const appliesTo = it.previewConfig?.appliesTo || 'global';
    return appliesTo === 'global' ? 'theme' : 'theme:' + appliesTo;
  }
  if (it.category === 'cosmetic_emote') return 'emote_set';
  if (it.category === 'cosmetic_animation') return 'animation_set';
  if (it.category === 'avatar') return 'avatar';
  if (it.category === 'title') return 'title';
  if (it.category === 'cosmetic_icon') return 'icon';
  return null;
}

function ItemsSection() {
  const [items, setItems] = useState<any[]>([]);
  const [equipped, setEquipped] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [preview, setPreview] = useState<any>(null);

  async function load() {
    setLoading(true);
    const d = await api('/api/inventory');
    setItems(d.items || []);
    setEquipped(d.equipped || {});
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  async function sell(itemId: number, sellPrice: number, maxQty: number) {
    if (!confirm(`Продать все дубликаты (${maxQty - 1} шт.) за ${(maxQty - 1) * sellPrice} жьгъе?`)) return;
    try {
      await api('/api/inventory/sell', { method: 'POST', body: JSON.stringify({ itemId, quantity: maxQty - 1 }) });
      load();
    } catch (e: any) { alert(e.message); }
  }

  async function equip(slot: string, itemId: number | null) {
    try {
      await api('/api/inventory/equip', { method: 'POST', body: JSON.stringify({ slot, itemId }) });
      load();
    } catch (e: any) { alert(e.message); }
  }

  if (loading) return <div style={{ opacity: 0.6 }}>Загрузка…</div>;
  if (items.length === 0) return <div style={{ padding: 20, background: 'var(--card-bg)', borderRadius: 12, opacity: 0.7 }}>Инвентарь пуст</div>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {items.map(it => {
        const slot = slotForItem(it);
        const isEq = slot && equipped[slot] === it.itemId;
        const canSell = it.sellPrice && it.sellPrice > 0 && !it.soulbound && it.quantity > 1;
        return (
          <div key={it.itemId} style={{
            padding: 14, background: 'var(--card-bg)',
            borderRadius: 'var(--radius)', border: '1px solid var(--card-border)',
            borderLeft: `4px solid ${it.rarityColor || '#2a3042'}`,
          }}>
            <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
              <div style={{ flexShrink: 0 }}><ItemPreview item={it} size="sm" /></div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 14 }}>
                  {it.name} <span style={{ opacity: 0.5, fontWeight: 400 }}>×{it.quantity}</span>
                </div>
                <div style={{ fontSize: 11, color: it.rarityColor || '#8b8f99' }}>
                  {it.rarityName}
                  {it.category === 'cosmetic_theme' && it.previewConfig?.appliesTo && it.previewConfig.appliesTo !== 'global'
                    ? ` · для ${it.previewConfig.appliesTo}` : ''}
                </div>
                {it.description && <div style={{ fontSize: 11, opacity: 0.55, marginTop: 2 }}>{it.description}</div>}
              </div>
              <button onClick={() => setPreview(it)} style={{
                padding: '6px 10px', fontSize: 12, background: 'rgba(0,0,0,0.3)', color: 'var(--text)',
                border: '1px solid var(--card-border)', borderRadius: 8, cursor: 'pointer',
              }}>👁</button>
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
              {slot && (
                <button onClick={() => equip(slot, isEq ? null : it.itemId)}
                  style={smallBtn(isEq ? '#4ade80' : 'var(--accent)')}>
                  {isEq ? '✓ Надето' : 'Надеть'}
                </button>
              )}
              {canSell && (
                <button onClick={() => sell(it.itemId, it.sellPrice, it.quantity)}
                  style={smallBtn('#8b8f99')}>
                  Продать дубликаты (+{(it.quantity - 1) * it.sellPrice})
                </button>
              )}
            </div>
          </div>
        );
      })}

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
            <div style={{ fontSize: 11, opacity: 0.6, letterSpacing: 1 }}>ПРЕДПРОСМОТР</div>
            <div style={{ margin: '18px 0', display: 'flex', justifyContent: 'center' }}>
              <ItemPreview item={preview} size="lg" />
            </div>
            <div style={{ fontSize: 20, fontWeight: 800 }}>{preview.name}</div>
            <div style={{ fontSize: 13, color: preview.rarityColor, fontWeight: 700, marginTop: 2 }}>{preview.rarityName}</div>
            <button onClick={() => setPreview(null)} style={{
              marginTop: 16, width: '100%', padding: 12, background: 'transparent',
              color: 'var(--text)', border: '1px solid var(--card-border)', borderRadius: 10, cursor: 'pointer',
            }}>Закрыть</button>
          </div>
        </div>
      )}
    </div>
  );
}

function CasesSection() {
  const [cases, setCases] = useState<any[]>([]);
  const [openings, setOpenings] = useState<any[]>([]);
  const [selected, setSelected] = useState<any | null>(null);
  const [detail, setDetail] = useState<any | null>(null);
  const [reveal, setReveal] = useState<{ caseData: any; result: any } | null>(null);
  const [opening, setOpening] = useState(false);

  async function load() {
    const [c, o] = await Promise.all([api('/api/cases'), api('/api/cases/openings/me?limit=30')]);
    setCases(c.cases || []);
    setOpenings(o.openings || []);
  }
  useEffect(() => { load(); }, []);

  async function openDetail(c: any) {
    setSelected(c);
    setReveal(null);
    const d = await api(`/api/cases/${c.id}`);
    setDetail(d.case);
  }

  async function open() {
    if (!selected || opening) return;
    setOpening(true);
    try {
      const r = await api(`/api/cases/${selected.id}/open`, { method: 'POST' });
      const d = await api(`/api/cases/${selected.id}`);
      setDetail(d.case);
      setReveal({ caseData: d.case, result: r.result });
      await load();
    } catch (e: any) { alert(e.message); }
    finally { setOpening(false); }
  }

  if (selected) {
    const kind = detail?.kind || selected.kind || 'box';
    const isLottery = kind === 'lottery';
    const canOpen = isLottery
      ? (detail?.ticketPrice > 0 && (selected.balance ?? 0) >= detail.ticketPrice && detail?.dailyLimitRemaining !== 0)
      : (selected.keysOwned > 0 && detail?.dailyLimitRemaining !== 0);

    return (
      <div>
        <button onClick={() => { setSelected(null); setDetail(null); setReveal(null); }} style={{
          padding: '8px 14px', background: 'transparent', color: 'var(--text)',
          border: '1px solid var(--card-border)', borderRadius: 10, cursor: 'pointer', marginBottom: 12,
        }}>← Назад</button>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
          <h2 style={{ fontSize: 20, margin: 0 }}>{selected.name}</h2>
          <span style={{
            padding: '2px 8px', fontSize: 10, fontWeight: 700, letterSpacing: 1,
            background: isLottery ? '#f59e0b33' : '#22d3ee33',
            color: isLottery ? '#f59e0b' : '#22d3ee',
            border: `1px solid ${isLottery ? '#f59e0b88' : '#22d3ee88'}`, borderRadius: 6,
          }}>{isLottery ? 'ЛОТЕРЕЯ' : 'КЕЙС'}</span>
        </div>
        <div style={{ fontSize: 12, opacity: 0.7, marginBottom: 16 }}>
          {isLottery ? `Билет: ${detail?.ticketPrice || '—'} жьгъе · Баланс: ${selected.balance ?? 0}` : `Ключей: ${selected.keysOwned}`}
          {detail?.dailyLimitRemaining !== null && ` · Лимит: ${detail?.dailyLimitRemaining}`}
        </div>

        <button onClick={open} disabled={!canOpen || opening} style={{
          width: '100%', padding: 16, fontSize: 17, fontWeight: 800,
          background: 'linear-gradient(90deg,var(--accent),var(--gradient))', color: '#fff',
          border: 'none', borderRadius: 14, cursor: 'pointer',
          opacity: !canOpen || opening ? 0.4 : 1,
          boxShadow: '0 8px 24px rgba(34,211,238,0.35)',
        }}>
          {opening ? '…' : isLottery ? `Купить билет и открыть (${detail?.ticketPrice || '—'} жьгъе)` : 'Открыть за 1 ключ'}
        </button>

        {detail && (
          <>
            <h3 style={{ fontSize: 14, marginTop: 22, marginBottom: 8, opacity: 0.85 }}>Шансы</h3>
            <div style={{ background: 'var(--card-bg)', borderRadius: 14, padding: 12, border: '1px solid var(--card-border)' }}>
              {detail.items.map((it: any) => (
                <div key={it.itemId} style={{
                  display: 'flex', alignItems: 'center', gap: 10,
                  padding: '7px 0', borderBottom: '1px solid var(--card-border)', fontSize: 12,
                }}>
                  <div style={{ flexShrink: 0 }}><ItemPreview item={it} size="sm" /></div>
                  <div style={{ flex: 1 }}>
                    <div style={{ color: it.rarityColor, fontWeight: 700 }}>{it.name}</div>
                    <div style={{ fontSize: 10, opacity: 0.55 }}>{it.rarityName}</div>
                  </div>
                  <div style={{ opacity: 0.75 }}>{(it.probability * 100).toFixed(2)}%</div>
                </div>
              ))}
            </div>
            {detail.pityRule && (
              <div style={{ fontSize: 11, opacity: 0.6, marginTop: 8 }}>
                Pity: {detail.pityRule.minRarityName}+ гарантированно через {detail.pityRule.thresholdN} открытий
              </div>
            )}
          </>
        )}

        {reveal && (
          <CaseRevealModal
            caseData={reveal.caseData}
            result={reveal.result}
            onClose={() => { setReveal(null); openDetail(selected); }}
          />
        )}
      </div>
    );
  }

  return (
    <div>
      <h2 style={{ fontSize: 16, marginBottom: 12 }}>Кейсы и лотереи</h2>
      {cases.length === 0 && (
        <div style={{ padding: 20, background: 'var(--card-bg)', borderRadius: 12, opacity: 0.7 }}>Пока нет кейсов</div>
      )}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {cases.map(c => {
          const isLottery = (c.kind || 'box') === 'lottery';
          const cColor: string = c.color || (isLottery ? '#f59e0b' : '#22d3ee');
          return (
            <button key={c.id} onClick={() => openDetail(c)} style={{
              padding: 14, background: 'var(--card-bg)',
              borderRadius: 'var(--radius)', border: `1px solid ${cColor}55`,
              boxShadow: `0 0 14px ${cColor}22`,
              textAlign: 'left', color: 'var(--text)', width: '100%', cursor: 'pointer',
              display: 'flex', alignItems: 'center', gap: 10,
            }}>
              <div style={{ fontSize: 28, filter: `drop-shadow(0 0 8px ${cColor})` }}>{isLottery ? '🎟' : '🎁'}</div>
              <div style={{ flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontWeight: 700 }}>{c.name}</span>
                  <span style={{
                    padding: '1px 6px', fontSize: 9, fontWeight: 700, letterSpacing: 1,
                    background: `${cColor}33`,
                    color: cColor, borderRadius: 4,
                  }}>{isLottery ? 'ЛОТЕРЕЯ' : 'КЕЙС'}</span>
                </div>
                <div style={{ fontSize: 11, opacity: 0.65, marginTop: 3 }}>
                  {!isLottery && (
                    <span style={{ color: cColor, fontWeight: 700 }}>
                      🔑 {c.keyName}: {c.keysOwned}
                    </span>
                  )}
                  {isLottery && `Билет: ${c.ticketPrice} жьгъе`}
                  {c.dailyLimitRemaining !== null && ` · Осталось: ${c.dailyLimitRemaining}`}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      <h2 style={{ fontSize: 14, marginTop: 22, marginBottom: 10 }}>Мои открытия</h2>
      {openings.length === 0 && (
        <div style={{ padding: 16, background: 'var(--card-bg)', borderRadius: 12, opacity: 0.7, fontSize: 12 }}>Пока ничего</div>
      )}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {openings.map(o => (
          <div key={o.id} style={{
            padding: '8px 12px', background: 'var(--card-bg)', borderRadius: 10,
            borderLeft: `3px solid ${o.rarityColor}`, fontSize: 12,
            display: 'flex', justifyContent: 'space-between',
          }}>
            <span>{o.itemName} <span style={{ opacity: 0.5 }}>из {o.caseName}</span></span>
            <span style={{ color: o.rarityColor }}>{o.rarityName}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

const segBtn = (active: boolean): CSSProperties => ({
  flex: 1, padding: 10, fontSize: 13, fontWeight: 700, border: 'none', borderRadius: 8, cursor: 'pointer',
  background: active ? 'linear-gradient(90deg,#22d3ee,#8b5cf6)' : 'transparent',
  color: active ? '#fff' : '#a9b2cc',
});
const smallBtn = (bg: string): CSSProperties => ({
  padding: '7px 12px', fontSize: 12, fontWeight: 700, background: bg, color: '#070912',
  border: 'none', borderRadius: 7, cursor: 'pointer',
});