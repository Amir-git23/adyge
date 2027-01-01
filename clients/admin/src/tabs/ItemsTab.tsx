import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { api } from '../api';
import { toast } from '../components/Toast';
import { ItemEditor } from '../components/ItemEditor';
import { EMOJI_FONT, ItemPreview } from '../components/ItemPreview';
import { PLAYER_THEME_DEFAULTS, categoryMeta } from '../components/itemForms';
import { dataColor } from '../components/tint';
import { TanksCatalogView } from '../components/TankCatalogCards';

export function ItemsTab() {
  const [sub, setSub] = useState<'items' | 'tanks' | 'rarities'>('items');
  return (
    <div>
      <h1 style={{ fontSize: 26, marginBottom: 16 }}>Предметы и редкости</h1>
      <div className="lg lg--quiet" style={{ display: 'flex', gap: 4, marginBottom: 20, background: 'var(--surface)', borderRadius: 12, padding: 4, width: 320 }}>
        <button onClick={() => setSub('items')} style={seg(sub === 'items')}>Предметы</button>
        <button onClick={() => setSub('tanks')} style={seg(sub === 'tanks')}>🪖 Танки</button>
        <button onClick={() => setSub('rarities')} style={seg(sub === 'rarities')}>Редкости</button>
      </div>
      {sub === 'items' && <ItemsView />}
      {sub === 'tanks' && (
        <div>
          <div style={{ fontSize: 13, opacity: 0.7, marginBottom: 12 }}>Машины «Танков» продаются в магазине игрока отдельным разделом «Танки». Цены и характеристики — здесь, покупки и улучшения — в гараже игрока.</div>
          <TanksCatalogView compact />
        </div>
      )}
      {sub === 'rarities' && <RaritiesView />}
    </div>
  );
}

// Быстрый код из русского названия редкости: «Эпическая» → «epicheskaya»
export function slugifyRu(s: string): string {
  const map: Record<string, string> = {
    а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i',
    й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't',
    у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '',
    э: 'e', ю: 'yu', я: 'ya',
  };
  return s.toLowerCase().split('').map(ch => map[ch] ?? ch)
    .filter(ch => /[a-z0-9_]/.test(ch))
    .join('').replace(/_{2,}/g, '_').slice(0, 40) || 'rarity';
}

const RARITY_PRESETS = [
  { code: 'common', name: 'Обычная', color: 'var(--text-muted)' },
  { code: 'rare', name: 'Редкая', color: '#3b82f6' },
  { code: 'epic', name: 'Эпическая', color: 'var(--violet)' },
  { code: 'legendary', name: 'Легендарная', color: 'var(--orange)' },
  { code: 'mythic', name: 'Мифическая', color: 'var(--danger)' },
];
const RARITY_COLORS = [
  'var(--text-muted)', '#3b82f6', 'var(--violet)', 'var(--orange)', 'var(--danger)', 'var(--ok)',
  'var(--pink)', 'var(--accent)', 'var(--warn)', '#f97316', 'var(--violet)', '#64748b',
];

