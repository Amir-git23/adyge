import { useEffect, useState, type CSSProperties } from 'react';
import { api } from '../api';

export function CasesTab() {
  const [cases, setCases] = useState<any[]>([]);
  const [items, setItems] = useState<any[]>([]);
  const [rarities, setRarities] = useState<any[]>([]);
  const [showNew, setShowNew] = useState(false);

  async function load() {
    const [c, i, r] = await Promise.all([
      api('/api/admin/cases'),
      api('/api/admin/items?includeArchived=1'),
      api('/api/admin/items/rarities'),
    ]);
    setCases(c.cases); setItems(i.items); setRarities(r.rarities);
  }
  useEffect(() => { load(); }, []);

  async function simulate(id: number) {
    try {
      const r = await api(`/api/admin/cases/${id}/simulate`, { method: 'POST', body: JSON.stringify({ n: 10000 }) });
      const rr = r.result;
      const top = Object.entries(rr.byRarity).sort((a: any, b: any) => b[1] - a[1])
        .map(([k, v]: any) => `${k}: ${(v / rr.total * 100).toFixed(2)}%`).join('\n');
      alert(`Симуляция ${rr.total}:\n${top}\n\nPity сработал: ${rr.pityTriggers}`);
    } catch (e: any) { alert(e.message); }
  }
  async function toggle(c: any) {
    await api(`/api/admin/cases/${c.id}`, { method: 'PATCH', body: JSON.stringify({ active: !c.active }) });
    load();
  }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <h1 style={{ fontSize: 26, margin: 0 }}>Кейсы и лотереи</h1>
        <button onClick={() => setShowNew(!showNew)} style={btn}>{showNew ? 'Отмена' : '+ Новый'}</button>
      </div>

      {showNew && <NewCaseForm items={items} rarities={rarities} onCreated={() => { setShowNew(false); load(); }} />}

      <div style={cardStyle}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr style={theadRow}><th style={th}>ID</th><th style={th}>Code</th><th style={th}>Название</th><th style={th}>Тип</th><th style={th}>Стоимость</th><th style={th}>Версия</th><th style={th}>Активен</th><th style={th}></th></tr></thead>
          <tbody>
            {cases.map(c => {
              const isLottery = (c.kind || 'box') === 'lottery';
              return (
                <tr key={c.id} style={tbodyRow}>
                  <td style={td}>{c.id}</td>
                  <td style={td}><code style={{ fontSize: 11, color: '#22d3ee' }}>{c.code}</code></td>
                  <td style={td}>{c.name}</td>
                  <td style={td}>
                    <span style={{
                      padding: '2px 8px', fontSize: 10, fontWeight: 700,
                      background: isLottery ? '#f59e0b33' : '#22d3ee33',
                      color: isLottery ? '#f59e0b' : '#22d3ee', borderRadius: 6,
                    }}>{isLottery ? 'ЛОТЕРЕЯ' : 'КЕЙС'}</span>
                  </td>
                  <td style={td}>{isLottery ? `${c.ticketPrice} жьгъе` : `🔑 ${c.keyName}`}</td>
                  <td style={td}>v{c.activeVersionNumber || '?'}</td>
                  <td style={td}>{c.active ? '✅' : '❌'}</td>
                  <td style={td}>
                    <button onClick={() => simulate(c.id)} style={sBtn}>Симулятор</button>{' '}
                    <button onClick={() => toggle(c)} style={sBtn}>{c.active ? 'Off' : 'On'}</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function NewCaseForm({ items, rarities, onCreated }: any) {
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'box' | 'lottery'>('box');
  const [ticketPrice, setTicketPrice] = useState('');
  const [keyItemId, setKeyItemId] = useState('');
  const [tiers, setTiers] = useState<Array<{ rarityId: number; weight: number }>>([]);
  const [itemsSel, setItemsSel] = useState<Array<{ itemId: number; rarityId: number; weight: number }>>([]);
  const [pityRarityId, setPityRarityId] = useState('');
  const [pityN, setPityN] = useState('');
  const [dailyLimit, setDailyLimit] = useState('');

  const keys = items.filter((i: any) => i.category === 'key');

  function addTier() {
    if (!rarities.length) return;
    setTiers([...tiers, { rarityId: rarities[0].id, weight: 10 }]);
  }
  function addItem() {
    if (!items.length || !rarities.length) return;
    setItemsSel([...itemsSel, { itemId: items[0].id, rarityId: rarities[0].id, weight: 10 }]);
  }

  async function create() {
    if (!code || !name || !keyItemId) return alert('Заполни code/name/ключ');
    if (!tiers.length || !itemsSel.length) return alert('Добавь веса и предметы');
    if (kind === 'lottery' && !ticketPrice) return alert('Для лотереи укажи цену билета');
    try {
      await api('/api/admin/cases', {
        method: 'POST',
        body: JSON.stringify({
          code: code.trim(), name: name.trim(), keyItemId: parseInt(keyItemId, 10),
          kind,
          ticketPrice: kind === 'lottery' ? parseInt(ticketPrice, 10) : null,
          tiers, items: itemsSel,
          pity: pityRarityId && pityN ? { minRarityId: parseInt(pityRarityId, 10), thresholdN: parseInt(pityN, 10) } : null,
          dailyLimit: dailyLimit ? parseInt(dailyLimit, 10) : null,
        }),
      });
      onCreated();
    } catch (e: any) { alert(e.message); }
  }

  return (
    <div style={{ ...cardStyle, marginBottom: 20, border: '1px solid #22d3ee55' }}>
      <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 14 }}>Новый кейс / лотерея</div>

      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        {(['box', 'lottery'] as const).map(k => (
          <button key={k} onClick={() => setKind(k)} style={{
            flex: 1, padding: '12px 16px', fontSize: 13, fontWeight: 700,
            background: kind === k ? 'linear-gradient(90deg,#22d3ee,#8b5cf6)' : '#12172e',
            color: kind === k ? '#fff' : '#a9b2cc',
            border: kind === k ? 'none' : '1px solid #242b52',
            borderRadius: 10, cursor: 'pointer',
            display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4,
          }}>
            <span style={{ fontSize: 22 }}>{k === 'box' ? '🎁' : '🎟'}</span>
            <span>{k === 'box' ? 'Кейс (рулетка)' : 'Лотерея (билет)'}</span>
            <span style={{ fontSize: 10, opacity: 0.7, fontWeight: 400 }}>
              {k === 'box' ? 'Открывается за ключ' : 'Открывается за валюту'}
            </span>
          </button>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginBottom: 12 }}>
        <input placeholder="code" value={code} onChange={e => setCode(e.target.value)} style={inp()} />
        <input placeholder="Название" value={name} onChange={e => setName(e.target.value)} style={inp()} />
        {kind === 'box' ? (
          <select value={keyItemId} onChange={e => setKeyItemId(e.target.value)} style={inp()}>
            <option value="">— ключ —</option>
            {keys.map((k: any) => <option key={k.id} value={k.id}>{k.name} (#{k.id})</option>)}
          </select>
        ) : (
          <input placeholder="Цена билета (жьгъе)" value={ticketPrice}
            onChange={e => setTicketPrice(e.target.value.replace(/\D/g, ''))} style={inp()} />
        )}
      </div>

      {kind === 'lottery' && (
        <div style={{ padding: 10, background: '#f59e0b15', border: '1px solid #f59e0b44', borderRadius: 10, marginBottom: 12, fontSize: 12, opacity: 0.85 }}>
          💡 Лотерея всё равно требует поле <code>keyItemId</code> в БД — выбери любой существующий ключ как заглушку. Игроки будут платить валюту, а не ключ.
        </div>
      )}

      {kind === 'lottery' && (
        <div style={{ marginBottom: 12 }}>
          <select value={keyItemId} onChange={e => setKeyItemId(e.target.value)} style={inp()}>
            <option value="">— заглушка-ключ —</option>
            {keys.map((k: any) => <option key={k.id} value={k.id}>{k.name} (#{k.id})</option>)}
          </select>
        </div>
      )}

      <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>Веса редкостей</div>
      {tiers.map((t, i) => (
        <div key={i} style={{ display: 'flex', gap: 8, marginBottom: 6 }}>
          <select value={t.rarityId} onChange={e => { const n = [...tiers]; n[i].rarityId = parseInt(e.target.value, 10); setTiers(n); }} style={inp()}>
            {rarities.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
          <input type="number" value={t.weight} onChange={e => { const n = [...tiers]; n[i].weight = parseInt(e.target.value) || 1; setTiers(n); }} style={inp(90)} />
          <button onClick={() => setTiers(tiers.filter((_, j) => j !== i))} style={sBtn}>✕</button>
        </div>
      ))}
      <button onClick={addTier} style={sBtn}>+ редкость</button>

      <div style={{ fontSize: 13, fontWeight: 700, margin: '16px 0 8px' }}>Предметы</div>
      {itemsSel.map((it, i) => (
        <div key={i} style={{ display: 'flex', gap: 8, marginBottom: 6 }}>
          <select value={it.itemId} onChange={e => { const n = [...itemsSel]; n[i].itemId = parseInt(e.target.value, 10); setItemsSel(n); }} style={inp()}>
            {items.map(itm => <option key={itm.id} value={itm.id}>{itm.name} (#{itm.id})</option>)}
          </select>
          <select value={it.rarityId} onChange={e => { const n = [...itemsSel]; n[i].rarityId = parseInt(e.target.value, 10); setItemsSel(n); }} style={inp()}>
            {rarities.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
          <input type="number" value={it.weight} onChange={e => { const n = [...itemsSel]; n[i].weight = parseInt(e.target.value) || 1; setItemsSel(n); }} style={inp(90)} />
          <button onClick={() => setItemsSel(itemsSel.filter((_, j) => j !== i))} style={sBtn}>✕</button>
        </div>
      ))}
      <button onClick={addItem} style={sBtn}>+ предмет</button>

      <div style={{ marginTop: 16, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <select value={pityRarityId} onChange={e => setPityRarityId(e.target.value)} style={inp(180)}>
          <option value="">— pity редкость —</option>
          {rarities.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
        <input placeholder="pity через N" value={pityN} onChange={e => setPityN(e.target.value.replace(/\D/g, ''))} style={inp(140)} />
        <input placeholder="Дневной лимит" value={dailyLimit} onChange={e => setDailyLimit(e.target.value.replace(/\D/g, ''))} style={inp(140)} />
      </div>

      <button onClick={create} style={{ ...btn, marginTop: 16 }}>Создать</button>
    </div>
  );
}

const cardStyle: CSSProperties = {
  background: 'linear-gradient(145deg, #12172e 0%, #0d1124 100%)',
  border: '1px solid #1f2544', borderRadius: 18, padding: 18,
};
const theadRow: CSSProperties = { textAlign: 'left', opacity: 0.6, fontSize: 11 };
const tbodyRow: CSSProperties = { borderTop: '1px solid #1a2040', fontSize: 12 };
const th: CSSProperties = { padding: '8px 10px', fontWeight: 600 };
const td: CSSProperties = { padding: '9px 10px' };
const inp = (w?: number): CSSProperties => ({
  padding: 10, fontSize: 13, background: '#0a0e1f', color: '#e8ecf5',
  border: '1px solid #242b52', borderRadius: 9, outline: 'none', width: w ?? '100%',
});
const btn: CSSProperties = {
  padding: '10px 18px', fontSize: 13, fontWeight: 700,
  background: 'linear-gradient(90deg,#22d3ee,#8b5cf6)', color: '#fff',
  border: 'none', borderRadius: 9, cursor: 'pointer',
};
const sBtn: CSSProperties = {
  padding: '6px 10px', fontSize: 11, fontWeight: 700,
  background: '#22d3ee', color: '#070912', border: 'none', borderRadius: 6, cursor: 'pointer',
};