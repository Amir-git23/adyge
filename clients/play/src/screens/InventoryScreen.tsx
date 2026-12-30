import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { toast, confirmDialog } from '../components/Toast';
import { api } from '../api';
import { ItemPreview } from '../components/ItemPreview';
import { CaseRevealModal } from '../components/CaseRevealModal';

type Sub = 'items' | 'cases';
type CatKey = 'all' | 'avatar' | 'title' | 'cosmetic_emote' | 'cosmetic_animation' | 'cosmetic_theme' | 'key' | 'other';

// Категории: как называются, что значит для игрока и в какой слот надеваются.
// Подсказка показывается в карточке предмета — чтобы было понятно, ЗАЧЕМ он.
const CATS: Array<{ key: CatKey; label: string; icon: string; hint: string; slot: string | null }> = [
  { key: 'all', label: 'Все', icon: '🎒', hint: '', slot: null },
  { key: 'avatar', label: 'Аватары', icon: '🙂', hint: 'Картинка рядом с твоим именем — на ТВ, в профиле и в списках', slot: 'avatar' },
  { key: 'title', label: 'Титулы', icon: '🏷', hint: 'Цветная надпись под именем — на ТВ и в профиле', slot: 'title' },
  { key: 'cosmetic_emote', label: 'Эмоции', icon: '😀', hint: 'Реакции, которые можно отправлять во время партии', slot: 'emote_set' },
  { key: 'cosmetic_animation', label: 'Анимации', icon: '✨', hint: 'Анимация твоей карточки игрока', slot: 'animation_set' },
  { key: 'cosmetic_theme', label: 'Темы', icon: '🎨', hint: 'Оформление экрана телефона', slot: 'theme' },
  { key: 'key', label: 'Ключи', icon: '🔑', hint: 'Открывают кейсы — в разделе «Кейсы и ключи»', slot: null },
  { key: 'other', label: 'Прочее', icon: '📦', hint: '', slot: null },
];
const catOf = (it: any): CatKey => (CATS.some(c => c.key === it.category) ? it.category : 'other');
const catMeta = (it: any) => CATS.find(c => c.key === catOf(it)) || CATS[CATS.length - 1];

function slotForItem(it: any): string | null {
  if (it.category === 'cosmetic_theme') {
    const appliesTo = it.previewConfig?.appliesTo || 'global';
    return appliesTo === 'global' ? 'theme' : 'theme:' + appliesTo;
  }
  const byCat: Record<string, string> = {
    cosmetic_emote: 'emote_set', cosmetic_animation: 'animation_set', avatar: 'avatar', title: 'title',
  };
  return byCat[it.category] || null;
}

// «Мой образ»: слоты в порядке важности
const SLOT_ORDER = ['avatar', 'title', 'emote_set', 'animation_set', 'theme'];
const SLOT_LABEL: Record<string, string> = { avatar: 'Аватар', title: 'Титул', emote_set: 'Эмоции', animation_set: 'Анимация', theme: 'Тема' };
const SLOT_CAT: Record<string, CatKey> = { avatar: 'avatar', title: 'title', emote_set: 'cosmetic_emote', animation_set: 'cosmetic_animation', theme: 'cosmetic_theme' };
const slotLabel = (slot: string) => SLOT_LABEL[slot] || (slot.startsWith('theme:') ? `Тема: ${slot.slice(6)}` : slot);

export function InventoryScreen({ onGoShop, onEquipped }: { onGoShop?: () => void; onEquipped?: () => void } = {}) {
  const [sub, setSub] = useState<Sub>('items');
  return (
    <div style={{ padding: 16 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 10 }}>
        <h1 style={{ fontSize: 24, margin: 0, lineHeight: 1.15 }}>Инвентарь</h1>
        <span style={{ fontSize: 12, opacity: 0.6 }}>что надето и что есть</span>
      </div>
      <div className="lg" style={{ display: 'flex', gap: 4, marginBottom: 14, background: 'var(--card-bg)', borderRadius: 12, padding: 4 }}>
        <button onClick={() => setSub('items')} style={segBtn(sub === 'items')}>Мои вещи</button>
        <button onClick={() => setSub('cases')} style={segBtn(sub === 'cases')}>Кейсы и ключи</button>
      </div>
      {sub === 'items' ? <ItemsSection onGoShop={onGoShop} onEquipped={onEquipped} /> : <CasesSection />}
    </div>
  );
}

