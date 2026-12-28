import { useEffect, useState, type CSSProperties } from 'react';
import { api, SERVER_URL } from '../api';

export function ItemsTab() {
  const [sub, setSub] = useState<'items' | 'rarities'>('items');
  return (
    <div>
      <h1 style={{ fontSize: 26, marginBottom: 16 }}>Предметы и редкости</h1>
      <div style={{ display: 'flex', gap: 4, marginBottom: 20, background: '#12172e', borderRadius: 12, padding: 4, width: 320 }}>
        <button onClick={() => setSub('items')} style={seg(sub === 'items')}>Предметы</button>
        <button onClick={() => setSub('rarities')} style={seg(sub === 'rarities')}>Редкости</button>
      </div>
      {sub === 'items' ? <ItemsView /> : <RaritiesView />}
    </div>
  );
}

// Быстрый код из русского названия: «Эпическая» → «epicheskaya»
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
  { code: 'common', name: 'Обычная', color: '#94a3b8' },
  { code: 'rare', name: 'Редкая', color: '#3b82f6' },
  { code: 'epic', name: 'Эпическая', color: '#a855f7' },
  { code: 'legendary', name: 'Легендарная', color: '#f59e0b' },
  { code: 'mythic', name: 'Мифическая', color: '#ef4444' },
];
const RARITY_COLORS = [
  '#94a3b8', '#3b82f6', '#a855f7', '#f59e0b', '#ef4444', '#4ade80',
  '#ec4899', '#22d3ee', '#facc15', '#f97316', '#8b5cf6', '#64748b',
];