function RaritiesView() {
  const [list, setList] = useState<any[]>([]);
  const [form, setForm] = useState({ name: '', color: 'var(--text-muted)' });
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editForm, setEditForm] = useState<{ name: string; color: string; sortOrder: number | string }>({ name: '', color: '', sortOrder: 0 });
  const [busy, setBusy] = useState(false);

  async function load() { setList((await api('/api/admin/items/rarities')).rarities); }
  useEffect(() => { load(); }, []);

  const nextOrder = () => list.reduce((m, r) => Math.max(m, r.sortOrder || 0), 0) + 10;

  async function create(preset?: { code: string; name: string; color: string }) {
    setBusy(true);
    try {
      const body = preset
        ? { code: preset.code, name: preset.name, color: preset.color, sortOrder: nextOrder() }
        : { code: slugifyRu(form.name), name: form.name.trim(), color: form.color, sortOrder: nextOrder() };
      await api('/api/admin/items/rarities', { method: 'POST', body: JSON.stringify(body) });
      if (!preset) setForm({ name: '', color: 'var(--text-muted)' });
      load();
    } catch (e: any) { toast(e.message, 'error'); }
    setBusy(false);
  }

  async function seedDefaults() {
    setBusy(true);
    for (const p of RARITY_PRESETS) {
      try { await create(p); } catch {}
    }
    setBusy(false);
    load();
  }

  async function toggle(r: any) {
    await api(`/api/admin/items/rarities/${r.id}`, { method: 'PATCH', body: JSON.stringify({ active: !r.active }) });
    load();
  }
  function startEdit(r: any) {
    setEditingId(r.id);
    setEditForm({ name: r.name, color: r.color, sortOrder: r.sortOrder });
  }
  async function saveEdit(id: number) {
    try {
      await api(`/api/admin/items/rarities/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: editForm.name, color: editForm.color, sortOrder: parseInt(String(editForm.sortOrder), 10) || 0 }),
      });
      setEditingId(null);
      load();
    } catch (e: any) { toast(e.message, 'error'); }
  }

  return (
    <div>
      <div style={cardStyle}>
        <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 10 }}>
          Новая редкость <span style={{ opacity: 0.55, fontWeight: 400, fontSize: 12 }}>— код создастся сам из названия</span>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <input placeholder="Название, напр. «Реликвия»" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} style={inp(220)} />
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', maxWidth: 260 }}>
            {RARITY_COLORS.map(c => (
              <button key={c} onClick={() => setForm({ ...form, color: c })} title={c} style={{
                width: 24, height: 24, borderRadius: '50%', cursor: 'pointer', background: c,
                border: form.color === c ? '2px solid #fff' : '1px solid rgba(255,255,255,0.25)',
                boxShadow: form.color === c ? `0 0 10px ${c}` : 'none',
              }} />
            ))}
          </div>
          <input type="color" value={form.color} onChange={e => setForm({ ...form, color: e.target.value })} style={{ width: 40, height: 36, padding: 2, borderRadius: 8, border: '1px solid var(--border)', background: 'var(--field)', cursor: 'pointer' }} />
          <span style={{
            padding: '6px 14px', borderRadius: 9, fontSize: 14, fontWeight: 800,
            background: 'rgba(0,0,0,0.35)', border: `1.5px solid ${form.color}`,
            color: form.color, textShadow: `0 0 8px ${form.color}66`,
          }}>
            {form.name.trim() || 'Как будет выглядеть'}
          </span>
          <button onClick={() => create()} disabled={!form.name.trim() || busy} style={btn}>Создать</button>
        </div>
        {list.length === 0 && (
          <div style={{ marginTop: 12, padding: 12, background: 'rgba(34, 211, 238, 0.08)', border: '1px solid rgba(34, 211, 238, 0.35)', borderRadius: 10 }}>
            <div style={{ fontSize: 14, marginBottom: 8, opacity: 0.85 }}>
              Редкостей пока нет. Создай свои — или залей готовый стандартный набор одной кнопкой:
            </div>
            <button onClick={seedDefaults} disabled={busy} style={btn}>★ Стандартный набор (5 редкостей)</button>
          </div>
        )}
      </div>

      <div style={cardStyle}>
        <div style={tableScroll}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr style={theadRow}><th style={th}>ID</th><th style={th}>Code</th><th style={th}>Название</th><th style={th}>Цвет</th><th style={th}>Порядок</th><th style={th}>Активна</th><th style={{ ...th, ...stickyLast }}></th></tr></thead>
            <tbody>
              {list.map(r => (
                <tr key={r.id} style={tbodyRow}>
                  <td style={td}>{r.id}</td>
                  <td style={td}><code style={{ color: 'var(--accent)' }}>{r.code}</code></td>
                  <td style={td}>
                    {editingId === r.id ? (
                      <input value={editForm.name} onChange={e => setEditForm({ ...editForm, name: e.target.value })} style={inp(160)} />
                    ) : (
                      <span style={{ color: r.color, fontWeight: 700 }}>● {r.name}</span>
                    )}
                  </td>
                  <td style={td}>
                    {editingId === r.id ? (
                      <input type="color" value={editForm.color} onChange={e => setEditForm({ ...editForm, color: e.target.value })} style={{ width: 34, height: 26, padding: 1, border: '1px solid var(--border)', borderRadius: 6, background: 'var(--field)', cursor: 'pointer' }} />
                    ) : (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                        <span style={{ display: 'inline-block', width: 22, height: 22, background: r.color, borderRadius: 5, boxShadow: `0 0 8px ${r.color}88` }} />
                        <code style={{ fontSize: 12, opacity: 0.6 }}>{r.color}</code>
                      </span>
                    )}
                  </td>
                  <td style={td}>
                    {editingId === r.id ? (
                      <input type="number" value={editForm.sortOrder} onChange={e => setEditForm({ ...editForm, sortOrder: e.target.value })} style={inp(70)} />
                    ) : r.sortOrder}
                  </td>
                  <td style={td}>
                    <button onClick={() => toggle(r)} style={{ ...sBtn, background: r.active ? 'var(--ok)' : 'var(--text-muted)', color: 'var(--on-accent)' }}>
                      {r.active ? 'Вкл' : 'Выкл'}
                    </button>
                  </td>
                  <td style={td}>
                    {editingId === r.id ? (
                      <span style={{ display: 'flex', gap: 4 }}>
                        <button onClick={() => saveEdit(r.id)} style={{ ...sBtn, background: 'var(--ok)', color: 'var(--on-accent)' }}>Сохранить</button>
                        <button onClick={() => setEditingId(null)} style={{ ...sBtn, background: 'var(--surface-2)', color: 'var(--text)', border: '1px solid var(--border)' }}>Отмена</button>
                      </span>
                    ) : (
                      <button onClick={() => startEdit(r)} style={sBtn}>✎ Изменить</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div style={{ fontSize: 12, opacity: 0.55, marginTop: 10, lineHeight: 1.5 }}>
          «Порядок» — от обычных к редким (чем больше, тем ценнее). Порядок влияет на шкалу шансов
          в кейсах и на гарантию Pity: редкости с порядком ≥ заданного считаются «редкими».
        </div>
      </div>
    </div>
  );
}

// ============ СПИСОК ПРЕДМЕТОВ ============

function ItemsView() {
  const [items, setItems] = useState<any[]>([]);
  const [rarities, setRarities] = useState<any[]>([]);
  const [modules, setModules] = useState<any[]>([]);
  const [editing, setEditing] = useState<any | null>(null);
  const [showEditor, setShowEditor] = useState(false);
  const [notice, setNotice] = useState('');
  const toastTimer = useRef<number | undefined>(undefined);

  async function load() {
    const [i, r, m] = await Promise.all([
      api('/api/admin/items?includeArchived=1'),
      api('/api/admin/items/rarities'),
      api('/api/admin/modules').catch(() => ({ modules: [] })),
    ]);
    setItems(i.items); setRarities(r.rarities); setModules(m.modules || []);
  }
  useEffect(() => { load(); }, []);
  useEffect(() => () => window.clearTimeout(toastTimer.current), []);

  async function toggleShop(it: any) {
    await api(`/api/admin/items/${it.id}`, { method: 'PATCH', body: JSON.stringify({ inShop: !it.inShop }) });
    load();
  }
  async function archive(it: any) {
    if (!confirm(`Архивировать «${it.name}»?`)) return;
    await api(`/api/admin/items/${it.id}/archive`, { method: 'POST' });
    load();
  }

  // Редактор: создание и правка — одна панель
  function openEditor(item: any | null) { setEditing(item); setShowEditor(true); }
  function closeEditor() { setShowEditor(false); setEditing(null); }
  function onSaved(item: any, created: boolean) {
    closeEditor();
    load();
    setNotice(created ? `Предмет «${item?.name ?? ''}» создан` : `Изменения «${item?.name ?? ''}» сохранены`);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setNotice(''), 3500);
  }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 16 }}>
        <div style={{ fontSize: 14, color: 'var(--text-muted)' }}>Всего предметов: {items.length}</div>
        <button onClick={() => openEditor(null)} style={btn}>+ Новый предмет</button>
      </div>

      {notice && <Toast text={notice} />}

      {showEditor && (
        <ItemEditor
          initial={editing}
          items={items}
          rarities={rarities}
          modules={modules}
          onClose={closeEditor}
          onSaved={onSaved}
          onRaritiesChanged={load}
        />
      )}

      <div style={cardStyle}>
        <div style={tableScroll}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr style={theadRow}><th style={th}>ID</th><th style={th}>Вид</th><th style={th}>Название</th><th style={th}>Категория</th><th style={th}>Редкость</th><th style={th}>Цена</th><th style={th}>SB</th><th style={th}>Магазин</th><th style={th}>Статус</th><th style={{ ...th, ...stickyLast }}></th></tr></thead>
            <tbody>
              {items.map(it => {
                const meta = categoryMeta(it.category);
                return (
                  <tr key={it.id} style={tbodyRow}>
                    <td style={td}>{it.id}</td>
                    <td style={{ ...td, width: 56 }}>
                      {/* миниатюра на тёмном «экране телефона» — как её видит игрок */}
                      <span style={thumbStyle}><ItemPreview item={it} size="sm" /></span>
                    </td>
                    <td style={{ ...td, minWidth: 160 }}>
                      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>{it.name}</div>
                      <code style={{ fontSize: 11.5, color: 'var(--accent)' }}>{it.code}</code>
                      {it.description && <div style={{ fontSize: 11.5, color: 'var(--text-muted)', maxWidth: 260 }}>{it.description}</div>}
                    </td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }} title={it.category}><span style={{ fontFamily: EMOJI_FONT }}>{meta.icon}</span> {meta.label}</td>
                    <td style={{ ...td, whiteSpace: 'nowrap', ...dataColor(it.rarityColor) }}>{it.rarityName || '—'}</td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}>{it.price ?? '—'}</td>
                    <td style={{ ...td, color: 'var(--text-muted)' }} title="Нельзя продать (soulbound)">{it.soulbound ? '✓' : ''}</td>
                    <td style={td}><button onClick={() => toggleShop(it)} style={sBtn}>{it.inShop ? 'Вкл' : 'Выкл'}</button></td>
                    <td style={{ ...td, whiteSpace: 'nowrap', color: 'var(--text-muted)' }}>
                      {it.archivedAt ? '🗄 архив' : it.active ? '' : 'выкл'}
                    </td>
                  <td style={{ ...td, whiteSpace: 'nowrap', ...stickyLast }}>
                    {!it.archivedAt && (
                      <>
                        <button onClick={() => openEditor(it)} style={{ ...sBtn, background: 'var(--violet)', color: 'var(--on-accent)', marginRight: 4 }}>Изменить</button>
                        <button onClick={() => archive(it)} style={{ ...sBtn, background: 'var(--danger)', color: 'var(--on-accent)' }}>Архив</button>
                      </>
                    )}
                    {it.archivedAt && (
                      <button
                        onClick={async () => {
                          if (!confirm(`Удалить «${it.name}» НАВСЕГДА?`)) return;
                          try {
                            await api(`/api/admin/items/${it.id}/permanent?force=1`, { method: 'DELETE' });
                            await load();
                          } catch (e: any) { toast(e.message, 'error'); }
                        }}
                        style={{ ...sBtn, background: 'var(--danger)', color: 'var(--on-accent)' }}
                      >Удалить</button>
                    )}
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

/** Короткое сообщение о результате действия — вместо alert */
function Toast({ text }: { text: string }) {
  return (
    <div className="lg" role="status" style={{
      position: 'fixed', bottom: 24, left: '50%', transform: 'translateX(-50%)', zIndex: 90,
      padding: '10px 18px', borderRadius: 12, fontSize: 14, fontWeight: 600,
      background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--ok)',
      boxShadow: '0 10px 30px color-mix(in srgb, var(--bg-deep) 60%, transparent)', whiteSpace: 'nowrap', maxWidth: 'calc(100vw - 48px)', overflow: 'hidden', textOverflow: 'ellipsis',
    }}>
      <span style={{ color: 'var(--ok)', marginRight: 8 }}>✓</span>{text}
    </div>
  );
}

// ============ Стили ============

const cardStyle: CSSProperties = {
  background: 'linear-gradient(145deg, var(--surface) 0%, var(--bg-deep) 100%)',
  border: '1px solid var(--border-soft)', borderRadius: 18, padding: 18,
};
const thumbStyle: CSSProperties = {
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minWidth: 48, minHeight: 48, padding: 4,
  borderRadius: 12, background: PLAYER_THEME_DEFAULTS.bg, color: PLAYER_THEME_DEFAULTS.textColor, fontFamily: EMOJI_FONT, lineHeight: 1,
};
const theadRow: CSSProperties = { textAlign: 'left', fontSize: 12 };
const tbodyRow: CSSProperties = { borderTop: '1px solid var(--surface-2)', fontSize: 12 };
const th: CSSProperties = { padding: '8px 8px', fontWeight: 600 };
const td: CSSProperties = { padding: '8px 8px' };
/** Таблица прокручивается внутри карточки, если колонки не помещаются в узкой области содержимого */
const tableScroll: CSSProperties = { overflowX: 'auto' };
// Колонка действий прилипает к правому краю: на узком экране кнопки «Изменить»/«Архив»
// не уезжают за горизонтальную прокрутку
const stickyLast: CSSProperties = { position: 'sticky', right: 0, background: 'var(--surface)', boxShadow: '-10px 0 14px -10px rgba(15,23,42,0.35)', zIndex: 1 };
const seg = (active: boolean): CSSProperties => ({
  flex: 1, padding: 10, fontSize: 14, fontWeight: 700, border: 'none', borderRadius: 8, cursor: 'pointer',
  background: active ? 'linear-gradient(90deg,var(--accent),var(--violet))' : 'transparent',
  color: active ? 'var(--accent-text)' : 'var(--text-muted)',
});
const inp = (w?: number): CSSProperties => ({
  padding: 10, fontSize: 14, background: 'var(--field)', color: 'var(--text)',
  border: '1px solid var(--border)', borderRadius: 9, outline: 'none', width: w ?? '100%',
});
const btn: CSSProperties = {
  padding: '10px 18px', fontSize: 14, fontWeight: 700,
  background: 'linear-gradient(90deg,var(--accent),var(--violet))', color: 'var(--accent-text)',
  border: 'none', borderRadius: 9, cursor: 'pointer', whiteSpace: 'nowrap',
};
const sBtn: CSSProperties = {
  padding: '6px 10px', fontSize: 12, fontWeight: 700,
  background: 'var(--accent)', color: 'var(--accent-text)', border: 'none', borderRadius: 6, cursor: 'pointer',
};
