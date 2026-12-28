import { useEffect, useState } from 'react';
import { api } from '../api';
import { toast } from '../components/Toast';

export function PromosTab() {
  const [list, setList] = useState<any[]>([]);
  const [items, setItems] = useState<any[]>([]);
  const [form, setForm] = useState({
    code: '', type: 'currency', currencyAmount: '', itemId: '',
    itemQuantity: '1', maxActivations: '', perUserLimit: '1',
  });

  async function load() {
    const [p, i] = await Promise.all([
      api('/api/admin/promos'),
      api('/api/admin/items?includeArchived=1'),
    ]);
    setList(p.promos); setItems(i.items);
  }
  useEffect(() => { load(); }, []);

  async function create() {
    try {
      await api('/api/admin/promos', {
        method: 'POST',
        body: JSON.stringify({
          code: form.code.trim(),
          type: form.type,
          currencyAmount: form.currencyAmount ? parseInt(form.currencyAmount, 10) : null,
          itemId: form.itemId ? parseInt(form.itemId, 10) : null,
          itemQuantity: form.itemQuantity ? parseInt(form.itemQuantity, 10) : 1,
          maxActivations: form.maxActivations ? parseInt(form.maxActivations, 10) : null,
          perUserLimit: parseInt(form.perUserLimit, 10) || 1,
        }),
      });
      setForm({ ...form, code: '', currencyAmount: '', itemId: '' });
      load();
    } catch (e: any) { toast(e.message, 'error'); }
  }
  async function toggle(p: any) {
    await api(`/api/admin/promos/${p.id}`, { method: 'PATCH', body: JSON.stringify({ active: !p.active }) });
    load();
  }

  return (
    <div>
      <h1 style={{ fontSize: 28, marginBottom: 16 }}>Промокоды</h1>

      <div style={{ padding: 16, background: 'var(--surface-2)', borderRadius: 12, marginBottom: 20 }}>
        <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 12 }}>Новый промокод</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 8 }}>
          <input placeholder="КОД" value={form.code} onChange={e => setForm({ ...form, code: e.target.value.toUpperCase() })} style={inp()} />
          <select value={form.type} onChange={e => setForm({ ...form, type: e.target.value })} style={inp()}>
            <option value="currency">Валюта</option>
            <option value="item">Предмет</option>
            <option value="combo">Валюта + предмет</option>
          </select>
          <input placeholder="Сумма валюты" value={form.currencyAmount} onChange={e => setForm({ ...form, currencyAmount: e.target.value.replace(/\D/g, '') })} style={inp()} />
          <select value={form.itemId} onChange={e => setForm({ ...form, itemId: e.target.value })} style={inp()}>
            <option value="">— предмет —</option>
            {items.map(it => <option key={it.id} value={it.id}>{it.name}</option>)}
          </select>
          <input placeholder="Кол-во предметов" value={form.itemQuantity} onChange={e => setForm({ ...form, itemQuantity: e.target.value.replace(/\D/g, '') })} style={inp()} />
          <input placeholder="Макс. активаций" value={form.maxActivations} onChange={e => setForm({ ...form, maxActivations: e.target.value.replace(/\D/g, '') })} style={inp()} />
          <input placeholder="На пользователя" value={form.perUserLimit} onChange={e => setForm({ ...form, perUserLimit: e.target.value.replace(/\D/g, '') })} style={inp()} />
          <button onClick={create} style={btn}>Создать</button>
        </div>
      </div>

      <table>
        <thead><tr><th>ID</th><th>Code</th><th>Тип</th><th>Валюта</th><th>Предмет</th><th>Активаций</th><th>Лимит юзеру</th><th>Активен</th><th></th></tr></thead>
        <tbody>
          {list.map(p => (
            <tr key={p.id}>
              <td>{p.id}</td>
              <td><code>{p.code}</code></td>
              <td>{{ currency: 'Валюта', item: 'Предмет', combo: 'Валюта + предмет' }[p.type] || p.type}</td>
              <td>{p.currencyAmount ?? '—'}</td>
              <td>{p.itemId ? `#${p.itemId}×${p.itemQuantity}` : '—'}</td>
              <td>{p.usedCount} / {p.maxActivations ?? '∞'}</td>
              <td>{p.perUserLimit}</td>
              <td>{p.active ? '✅' : '❌'}</td>
              <td><button onClick={() => toggle(p)} style={sBtn}>{p.active ? 'Off' : 'On'}</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const inp = (): React.CSSProperties => ({
  padding: 10, fontSize: 14, background: 'var(--bg-deep)', color: 'var(--text)',
  border: '1px solid var(--border)', borderRadius: 8, outline: 'none', minWidth: 0, width: '100%',
});
const btn: React.CSSProperties = { padding: '10px 16px', fontSize: 14, fontWeight: 600, background: 'var(--warn)', color: 'var(--on-accent)', border: 'none', borderRadius: 8 };
const sBtn: React.CSSProperties = { padding: '6px 10px', fontSize: 12, fontWeight: 600, background: 'var(--warn)', color: 'var(--on-accent)', border: 'none', borderRadius: 6 };