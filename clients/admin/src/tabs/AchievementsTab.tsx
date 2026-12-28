import { useEffect, useState } from 'react';
import { api } from '../api';
import { dataColor } from '../components/tint';

// ─── Достижения: редкости, награды жьгъе (правит админ), счётчики ────────────

interface AchRow {
  id: number;
  code: string;
  name: string;
  description: string | null;
  rarity: string;
  hidden: boolean;
  icon: string | null;
  active: boolean;
  currencyAmount: number;
  unlockedCount: number;
  gameModuleId: string | null;
}

const RARITY_META: Record<string, { name: string; color: string }> = {
  common:    { name: 'Тропа новичка',   color: 'var(--text-muted)' },
  rare:      { name: 'Слава аула',      color: '#60a5fa' },
  epic:      { name: 'Песня джигита',   color: 'var(--violet)' },
  legendary: { name: 'Легенда гор',     color: 'var(--orange)' },
  mythic:    { name: 'Предание нартов', color: '#f0abfc' },
};

export function AchievementsTab() {
  const [rows, setRows] = useState<AchRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [savedId, setSavedId] = useState<number | null>(null);

  async function load() {
    setLoading(true);
    try {
      const d = await api('/api/admin/achievements');
      setRows(d.achievements || []);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { load(); }, []);

  async function save(a: AchRow) {
    const raw = drafts[a.id] ?? String(a.currencyAmount);
    const amount = Math.max(0, parseInt(raw, 10) || 0);
    await api(`/api/admin/achievements/${a.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ currencyAmount: amount }),
    });
    setSavedId(a.id);
    setTimeout(() => setSavedId(null), 1500);
    load();
  }

  async function toggleActive(a: AchRow) {
    await api(`/api/admin/achievements/${a.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ active: !a.active }),
    });
    load();
  }

  const totalUnlocked = rows.reduce((s, a) => s + a.unlockedCount, 0);

  return (
    <div>
      <h2 style={{ margin: '0 0 6px' }}>Достижения</h2>
      <div style={{ fontSize: 14, opacity: 0.65, marginBottom: 16 }}>
        Всего разблокировок у игроков: <b style={{ color: 'var(--accent)' }}>{totalUnlocked}</b>.
        Награда в жьгъе задаётся для каждого достижения и выдаётся автоматически при разблокировке.
        Условия скрытых достижений не видны игрокам до получения.
      </div>
      {loading && <div style={{ opacity: 0.6 }}>Загрузка…</div>}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {rows.map(a => {
          const rar = RARITY_META[a.rarity] || RARITY_META.common;
          return (
            <div key={a.id} style={{
              padding: 14, borderRadius: 12,
              background: 'var(--card-bg, var(--surface))',
              border: `1.5px solid ${a.active ? rar.color + '77' : 'var(--card-border, var(--border-soft))'}`,
              opacity: a.active ? 1 : 0.55,
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                <div style={{ flex: 1, minWidth: 240 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 16, fontWeight: 800 }}>{a.name}</span>
                    <span style={{
                      fontSize: 12, fontWeight: 800, padding: '2px 9px', borderRadius: 8,
                      background: `${rar.color}1f`, border: `1px solid ${rar.color}66`, ...dataColor(rar.color),
                    }}>{rar.name}</span>
                    {a.hidden && (
                      <span style={{
                        fontSize: 12.5, fontWeight: 700, padding: '2px 8px', borderRadius: 8,
                        background: 'rgba(250,204,21,0.12)', border: '1px solid rgba(250,204,21,0.5)', color: 'var(--warn)',
                      }}>условие скрыто</span>
                    )}
                    {!a.active && (
                      <span style={{
                        fontSize: 12.5, fontWeight: 700, padding: '2px 8px', borderRadius: 8,
                        background: 'rgba(248,113,113,0.12)', border: '1px solid rgba(248,113,113,0.5)', color: 'var(--danger)',
                      }}>выключено</span>
                    )}
                  </div>
                  <div style={{ fontSize: 12.5, opacity: 0.7, marginTop: 6, lineHeight: 1.5, maxWidth: 640 }}>
                    {a.description}
                  </div>
                  <div style={{ fontSize: 12, marginTop: 6, opacity: 0.75 }}>
                    Выбито игроками: <b style={{ color: 'var(--ok)' }}>{a.unlockedCount}</b>
                    {a.gameModuleId && <span> · игра: {a.gameModuleId}</span>}
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 210 }}>
                  <label style={{ fontSize: 12, opacity: 0.6 }}>Награда, жьгъе</label>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input
                      value={drafts[a.id] ?? String(a.currencyAmount)}
                      onChange={e => setDrafts(d => ({ ...d, [a.id]: e.target.value }))}
                      inputMode="numeric"
                      style={{
                        width: 110, padding: '8px 10px', fontSize: 14, borderRadius: 8,
                        background: 'var(--bg-deep)', color: 'var(--text)',
                        border: '1px solid var(--border)',
                      }}
                    />
                    <button
                      onClick={() => save(a)}
                      style={{
                        padding: '8px 14px', fontSize: 14, fontWeight: 700, borderRadius: 8,
                        background: savedId === a.id ? '#14532d' : '#1d4ed8',
                        color: '#fff', border: 'none', cursor: 'pointer',
                      }}
                    >
                      {savedId === a.id ? 'Сохранено' : 'Сохранить'}
                    </button>
                  </div>
                  <button
                    onClick={() => toggleActive(a)}
                    style={{
                      padding: '7px 12px', fontSize: 12.5, fontWeight: 700, borderRadius: 8,
                      background: a.active ? '#7f1d1d' : '#14532d', color: '#fff',
                      border: 'none', cursor: 'pointer',
                    }}
                  >
                    {a.active ? 'Выключить' : 'Включить'}
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
