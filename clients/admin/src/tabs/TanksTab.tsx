import { useEffect, useState, type CSSProperties } from 'react';
import { api } from '../api';
import { toast } from '../components/Toast';
import { CLASS_NAMES, STAT_SCALE, type TankClass } from '../../../../games/tanks/catalog';

// ─── «Танки»: каталог машин для ведущего ────────────────────────────────────────
// Цены, включение/отключение и характеристики. Все машины спроектированы с одним «бюджетом
// силы» (индекс ≈ 55): индекс виден здесь, чтобы правки не ломали баланс. Правки
// накладываются на базовый каталог games/tanks/catalog.ts и хранятся на сервере.

interface TankRow {
  id: string; name: string; class: TankClass; className: string; description: string; price: number; disabled: boolean;
  stats: { hp: number; speed: number; armor: number; damage: number; reload: number; shellSpeed: number; shellLife: number; turnRate: number; turretTurn: number; radius: number };
  power: { base: number; maxed: number } | undefined;
}

const inp: CSSProperties = {
  width: '100%', padding: '6px 8px', fontSize: 13, background: 'var(--bg-deep)', color: 'var(--text)',
  border: '1px solid var(--border)', borderRadius: 6, outline: 'none', fontVariantNumeric: 'tabular-nums',
};
const STAT_KEYS: Array<{ k: keyof TankRow['stats']; label: string; step: number; max: number }> = [
  { k: 'hp', label: 'Прочность', step: 1, max: 1000 }, { k: 'speed', label: 'Скорость', step: 1, max: 1000 },
  { k: 'armor', label: 'Броня (0–0.8)', step: 0.01, max: 0.8 }, { k: 'damage', label: 'Урон', step: 1, max: 500 },
  { k: 'reload', label: 'Перезарядка, с', step: 0.05, max: 20 },
];