/* ==================== МОИ ВЕЩИ ==================== */

function ItemsSection({ onGoShop, onEquipped }: { onGoShop?: () => void; onEquipped?: () => void }) {
  const [items, setItems] = useState<any[]>([]);
  const [equipped, setEquipped] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [cat, setCat] = useState<CatKey>('all');
  const [detailId, setDetailId] = useState<number | null>(null);
  const [confirmSell, setConfirmSell] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  async function load() {
    setLoading(true);
    try {
      const d = await api('/api/inventory');
      setItems(d.items || []);
      setEquipped(d.equipped || {});
    } catch (e: any) { setMessage({ kind: 'err', text: e.message }); }
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  const byId = useMemo(() => new Map(items.map(i => [i.itemId, i])), [items]);
  const isEquipped = (it: any) => { const s = slotForItem(it); return !!s && equipped[s] === it.itemId; };

  // Счётчики для вкладок
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: items.length };
    for (const it of items) c[catOf(it)] = (c[catOf(it)] || 0) + 1;
    return c;
  }, [items]);

  // Видимые: сначала надетое, затем по редкости, затем по имени
  const visible = useMemo(() => items
    .filter(it => cat === 'all' || catOf(it) === cat)
    .sort((a, b) => Number(isEquipped(b)) - Number(isEquipped(a)) || (b.rarityOrder || 0) - (a.rarityOrder || 0) || a.name.localeCompare(b.name, 'ru')),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items, cat, equipped]);

  async function equip(slot: string, itemId: number | null) {
    setBusy(true); setMessage(null);
    try {
      await api('/api/inventory/equip', { method: 'POST', body: JSON.stringify({ slot, itemId }) });
      // Тема, аватар и титул применяются сразу — без перезагрузки страницы
      onEquipped?.();
      await load();
      setMessage({ kind: 'ok', text: itemId ? 'Надето ✓' : 'Снято' });
    } catch (e: any) { setMessage({ kind: 'err', text: e.message }); }
    setBusy(false);
  }

  async function sell(itemId: number, quantity: number) {
    setBusy(true); setMessage(null);
    try {
      const r = await api('/api/inventory/sell', { method: 'POST', body: JSON.stringify({ itemId, quantity }) });
      await load();
      setMessage({ kind: 'ok', text: `Продано: +${r.total} жьгъе` });
      setDetailId(null);
    } catch (e: any) { setMessage({ kind: 'err', text: e.message }); }
    setConfirmSell(false);
    setBusy(false);
  }

  const detail = detailId != null ? byId.get(detailId) || null : null;
  const dSlot = detail ? slotForItem(detail) : null;

  if (loading && items.length === 0) return <div style={{ opacity: 0.6, padding: 20 }}>Загрузка…</div>;
  if (items.length === 0) return <EmptyState text="Инвентарь пуст. Загляни в магазин — там аватары, титулы и эмоции." onGoShop={onGoShop} />;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Что надето сейчас */}
      <div>
        <SectionTitle>Мой образ</SectionTitle>
        <div style={{ display: 'flex', gap: 10, overflowX: 'auto', paddingBottom: 6, WebkitOverflowScrolling: 'touch' } as CSSProperties}>
          {[...SLOT_ORDER, ...Object.keys(equipped).filter(s => !SLOT_ORDER.includes(s))].map(slot => {
            const it = byId.get(equipped[slot]);
            return (
              <div key={slot} className="lg" onClick={() => it && setDetailId(it.itemId)}
                style={{
                  flex: '0 0 auto', width: 118, padding: 10, borderRadius: 16, textAlign: 'center',
                  background: 'var(--card-bg)',
                  border: it ? '1px solid #4ade8088' : '1px dashed var(--card-border)',
                  cursor: it ? 'pointer' : 'default', opacity: it ? 1 : 0.7,
                  display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4,
                }}>
                <div style={{ fontSize: 10, letterSpacing: 1.2, textTransform: 'uppercase', opacity: 0.6 }}>{slotLabel(slot)}</div>
                {it ? (
                  <>
                    <ItemPreview item={it} size="sm" />
                    <div style={{ fontSize: 12, fontWeight: 600, lineHeight: 1.2, height: 29, overflow: 'hidden' }}>{it.name}</div>
                  </>
                ) : (
                  <div style={{ height: 48, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 26, opacity: 0.35 }}>{CATS.find(c => c.slot === slot)?.icon || '—'}</div>
                )}
                {it ? (
                  <button disabled={busy} onClick={(e) => { e.stopPropagation(); equip(slot, null); }} style={miniBtn('#4ade80', true)}>Снять ✕</button>
                ) : (
                  <button onClick={() => { const c = SLOT_CAT[slot]; if (c) setCat(c); }} style={miniBtn('var(--card-border)', false)}>Выбрать</button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Вкладки-категории */}
      <div>
        <SectionTitle>Категории</SectionTitle>
        <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 4 } as CSSProperties}>
          {CATS.map(c => (
            <button key={c.key} onClick={() => setCat(c.key)} style={{
              flex: '0 0 auto', display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 12px', borderRadius: 999,
              fontSize: 13, fontWeight: 600, cursor: 'pointer',
              background: cat === c.key ? 'var(--accent)' : 'var(--card-bg)',
              color: cat === c.key ? '#070912' : 'var(--text)',
              border: `1px solid ${cat === c.key ? 'var(--accent)' : 'var(--card-border)'}`,
            }}>
              <span>{c.icon}</span>{c.label}
              <span style={{ opacity: 0.6, fontWeight: 500 }}>{counts[c.key] || 0}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Сетка предметов */}
      {visible.length === 0 ? (
        <EmptyState
          text={cat === 'all' ? 'Пока ничего нет' : `В категории «${CATS.find(c => c.key === cat)?.label}» пока пусто`}
          onGoShop={onGoShop}
        />
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 10 }}>
          {visible.map(it => <ItemCard key={it.itemId} it={it} equipped={isEquipped(it)} onOpen={() => { setDetailId(it.itemId); setConfirmSell(false); setMessage(null); }} />)}
        </div>
      )}

      {/* Нижний лист предмета */}
      {detail && dSlot !== undefined && (
        <ItemSheet
          it={detail} slot={dSlot} equipped={!!dSlot && equipped[dSlot] === detail.itemId}
          busy={busy} confirmSell={confirmSell} message={message}
          onClose={() => { setDetailId(null); setConfirmSell(false); setMessage(null); }}
          onEquip={() => dSlot && equip(dSlot, equipped[dSlot] === detail.itemId ? null : detail.itemId)}
          onSellAsk={() => setConfirmSell(true)}
          onSellCancel={() => setConfirmSell(false)}
          onSell={() => sell(detail.itemId, detail.quantity - 1)}
        />
      )}
      {message && !detail && (
        <div style={{
          position: 'fixed', left: 16, right: 16, bottom: 84, zIndex: 9999, pointerEvents: 'none',
          padding: '12px 16px', borderRadius: 12, fontSize: 13, fontWeight: 600, textAlign: 'center',
          background: message.kind === 'ok' ? '#14532d' : '#7f1d1d', color: '#fff',
          border: `1px solid ${message.kind === 'ok' ? '#4ade80' : '#f87171'}`,
        }}>{message.text}</div>
      )}
    </div>
  );
}

function SectionTitle({ children }: { children: any }) {
  return <div style={{ fontSize: 11, letterSpacing: 1.4, textTransform: 'uppercase', opacity: 0.55, marginBottom: 8 }}>{children}</div>;
}

function EmptyState({ text, onGoShop }: { text: string; onGoShop?: () => void }) {
  return (
    <div className="lg" style={{ padding: 28, background: 'var(--card-bg)', borderRadius: 16, border: '1px dashed var(--card-border)', textAlign: 'center' }}>
      <div style={{ fontSize: 36, marginBottom: 8 }}>🎒</div>
      <div style={{ fontSize: 16, fontWeight: 600, fontFamily: 'var(--font-display)', marginBottom: 6 }}>Пока пусто</div>
      <div style={{ fontSize: 13, opacity: 0.7, lineHeight: 1.45 }}>{text}</div>
      {onGoShop && (
        <button onClick={onGoShop} style={{
          marginTop: 14, padding: '10px 18px', borderRadius: 12, fontSize: 14, fontWeight: 600,
          background: 'var(--accent)', color: '#070912', border: 'none', cursor: 'pointer',
        }}>В магазин</button>
      )}
    </div>
  );
}

function ItemCard({ it, equipped, onOpen }: { it: any; equipped: boolean; onOpen: () => void }) {
  const meta = catMeta(it);
  const slot = slotForItem(it);
  return (
    <div className="lg" onClick={onOpen} style={{
      position: 'relative', padding: '14px 10px 12px', borderRadius: 16, textAlign: 'center', cursor: 'pointer',
      background: 'var(--card-bg)',
      border: equipped ? '2px solid #4ade80' : `1px solid ${it.rarityColor || 'var(--card-border)'}66`,
      boxShadow: equipped ? '0 0 18px #4ade8033' : 'none',
      display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6,
    }}>
      {equipped && (
        <div style={{ position: 'absolute', top: 8, right: 8, padding: '2px 7px', borderRadius: 999, fontSize: 10, fontWeight: 700, letterSpacing: 0.5, background: '#4ade80', color: '#052e16' }}>
          Надето
        </div>
      )}
      {it.quantity > 1 && (
        <div style={{ position: 'absolute', top: 8, left: 8, padding: '2px 7px', borderRadius: 999, fontSize: 11, fontWeight: 700, background: 'rgba(0,0,0,0.45)', color: 'var(--text)' }}>
          ×{it.quantity}
        </div>
      )}
      <ItemPreview item={it} size="md" />
      <div style={{ fontSize: 14, fontWeight: 600, lineHeight: 1.25, minHeight: 35, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' } as CSSProperties}>
        {it.name}
      </div>
      <div style={{ fontSize: 10.5, letterSpacing: 0.8, textTransform: 'uppercase', fontWeight: 700, color: it.rarityColor || '#8b8f99' }}>
        {it.rarityName || 'Обычный'}
      </div>
      <div style={{ fontSize: 11, opacity: 0.6, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
        <span>{meta.icon}</span>{slot ? slotLabel(slot) : meta.label}
      </div>
      {slot && !equipped && (
        <div style={{ marginTop: 2, padding: '5px 12px', borderRadius: 999, fontSize: 12, fontWeight: 600, background: 'var(--accent)', color: '#070912' }}>
          Надеть
        </div>
      )}
    </div>
  );
}

function ItemSheet({ it, slot, equipped, busy, confirmSell, message, onClose, onEquip, onSellAsk, onSellCancel, onSell }: {
  it: any; slot: string | null; equipped: boolean; busy: boolean; confirmSell: boolean;
  message: { kind: 'ok' | 'err'; text: string } | null;
  onClose: () => void; onEquip: () => void; onSellAsk: () => void; onSellCancel: () => void; onSell: () => void;
}) {
  const meta = catMeta(it);
  // Продать можно только дубликаты: последний экземпляр и «привязанное» сервер не отдаёт
  const sellable = it.sellPrice > 0 && !it.soulbound && it.quantity > 1;
  const dupQty = it.quantity - 1;
  return (
    <div onClick={onClose} style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', zIndex: 9999,
      display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
    }}>
      <div className="lg" onClick={e => e.stopPropagation()} style={{
        width: '100%', maxWidth: 480, padding: '10px 18px calc(18px + env(safe-area-inset-bottom, 0px))',
        background: 'var(--card-bg)', color: 'var(--text)',
        borderTopLeftRadius: 22, borderTopRightRadius: 22,
        borderTop: `3px solid ${it.rarityColor || 'var(--accent)'}`,
        animation: 'inv-sheet-up 0.28s cubic-bezier(0.2, 1, 0.3, 1) both',
      }}>
        <style>{`@keyframes inv-sheet-up { from { transform: translateY(40px); opacity: 0 } to { transform: translateY(0); opacity: 1 } }`}</style>
        <div style={{ width: 44, height: 4, borderRadius: 2, background: 'var(--card-border)', margin: '0 auto 12px' }} />
        <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
          <div style={{ flexShrink: 0 }}><ItemPreview item={it} size="lg" /></div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 20, fontWeight: 700, fontFamily: 'var(--font-display)', lineHeight: 1.2 }}>{it.name}</div>
            <div style={{ fontSize: 12, color: it.rarityColor || '#8b8f99', fontWeight: 700, marginTop: 3, textTransform: 'uppercase', letterSpacing: 0.8 }}>
              {it.rarityName || 'Обычный'}{it.quantity > 1 ? ` · ×${it.quantity}` : ''}
            </div>
            <div style={{ fontSize: 12, opacity: 0.7, marginTop: 4, display: 'flex', gap: 6, alignItems: 'center' }}>
              <span>{meta.icon}</span>{slot ? slotLabel(slot) : meta.label}
              {it.soulbound && <span style={{ opacity: 0.55 }}>· привязано</span>}
            </div>
          </div>
        </div>

        {meta.hint && <div style={{ fontSize: 13, lineHeight: 1.45, marginTop: 12, opacity: 0.85 }}>Что это: {meta.hint.toLowerCase()}</div>}
        {it.description && <div style={{ fontSize: 13, lineHeight: 1.45, marginTop: 6, opacity: 0.65 }}>{it.description}</div>}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 16 }}>
          {slot && (
            <button disabled={busy} onClick={onEquip} style={bigBtn(equipped ? '#4ade80' : 'var(--accent)')}>
              {equipped ? 'Снять с себя' : 'Надеть'}
            </button>
          )}
          {it.sellPrice > 0 && !it.soulbound && (
            sellable ? (
              confirmSell ? (
                <div style={{ display: 'flex', gap: 8 }}>
                  <button disabled={busy} onClick={onSell} style={{ ...bigBtn('#f87171'), flex: 1 }}>
                    Да, продать {dupQty} шт. · +{dupQty * it.sellPrice}
                  </button>
                  <button disabled={busy} onClick={onSellCancel} style={{ ...bigBtn('transparent', true), flex: 1 }}>Отмена</button>
                </div>
              ) : (
                <button disabled={busy} onClick={onSellAsk} style={bigBtn('transparent', true)}>
                  Продать дубликаты ({dupQty} шт.) · +{dupQty * it.sellPrice} жьгъе
                </button>
              )
            ) : (
              <div style={{ fontSize: 12, opacity: 0.55, textAlign: 'center' }}>
                Продажа: {it.sellPrice} жьгъе, но последний экземпляр продать нельзя
              </div>
            )
          )}
          {message && (
            <div style={{ fontSize: 13, fontWeight: 600, textAlign: 'center', color: message.kind === 'ok' ? '#4ade80' : '#f87171' }}>{message.text}</div>
          )}
          <button onClick={onClose} style={bigBtn('transparent', true)}>Закрыть</button>
        </div>
      </div>
    </div>
  );
}