function RaritiesView() {
  const [list, setList] = useState<any[]>([]);
  const [form, setForm] = useState({ name: '', color: '#94a3b8' });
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
      if (!preset) setForm({ name: '', color: '#94a3b8' });
      load();
    } catch (e: any) { alert(e.message); }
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
    } catch (e: any) { alert(e.message); }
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
          <input type="color" value={form.color} onChange={e => setForm({ ...form, color: e.target.value })} style={{ width: 40, height: 36, padding: 2, borderRadius: 8, border: '1px solid #242b52', background: '#0a0e1f', cursor: 'pointer' }} />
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
            <thead><tr style={theadRow}><th style={th}>ID</th><th style={th}>Code</th><th style={th}>Название</th><th style={th}>Цвет</th><th style={th}>Порядок</th><th style={th}>Активна</th><th style={th}></th></tr></thead>
            <tbody>
              {list.map(r => (
                <tr key={r.id} style={tbodyRow}>
                  <td style={td}>{r.id}</td>
                  <td style={td}><code style={{ color: '#22d3ee' }}>{r.code}</code></td>
                  <td style={td}>
                    {editingId === r.id ? (
                      <input value={editForm.name} onChange={e => setEditForm({ ...editForm, name: e.target.value })} style={inp(160)} />
                    ) : (
                      <span style={{ color: r.color, fontWeight: 700 }}>● {r.name}</span>
                    )}
                  </td>
                  <td style={td}>
                    {editingId === r.id ? (
                      <input type="color" value={editForm.color} onChange={e => setEditForm({ ...editForm, color: e.target.value })} style={{ width: 34, height: 26, padding: 1, border: '1px solid #242b52', borderRadius: 6, background: '#0a0e1f', cursor: 'pointer' }} />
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
                    <button onClick={() => toggle(r)} style={{ ...sBtn, background: r.active ? '#22c55e' : '#64748b', color: '#0b0d12' }}>
                      {r.active ? 'Вкл' : 'Выкл'}
                    </button>
                  </td>
                  <td style={td}>
                    {editingId === r.id ? (
                      <span style={{ display: 'flex', gap: 4 }}>
                        <button onClick={() => saveEdit(r.id)} style={{ ...sBtn, background: '#22c55e', color: '#0b0d12' }}>Сохранить</button>
                        <button onClick={() => setEditingId(null)} style={{ ...sBtn, background: '#475569', color: '#fff' }}>Отмена</button>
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

// ============ ЗАГРУЗКА ФАЙЛОВ ============

async function uploadFile(file: File): Promise<string> {
  const fd = new FormData();
  fd.append('file', file);
  const res = await fetch(`${SERVER_URL}/api/admin/uploads`, {
    method: 'POST',
    body: fd,
    credentials: 'include',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message || 'Ошибка загрузки');
  return data.url as string;
}

function assetUrl(u?: string | null): string | null {
  if (!u) return null;
  if (/^(https?:)?\/\//i.test(u) || u.startsWith('data:')) return u;
  return `${SERVER_URL}${u.startsWith('/') ? '' : '/'}${u}`;
}

// ============ КАТЕГОРИИ ============

const CATEGORIES: Array<{ id: string; label: string; previewHint: string }> = [
  { id: 'cosmetic_theme', label: '🎨 Тема', previewHint: 'Настраивается фон, акценты, карточки, радиус, привязка к игре' },
  { id: 'cosmetic_emote', label: '😀 Эмоция', previewHint: 'Один или несколько эмодзи' },
  { id: 'cosmetic_animation', label: '✨ Анимация', previewHint: 'CSS-эффект: pulse / bounce / spin / glow' },
  { id: 'avatar', label: '👤 Аватар', previewHint: 'Эмодзи или картинка' },
  { id: 'title', label: '🏷 Титул', previewHint: 'Текст + цвет + свечение' },
  { id: 'key', label: '🔑 Ключ', previewHint: 'Ключ к кейсу (soulbound)' },
  { id: 'other', label: '📦 Прочее', previewHint: 'Без визуального превью' },
];

function ItemsView() {
  const [items, setItems] = useState<any[]>([]);
  const [rarities, setRarities] = useState<any[]>([]);
  const [modules, setModules] = useState<any[]>([]);
  const [editing, setEditing] = useState<any | null>(null);
  const [showForm, setShowForm] = useState(false);

  async function load() {
    const [i, r, m] = await Promise.all([
      api('/api/admin/items?includeArchived=1'),
      api('/api/admin/items/rarities'),
      api('/api/admin/modules').catch(() => ({ modules: [] })),
    ]);
    setItems(i.items); setRarities(r.rarities); setModules(m.modules || []);
  }
  useEffect(() => { load(); }, []);

  async function toggleShop(it: any) {
    await api(`/api/admin/items/${it.id}`, { method: 'PATCH', body: JSON.stringify({ inShop: !it.inShop }) });
    load();
  }
  async function archive(it: any) {
    if (!confirm(`Архивировать «${it.name}»?`)) return;
    await api(`/api/admin/items/${it.id}/archive`, { method: 'POST' });
    load();
  }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <div style={{ fontSize: 14, opacity: 0.7 }}>Всего предметов: {items.length}</div>
        <button onClick={() => { setEditing(null); setShowForm(true); }} style={btn}>+ Новый предмет</button>
      </div>

      {showForm && (
        <ItemForm
          initial={editing}
          rarities={rarities}
          modules={modules}
          onRaritiesChanged={load}
          onCancel={() => { setShowForm(false); setEditing(null); }}
          onSaved={() => { setShowForm(false); setEditing(null); load(); }}
        />
      )}

      <div style={cardStyle}>
        <div style={tableScroll}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr style={theadRow}><th style={th}>ID</th><th style={th}>Code</th><th style={th}>Название</th><th style={th}>Категория</th><th style={th}>Редкость</th><th style={th}>Цена</th><th style={th}>SB</th><th style={th}>Магазин</th><th style={th}>Архив</th><th style={th}></th></tr></thead>
            <tbody>
              {items.map(it => (
                <tr key={it.id} style={tbodyRow}>
                  <td style={td}>{it.id}</td>
                  <td style={{ ...td, whiteSpace: 'nowrap' }}><code style={{ fontSize: 12, color: '#22d3ee' }}>{it.code}</code></td>
                  <td style={td}>{it.name}</td>
                  <td style={{ ...td, fontSize: 12, overflowWrap: 'anywhere' }}>{it.category}</td>
                  <td style={{ ...td, color: it.rarityColor || '#888' }}>{it.rarityName || '—'}</td>
                  <td style={td}>{it.price ?? '—'}</td>
                  <td style={td}>{it.soulbound ? '✓' : ''}</td>
                  <td style={td}><button onClick={() => toggleShop(it)} style={sBtn}>{it.inShop ? 'Вкл' : 'Выкл'}</button></td>
                  <td style={td}>{it.archivedAt ? '🗄' : ''}</td>
                  <td style={{ ...td, whiteSpace: 'nowrap' }}>
                    {!it.archivedAt && (
                      <>
                        <button onClick={() => { setEditing(it); setShowForm(true); }} style={{ ...sBtn, background: '#8b5cf6', color: '#0b0d12', marginRight: 4 }}>✎</button>
                        <button onClick={() => archive(it)} style={{ ...sBtn, background: '#f87171', color: '#0b0d12' }}>Архив</button>
                      </>
                    )}
                    {it.archivedAt && (
                      <button
                        onClick={async () => {
                          if (!confirm(`Удалить «${it.name}» НАВСЕГДА?`)) return;
                          try {
                            await api(`/api/admin/items/${it.id}/permanent?force=1`, { method: 'DELETE' });
                            await load();
                          } catch (e: any) { alert(e.message); }
                        }}
                        style={{ ...sBtn, background: '#7f1d1d', color: '#fff' }}
                      >Удалить</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ============ ФОРМА ПРЕДМЕТА ============

function ItemForm({ initial, rarities, modules, onRaritiesChanged, onCancel, onSaved }: any) {
  const [form, setForm] = useState<any>(() => initial ? {
    code: initial.code, name: initial.name, description: initial.description || '',
    category: initial.category, rarityId: initial.rarityId ? String(initial.rarityId) : '',
    assetPath: initial.assetPath || '', previewConfig: initial.previewConfig || {},
    price: initial.price != null ? String(initial.price) : '',
    sellPrice: initial.sellPrice != null ? String(initial.sellPrice) : '',
    soulbound: initial.soulbound, inShop: initial.inShop,
  } : {
    code: '', name: '', description: '', category: 'cosmetic_theme', rarityId: '',
    assetPath: '', previewConfig: defaultCfg('cosmetic_theme'), price: '', sellPrice: '',
    soulbound: false, inShop: true,
  });

  function setCat(cat: string) {
    setForm({ ...form, category: cat, previewConfig: defaultCfg(cat) });
  }

  function setCfg(key: string, value: any) {
    setForm({ ...form, previewConfig: { ...form.previewConfig, [key]: value } });
  }

  function setCfgEffect(key: string, value: any) {
    setForm({ ...form, previewConfig: { ...form.previewConfig, effects: { ...(form.previewConfig.effects || {}), [key]: value } } });
  }

  async function onUpload(field: 'bgImage' | 'url', file?: File | null) {
    if (!file) return;
    try {
      const url = await uploadFile(file);
      setCfg(field, url);
    } catch (e: any) { alert(e.message); }
  }

  async function save() {
    try {
      const payload: any = {
        code: form.code.trim(), name: form.name.trim(),
        description: form.description || undefined,
        category: form.category,
        rarityId: form.rarityId ? parseInt(form.rarityId, 10) : null,
        assetPath: form.assetPath || null,
        previewConfig: form.previewConfig,
        price: form.price ? parseInt(form.price, 10) : null,
        sellPrice: form.sellPrice ? parseInt(form.sellPrice, 10) : null,
        soulbound: form.soulbound, inShop: form.inShop,
      };
      if (initial) {
        delete payload.code;
        await api(`/api/admin/items/${initial.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
      } else {
        await api('/api/admin/items', { method: 'POST', body: JSON.stringify(payload) });
      }
      onSaved();
    } catch (e: any) { alert(e.message); }
  }

  const catMeta = CATEGORIES.find(c => c.id === form.category);
  const cfg = form.previewConfig || {};
  const selRarity = rarities.find((r: any) => String(r.id) === String(form.rarityId));

  // Быстрое создание редкости прямо в форме предмета
  const [quickRarity, setQuickRarity] = useState(false);
  const [qrName, setQrName] = useState('');
  const [qrColor, setQrColor] = useState('#a855f7');
  async function createQuickRarity() {
    try {
      const maxOrder = rarities.reduce((m: number, r: any) => Math.max(m, r.sortOrder || 0), 0) + 10;
      const res = await api('/api/admin/items/rarities', {
        method: 'POST',
        body: JSON.stringify({ code: slugifyRu(qrName), name: qrName.trim(), color: qrColor, sortOrder: maxOrder }),
      });
      const created = (res as any)?.rarity;
      if (created) setForm((f: any) => ({ ...f, rarityId: String(created.id) }));
      setQrName('');
      setQuickRarity(false);
      onRaritiesChanged?.();
    } catch (e: any) { alert(e.message); }
  }

  return (
    <div style={{ ...cardStyle, marginBottom: 20, border: '1px solid #22d3ee55' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <div style={{ fontSize: 16, fontWeight: 700 }}>{initial ? `Редактирование: ${initial.name}` : 'Новый предмет'}</div>
        <button onClick={onCancel} style={{ ...sBtn, background: 'transparent', color: '#e8ecf5', border: '1px solid #242b52' }}>✕</button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: 20 }}>
        <div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 10 }}>
            <div>
              <label style={lbl}>Код (a-z0-9_)</label>
              <input value={form.code} onChange={e => setForm({ ...form, code: e.target.value })}
                disabled={!!initial} style={inp()} placeholder="theme_night" />
            </div>
            <div>
              <label style={lbl}>Название</label>
              <input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} style={inp()} placeholder="Ночная тема" />
            </div>
          </div>

          <div style={{ marginBottom: 10 }}>
            <label style={lbl}>Категория</label>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {CATEGORIES.map(c => (
                <button key={c.id} onClick={() => setCat(c.id)} style={{
                  padding: '8px 12px', fontSize: 12, fontWeight: 600,
                  background: form.category === c.id ? 'linear-gradient(90deg,#22d3ee,#8b5cf6)' : '#12172e',
                  color: form.category === c.id ? '#06121a' : '#a9b2cc',
                  border: form.category === c.id ? 'none' : '1px solid #242b52',
                  borderRadius: 8, cursor: 'pointer',
                }}>{c.label}</button>
              ))}
            </div>
            {catMeta && <div style={{ fontSize: 12, opacity: 0.6, marginTop: 6 }}>{catMeta.previewHint}</div>}
          </div>

          {/* ВИЗУАЛ ПО КАТЕГОРИИ */}
          <div style={{ padding: 12, background: '#0a0e1f', borderRadius: 10, marginBottom: 10 }}>
            <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 10, color: '#22d3ee' }}>Визуал предмета</div>

            {form.category === 'cosmetic_emote' && (
              <>
                <label style={lbl}>Эмодзи (через запятую, если набор)</label>
                <input
                  value={Array.isArray(cfg.emojis) ? cfg.emojis.join(',') : (cfg.emoji || '')}
                  onChange={e => {
                    const parts = e.target.value.split(',').map(s => s.trim()).filter(Boolean);
                    if (parts.length <= 1) {
                      setForm({ ...form, previewConfig: { ...cfg, emoji: parts[0] || '', emojis: undefined } });
                    } else {
                      setForm({ ...form, previewConfig: { ...cfg, emojis: parts, emoji: undefined } });
                    }
                  }}
                  style={{ ...inp(), fontSize: 22, textAlign: 'center' }}
                  placeholder="😀 или 😀,🔥,💀"
                />
              </>
            )}

            {form.category === 'cosmetic_animation' && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
                <div>
                  <label style={lbl}>Анимация</label>
                  <select value={cfg.animationName || 'pulse'} onChange={e => setCfg('animationName', e.target.value)} style={inp()}>
                    <option value="pulse">pulse</option>
                    <option value="bounce">bounce</option>
                    <option value="spin">spin</option>
                    <option value="glow">glow</option>
                  </select>
                </div>
                <div>
                  <label style={lbl}>Длительность (мс)</label>
                  <input type="number" value={cfg.duration || 1200}
                    onChange={e => setCfg('duration', parseInt(e.target.value) || 1200)} style={inp()} />
                </div>
                <div>
                  <label style={lbl}>Цвет</label>
                  <input type="color" value={cfg.color || '#22d3ee'}
                    onChange={e => setCfg('color', e.target.value)}
                    style={{ width: '100%', height: 38, padding: 4, background: '#0a0e1f', border: '1px solid #242b52', borderRadius: 9 }} />
                </div>
              </div>
            )}

            {form.category === 'cosmetic_theme' && (
              <ThemeFields cfg={cfg} modules={modules} setCfg={setCfg} setCfgEffect={setCfgEffect} onUpload={onUpload} />
            )}

            {form.category === 'avatar' && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <label style={lbl}>Эмодзи</label>
                  <input value={cfg.emoji || ''} onChange={e => setCfg('emoji', e.target.value)}
                    style={{ ...inp(), fontSize: 22, textAlign: 'center' }} placeholder="😎" maxLength={4} />
                </div>
                <div>
                  <label style={lbl}>или картинка</label>
                  <input value={cfg.url || ''} onChange={e => setCfg('url', e.target.value)} style={inp()} placeholder="/assets/uploads/…" />
                  <input type="file" accept="image/*" onChange={e => onUpload('url', e.target.files?.[0])}
                    style={{ marginTop: 6, fontSize: 12, color: '#a9b2cc' }} />
                </div>
              </div>
            )}

            {form.category === 'title' && (
              <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: 8 }}>
                <div>
                  <label style={lbl}>Текст титула</label>
                  <input value={cfg.text || ''} onChange={e => setCfg('text', e.target.value)}
                    style={inp()} placeholder="Владыка" maxLength={24} />
                </div>
                <div>
                  <label style={lbl}>Цвет</label>
                  <input type="color" value={cfg.color || '#facc15'} onChange={e => setCfg('color', e.target.value)}
                    style={{ width: '100%', height: 38, padding: 4, background: '#0a0e1f', border: '1px solid #242b52', borderRadius: 9 }} />
                </div>
                <div>
                  <label style={lbl}>Свечение</label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, height: 38, fontSize: 14 }}>
                    <input type="checkbox" checked={cfg.glow !== false}
                      onChange={e => setCfg('glow', e.target.checked)} /> Вкл
                  </label>
                </div>
              </div>
            )}

            {form.category === 'key' && (
              <div style={{ fontSize: 12, opacity: 0.65 }}>
                Ключ — визуал 🔑. Отметь Soulbound.
              </div>
            )}

            {form.category === 'other' && (
              <div style={{ fontSize: 12, opacity: 0.65 }}>Без визуального превью (иконка 📦).</div>
            )}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 10 }}>
            <div>
              <label style={lbl}>Редкость (цвет и glow — от редкости)</label>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <span style={{
                  flexShrink: 0, width: 14, height: 14, borderRadius: '50%',
                  background: selRarity?.color || 'transparent',
                  border: selRarity ? `1.5px solid ${selRarity.color}` : '1px solid #242b52',
                  boxShadow: selRarity ? `0 0 8px ${selRarity.color}99` : 'none',
                }} />
                <select value={form.rarityId} onChange={e => setForm({ ...form, rarityId: e.target.value })} style={{ ...inp(), flex: 1 }}>
                  <option value="">— без редкости —</option>
                  {rarities.map(r => <option key={r.id} value={r.id}>{r.name} (порядок {r.sortOrder})</option>)}
                </select>
                <button onClick={() => setQuickRarity(!quickRarity)} style={{ ...sBtn, background: '#8b5cf6', color: '#0b0d12', flexShrink: 0 }}>
                  + Редкость
                </button>
              </div>
              {quickRarity && (
                <div style={{ marginTop: 8, padding: 10, background: '#0a0e1f', borderRadius: 10, border: '1px solid #8b5cf655' }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: '#c4b5fd', marginBottom: 6 }}>Новая редкость (код — автоматически)</div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    <input placeholder="Название" value={qrName} onChange={e => setQrName(e.target.value)} style={{ ...inp(), flex: 1, minWidth: 120 }} />
                    <input type="color" value={qrColor} onChange={e => setQrColor(e.target.value)} style={{ width: 38, height: 36, padding: 2, border: '1px solid #242b52', borderRadius: 8, background: '#0a0e1f', cursor: 'pointer' }} />
                    <button onClick={createQuickRarity} disabled={!qrName.trim()} style={{ ...sBtn, background: '#22c55e', color: '#0b0d12' }}>Создать</button>
                  </div>
                  <div style={{ display: 'flex', gap: 4, marginTop: 6, flexWrap: 'wrap' }}>
                    {['#94a3b8', '#3b82f6', '#a855f7', '#f59e0b', '#ef4444', '#ec4899'].map(c => (
                      <button key={c} onClick={() => setQrColor(c)} style={{
                        width: 20, height: 20, borderRadius: '50%', cursor: 'pointer', background: c,
                        border: qrColor === c ? '2px solid #fff' : '1px solid rgba(255,255,255,0.25)',
                      }} />
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div>
              <label style={lbl}>Описание</label>
              <input value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} style={inp()} />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 10 }}>
            <div>
              <label style={lbl}>Цена в магазине (жьгъе)</label>
              <input value={form.price} onChange={e => setForm({ ...form, price: e.target.value.replace(/\D/g, '') })} style={inp()} />
            </div>
            <div>
              <label style={lbl}>Цена продажи дубликата</label>
              <input value={form.sellPrice} onChange={e => setForm({ ...form, sellPrice: e.target.value.replace(/\D/g, '') })} style={inp()} />
            </div>
          </div>

          <div style={{ display: 'flex', gap: 16, marginBottom: 14 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 14 }}>
              <input type="checkbox" checked={form.inShop} onChange={e => setForm({ ...form, inShop: e.target.checked })} /> В магазине
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 14 }}>
              <input type="checkbox" checked={form.soulbound} onChange={e => setForm({ ...form, soulbound: e.target.checked })} /> Soulbound
            </label>
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <button onClick={save} style={btn}>{initial ? 'Сохранить' : 'Создать'}</button>
            <button onClick={onCancel} style={{ ...btn, background: 'transparent', color: '#e8ecf5', border: '1px solid #242b52' }}>Отмена</button>
          </div>
        </div>

        <div>
          <div style={{ fontSize: 12, fontWeight: 700, color: '#22d3ee', marginBottom: 10 }}>Живой предпросмотр</div>
          <div style={{
            padding: 24, background: 'radial-gradient(circle at 50% 30%, #1a1230, #070912)',
            borderRadius: 16, border: '1px solid #242b52',
            display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12,
            minHeight: 240,
          }}>
            <PreviewLive category={form.category} config={form.previewConfig} name={form.name} />
            <div style={{ fontSize: 14, opacity: 0.8, textAlign: 'center' }}>{form.name || 'Название предмета'}</div>
            <div style={{ fontSize: 12, opacity: 0.55 }}>{catMeta?.label}</div>
          </div>
          <div style={{ fontSize: 12, opacity: 0.55, marginTop: 10, lineHeight: 1.5 }}>
            Так предмет увидят игроки в магазине, инвентаре и при открытии кейса.
          </div>
        </div>
      </div>
    </div>
  );
}

function defaultCfg(cat: string): any {
  if (cat === 'cosmetic_theme') return {
    bg: '#070912', bgImage: '', bgOverlay: 'rgba(0,0,0,0.35)',
    accent: '#22d3ee', gradient: '#8b5cf6',
    textColor: '#e8ecf5', cardBg: '#12172e', cardBorder: '#1f2544',
    navBg: 'rgba(10,14,28,0.95)', radius: 14,
    font: '', appliesTo: 'global',
    effects: { neonGlow: true, glassmorphism: false },
  };
  if (cat === 'cosmetic_emote') return { emoji: '😀' };
  if (cat === 'cosmetic_animation') return { animationName: 'pulse', duration: 1200, color: '#22d3ee' };
  if (cat === 'avatar') return { emoji: '😎' };
  if (cat === 'title') return { text: 'Владыка', color: '#facc15', glow: true };
  return {};
}

// ============ ПОЛЯ ТЕМЫ ============

function ThemeFields({ cfg, modules, setCfg, setCfgEffect, onUpload }: any) {
  const effects = cfg.effects || {};
  return (
    <div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginBottom: 8 }}>
        <ColorField label="Фон (bg)" value={cfg.bg || '#070912'} onChange={v => setCfg('bg', v)} />
        <ColorField label="Акцент" value={cfg.accent || '#22d3ee'} onChange={v => setCfg('accent', v)} />
        <ColorField label="Градиент" value={cfg.gradient || '#8b5cf6'} onChange={v => setCfg('gradient', v)} />
        <ColorField label="Текст" value={cfg.textColor || '#e8ecf5'} onChange={v => setCfg('textColor', v)} />
        <ColorField label="Карточка" value={cfg.cardBg || '#12172e'} onChange={v => setCfg('cardBg', v)} />
        <ColorField label="Рамка карточки" value={cfg.cardBorder || '#1f2544'} onChange={v => setCfg('cardBorder', v)} />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, marginBottom: 8 }}>
        <div>
          <label style={lbl}>Радиус (px)</label>
          <input type="number" value={cfg.radius ?? 14} onChange={e => setCfg('radius', parseInt(e.target.value) || 0)} style={inp()} />
        </div>
        <div>
          <label style={lbl}>Шрифт (CSS family)</label>
          <input value={cfg.font || ''} onChange={e => setCfg('font', e.target.value)} style={inp()} placeholder="system-ui или Georgia" />
        </div>
        <div>
          <label style={lbl}>Фон навигации (rgba)</label>
          <input value={cfg.navBg || 'rgba(10,14,28,0.95)'} onChange={e => setCfg('navBg', e.target.value)} style={inp()} />
        </div>
      </div>

      <div style={{ marginBottom: 8 }}>
        <label style={lbl}>Фоновая картинка (локальная, /assets/uploads/…)</label>
        <div style={{ display: 'flex', gap: 8 }}>
          <input value={cfg.bgImage || ''} onChange={e => setCfg('bgImage', e.target.value)} style={inp()} placeholder="/assets/uploads/…" />
          <input type="file" accept="image/*" onChange={e => onUpload('bgImage', e.target.files?.[0])} style={{ fontSize: 12 }} />
        </div>
        <label style={{ ...lbl, marginTop: 6 }}>Оверлей на фон (rgba)</label>
        <input value={cfg.bgOverlay || 'rgba(0,0,0,0.35)'} onChange={e => setCfg('bgOverlay', e.target.value)} style={inp()} />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 8 }}>
        <div>
          <label style={lbl}>Применяется к</label>
          <select value={cfg.appliesTo || 'global'} onChange={e => setCfg('appliesTo', e.target.value)} style={inp()}>
            <option value="global">Глобально (слот theme)</option>
            {modules.map((m: any) => (
              <option key={m.id} value={m.id}>Только для игры: {m.name} ({m.id})</option>
            ))}
          </select>
        </div>
        <div>
          <label style={lbl}>Эффекты</label>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', height: 38 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
              <input type="checkbox" checked={!!effects.neonGlow} onChange={e => setCfgEffect('neonGlow', e.target.checked)} /> Neon glow
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
              <input type="checkbox" checked={!!effects.glassmorphism} onChange={e => setCfgEffect('glassmorphism', e.target.checked)} /> Glass
            </label>
          </div>
        </div>
      </div>
    </div>
  );
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <label style={lbl}>{label}</label>
      <div style={{ display: 'flex', gap: 6 }}>
        <input type="color" value={value} onChange={e => onChange(e.target.value)}
          style={{ width: 38, height: 38, padding: 2, background: '#0a0e1f', border: '1px solid #242b52', borderRadius: 9 }} />
        <input value={value} onChange={e => onChange(e.target.value)} style={{ ...inp(), flex: 1 }} />
      </div>
    </div>
  );
}

// ============ ПРЕВЬЮ ============

function PreviewLive({ category, config, name }: any) {
  if (category === 'cosmetic_emote') {
    const arr = Array.isArray(config.emojis) && config.emojis.length ? config.emojis : [config.emoji || '😀'];
    return (
      <>
        <style>{`@keyframes adygeBounce{0%,100%{transform:translateY(0)}50%{transform:translateY(-12px)}}`}</style>
        <div style={{ fontSize: arr.length > 1 ? 48 : 80, animation: 'adygeBounce 1.6s ease-in-out infinite', display: 'flex', gap: 8 }}>
          {arr.slice(0, 6).map((e: string, i: number) => <span key={i}>{e}</span>)}
        </div>
      </>
    );
  }
  if (category === 'cosmetic_animation') {
    const n = config.animationName || 'pulse';
    const d = config.duration || 1200;
    const c = config.color || '#22d3ee';
    let kf = '';
    if (n === 'bounce') kf = '0%,100%{transform:translateY(0)}50%{transform:translateY(-14px)}';
    else if (n === 'spin') kf = '0%{transform:rotate(0)}100%{transform:rotate(360deg)}';
    else if (n === 'glow') kf = `0%,100%{box-shadow:0 0 8px ${c}}50%{box-shadow:0 0 36px ${c}}`;
    else kf = '0%,100%{transform:scale(1)}50%{transform:scale(1.15)}';
    return (
      <>
        <style>{`@keyframes adygeAnim{${kf}}`}</style>
        <div style={{
          width: 80, height: 80, borderRadius: 16,
          background: 'linear-gradient(135deg,#12172e,#1e254a)',
          border: `1px solid ${c}55`, display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: 32, color: c, animation: `adygeAnim ${d}ms ease-in-out infinite`,
        }}>✨</div>
      </>
    );
  }
  if (category === 'cosmetic_theme') {
    const bg = config.bg || '#0b0d12';
    const accent = config.accent || '#22d3ee';
    const gradient = config.gradient || '#8b5cf6';
    const textColor = config.textColor || '#e8ecf5';
    const cardBg = config.cardBg || '#12172e';
    const cardBorder = config.cardBorder || '#1f2544';
    const radius = typeof config.radius === 'number' ? config.radius : 14;
    const img = assetUrl(config.bgImage);
    const overlay = config.bgOverlay || 'rgba(0,0,0,0.35)';
    return (
      <div style={{
        width: 220, height: 160, borderRadius: radius, overflow: 'hidden', position: 'relative',
        background: img ? `${overlay} url(${img}) center/cover` : bg,
        border: `1px solid ${cardBorder}`,
        boxShadow: config.effects?.neonGlow ? `0 0 24px ${accent}55` : '0 12px 32px rgba(0,0,0,0.35)',
        padding: 12, display: 'flex', flexDirection: 'column', gap: 6, color: textColor,
      }}>
        <div style={{ height: 6, borderRadius: 3, background: accent, width: '55%', boxShadow: `0 0 8px ${accent}` }} />
        <div style={{ height: 4, borderRadius: 2, background: accent, opacity: 0.6, width: '80%' }} />
        <div style={{
          flex: 1, borderRadius: Math.max(4, radius - 4),
          background: config.effects?.glassmorphism ? `${cardBg}cc` : cardBg,
          border: `1px solid ${cardBorder}`,
          backdropFilter: config.effects?.glassmorphism ? 'blur(8px)' : undefined,
          marginTop: 4,
        }} />
        <div style={{
          padding: '4px 10px', borderRadius: 6, background: `linear-gradient(90deg,${accent},${gradient})`,
          color: '#fff', fontSize: 12, fontWeight: 700, alignSelf: 'flex-start',
        }}>{config.appliesTo && config.appliesTo !== 'global' ? `для ${config.appliesTo}` : 'глобальная'}</div>
      </div>
    );
  }
  if (category === 'avatar') {
    const url = assetUrl(config.url);
    if (url) return <img src={url} alt="" style={{ width: 90, height: 90, borderRadius: '50%', border: '2px solid #22d3ee', objectFit: 'cover' }} />;
    return (
      <div style={{
        width: 90, height: 90, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: 48, background: 'linear-gradient(135deg,#22d3ee44,#8b5cf644)', border: '2px solid #22d3ee',
      }}>{config.emoji || '😎'}</div>
    );
  }
  if (category === 'title') {
    const c = config.color || '#facc15';
    return (
      <div style={{
        padding: '8px 16px', borderRadius: 8, background: '#1e2648',
        border: `1px solid ${c}88`, color: c, fontWeight: 700, fontSize: 15,
        textShadow: config.glow !== false ? `0 0 10px ${c}` : 'none',
      }}>{config.text || name || 'Титул'}</div>
    );
  }
  if (category === 'key') return <div style={{ fontSize: 64, filter: 'drop-shadow(0 0 12px #f59e0b)' }}>🔑</div>;
  return <div style={{ fontSize: 64 }}>📦</div>;
}

// ============ Стили ============

const cardStyle: CSSProperties = {
  background: 'linear-gradient(145deg, #12172e 0%, #0d1124 100%)',
  border: '1px solid #1f2544', borderRadius: 18, padding: 18,
};
const theadRow: CSSProperties = { textAlign: 'left', fontSize: 12 };
const tbodyRow: CSSProperties = { borderTop: '1px solid #1a2040', fontSize: 12 };
const th: CSSProperties = { padding: '8px 8px', fontWeight: 600 };
const td: CSSProperties = { padding: '8px 8px' };
/** Таблица прокручивается внутри карточки, если колонки не помещаются в узкой области содержимого */
const tableScroll: CSSProperties = { overflowX: 'auto' };
const lbl: CSSProperties = { display: 'block', fontSize: 12, opacity: 0.6, marginBottom: 4 };
const seg = (active: boolean): CSSProperties => ({
  flex: 1, padding: 10, fontSize: 14, fontWeight: 700, border: 'none', borderRadius: 8, cursor: 'pointer',
  background: active ? 'linear-gradient(90deg,#22d3ee,#8b5cf6)' : 'transparent',
  color: active ? '#06121a' : '#a9b2cc',
});
const inp = (w?: number): CSSProperties => ({
  padding: 10, fontSize: 14, background: '#0a0e1f', color: '#e8ecf5',
  border: '1px solid #242b52', borderRadius: 9, outline: 'none', width: w ?? '100%',
});
const btn: CSSProperties = {
  padding: '10px 18px', fontSize: 14, fontWeight: 700,
  background: 'linear-gradient(90deg,#22d3ee,#8b5cf6)', color: '#06121a',
  border: 'none', borderRadius: 9, cursor: 'pointer',
};
const sBtn: CSSProperties = {
  padding: '6px 10px', fontSize: 12, fontWeight: 700,
  background: '#22d3ee', color: '#070912', border: 'none', borderRadius: 6, cursor: 'pointer',
};