export function TanksTab() {
  const [rows, setRows] = useState<TankRow[] | null>(null);
  const [draft, setDraft] = useState<Record<string, Partial<TankRow> & { stats?: Partial<TankRow['stats']> }>>({});
  const [busy, setBusy] = useState(false);
  const [grant, setGrant] = useState({ user: '', tankId: 'veter' });
  const [reset, setReset] = useState({ userId: '', tankId: 'aslan' });

  function load() {
    api('/api/admin/tanks/config').then((d: any) => setRows(d.catalog)).catch((e: any) => toast(e.message, 'error'));
  }
  useEffect(() => { load(); }, []);
  if (!rows) return <div>Загрузка…</div>;

  const d = (id: string) => draft[id] || {};
  const edit = (id: string, patch: any) => setDraft(prev => ({ ...prev, [id]: { ...prev[id], ...patch } }));
  const dirty = Object.keys(draft).length > 0;
  const minPower = Math.min(...rows.map(r => r.power?.base ?? 55)), maxPower = Math.max(...rows.map(r => r.power?.base ?? 55));

  async function save() {
    setBusy(true);
    try {
      const tanks: Record<string, any> = {};
      for (const [id, p] of Object.entries(draft)) {
        tanks[id] = { ...(p.price !== undefined ? { price: p.price } : {}), ...(p.disabled !== undefined ? { disabled: p.disabled } : {}), ...(p.name !== undefined ? { name: p.name } : {}), ...(p.stats ? { stats: p.stats } : {}) };
      }
      const r = await api('/api/admin/tanks/config', { method: 'PUT', body: JSON.stringify({ tanks }) });
      setRows(r.config.catalog); setDraft({});
      toast('Каталог танков сохранён');
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  }
  async function resetTank(id: string) {
    try { const r = await api(`/api/admin/tanks/config/${id}/reset`, { method: 'POST' }); setRows(r.config.catalog); setDraft({}); toast('Машина сброшена к базовым значениям'); }
    catch (e: any) { toast(e.message, 'error'); }
  }
  async function doGrant() {
    try { await api('/api/admin/tanks/grant', { method: 'POST', body: JSON.stringify({ userId: grant.user.includes(',') || Number.isNaN(+grant.user) ? grant.user : +grant.user, tankId: grant.tankId }) }); toast('Машина выдана'); }
    catch (e: any) { toast(e.message, 'error'); }
  }
  async function doReset() {
    try { await api('/api/admin/tanks/upgrades/reset', { method: 'POST', body: JSON.stringify({ userId: +reset.userId, tankId: reset.tankId }) }); toast('Улучшения сброшены'); }
    catch (e: any) { toast(e.message, 'error'); }
  }

  return (
    <div>
      <h1 style={{ fontSize: 28, marginBottom: 6 }}>Танки</h1>
      <p style={{ margin: '0 0 16px', opacity: 0.75, fontSize: 14 }}>
        Каталог машин для гаража. Индекс силы показывает «бюджет» машины: у всех он примерно равен ({minPower}–{maxPower}), потому что больше одного — меньше другого.
        Полные улучшения добавляют до +45 % к индексу; в настройках комнаты можно отключить улучшения для честного турнира.
      </p>

      <div style={{ padding: 16, background: 'var(--surface-2)', borderRadius: 12, overflowX: 'auto' }}>
        <table style={{ width: '100%', minWidth: 1180, borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr style={{ textAlign: 'left', opacity: 0.7 }}>
              <th style={th}>Машина</th><th style={th}>Класс</th><th style={th}>Цена, жьгъе</th>
              {STAT_KEYS.map(s => <th key={s.k} style={th}>{s.label}</th>)}
              <th style={th}>Индекс силы<br /><span style={{ fontWeight: 400 }}>база → макс.</span></th><th style={th}>Включена</th><th style={th} />
            </tr>
          </thead>
          <tbody>
            {rows.map(r => {
              const p = d(r.id);
              return (
                <tr key={r.id} style={{ borderTop: '1px solid var(--border-soft)' }}>
                  <td style={{ ...td, minWidth: 300 }}>
                    <input value={p.name ?? r.name} onChange={e => edit(r.id, { name: e.target.value })} style={{ ...inp, fontWeight: 700 }} />
                    <div style={{ fontSize: 11, opacity: 0.6, marginTop: 3, maxWidth: 320 }}>{r.description}</div>
                  </td>
                  <td style={{ ...td, whiteSpace: 'nowrap' }}>{r.className}</td>
                  <td style={td}><input type="number" min={0} value={p.price ?? r.price} onChange={e => edit(r.id, { price: Math.max(0, +e.target.value) })} style={{ ...inp, width: 90 }} /></td>
                  {STAT_KEYS.map(s => (
                    <td style={td} key={s.k}>
                      <input type="number" step={s.step} min={0.01} max={s.max} value={p.stats?.[s.k] ?? r.stats[s.k]}
                        onChange={e => edit(r.id, { stats: { ...(p.stats || {}), [s.k]: +e.target.value } })} style={{ ...inp, width: 76 }} />
                    </td>
                  ))}
                  <td style={{ ...td, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                    <b>{r.power?.base ?? '—'}</b> → {r.power?.maxed ?? '—'}
                  </td>
                  <td style={td}><input type="checkbox" checked={p.disabled ?? r.disabled} onChange={e => edit(r.id, { disabled: e.target.checked })} /></td>
                  <td style={td}><button type="button" className="btn-ghost" onClick={() => resetTank(r.id)}>Сброс</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div style={{ display: 'flex', gap: 10, marginTop: 12, alignItems: 'center' }}>
          <button type="button" className="btn-logout" onClick={save} disabled={!dirty || busy}>{busy ? 'Сохранение…' : 'Сохранить каталог'}</button>
          {dirty && <button type="button" className="btn-ghost" onClick={() => setDraft({})}>Отменить правки</button>}
          <span style={{ fontSize: 12, opacity: 0.65 }}>Индекс пересчитается после сохранения. «Сброс» возвращает машине базовые значения.</span>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginTop: 16 }}>
        <div style={{ padding: 16, background: 'var(--surface-2)', borderRadius: 12 }}>
          <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 10 }}>🎁 Выдать машину игроку</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input placeholder="ID или ник игрока" value={grant.user} onChange={e => setGrant({ ...grant, user: e.target.value })} style={{ ...inp, width: 180 }} />
            <select value={grant.tankId} onChange={e => setGrant({ ...grant, tankId: e.target.value })} style={{ ...inp, width: 160 }}>
              {rows.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
            <button type="button" className="btn-ghost" onClick={doGrant} disabled={!grant.user}>Выдать</button>
          </div>
          <div style={{ fontSize: 12, opacity: 0.65, marginTop: 8 }}>Без списания жьгъе; запишется в аудит и пометится в гараже игрока как «подарок ведущего».</div>
        </div>
        <div style={{ padding: 16, background: 'var(--surface-2)', borderRadius: 12 }}>
          <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 10 }}>♻️ Сбросить улучшения игрока</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input placeholder="ID игрока" type="number" value={reset.userId} onChange={e => setReset({ ...reset, userId: e.target.value })} style={{ ...inp, width: 180 }} />
            <select value={reset.tankId} onChange={e => setReset({ ...reset, tankId: e.target.value })} style={{ ...inp, width: 160 }}>
              {rows.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
            <button type="button" className="btn-ghost" onClick={doReset} disabled={!reset.userId}>Сбросить</button>
          </div>
          <div style={{ fontSize: 12, opacity: 0.65, marginTop: 8 }}>Жьгъе за улучшения не возвращается — используйте при спорных ситуациях вместе с ручным начислением.</div>
        </div>
      </div>
    </div>
  );
}

const th: CSSProperties = { padding: '6px 8px', fontWeight: 600, whiteSpace: 'nowrap' };
const td: CSSProperties = { padding: '8px 8px', verticalAlign: 'top' };