/* ==================== КЕЙСЫ И КЛЮЧИ ==================== */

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
    } catch (e: any) { toast(e.message, 'error'); }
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
            <div className="lg" style={{ background: 'var(--card-bg)', borderRadius: 14, padding: 12, border: '1px solid var(--card-border)' }}>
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
        <div className="lg" style={{ padding: 20, background: 'var(--card-bg)', borderRadius: 12, opacity: 0.7 }}>Пока нет кейсов</div>
      )}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {cases.map(c => {
          const isLottery = (c.kind || 'box') === 'lottery';
          const cColor: string = c.color || (isLottery ? '#f59e0b' : '#22d3ee');
          return (
            <button className="lg" key={c.id} onClick={() => openDetail(c)} style={{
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
        <div className="lg" style={{ padding: 16, background: 'var(--card-bg)', borderRadius: 12, opacity: 0.7, fontSize: 12 }}>Пока ничего</div>
      )}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {openings.map(o => (
          <div className="lg" key={o.id} style={{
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
const miniBtn = (color: string, solid: boolean): CSSProperties => ({
  padding: '4px 10px', fontSize: 11, fontWeight: 700, borderRadius: 999, cursor: 'pointer',
  background: solid ? color : 'transparent',
  color: solid ? '#070912' : 'var(--text)',
  border: `1px solid ${color}`,
});
const bigBtn = (bg: string, outline = false): CSSProperties => ({
  width: '100%', padding: 13, fontSize: 15, fontWeight: 600, borderRadius: 14, cursor: 'pointer',
  background: outline ? 'transparent' : bg,
  color: outline ? 'var(--text)' : '#070912',
  border: outline ? '1px solid var(--card-border)' : 'none',
});
