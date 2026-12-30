import { useEffect, useState } from 'react';
import { api } from '../api';

// ─── Контент → Гайды: справочник ролей и игр (телефон + ТВ) ──────────────────

interface GuidePhase { title: string; text: string }
interface Guide {
  id: number; code: string; kind: 'game' | 'role';
  gameModuleId: string | null; roleCode: string | null; language: string;
  title: string; subtitle: string | null; goal: string | null;
  phases: GuidePhase[]; tips: string[]; mistakes: string[];
  icon: string | null; color: string | null;
  imageUrl: string | null; videoUrl: string | null;
  sortOrder: number; active: boolean;
}

const ICONS = ['mountain', 'dagger', 'eagle', 'horse', 'saber', 'crown', 'papakha', 'hood', 'jug', 'path', 'moon', 'sun', 'scroll', 'urn', 'trophy', 'flame', 'cards', 'scales', 'medal', 'person'];

const emptyDraft = {
  id: 0 as number,
  kind: 'role' as 'game' | 'role',
  gameModuleId: 'mountain_aul',
  roleCode: '',
  title: '',
  subtitle: '',
  goal: '',
  phasesText: '',   // «Заголовок | текст» по строке на фазу
  tipsText: '',     // по строке на совет
  mistakesText: '', // по строке на ошибку
  icon: 'scroll',
  color: 'var(--violet)',
  imageUrl: '',
  videoUrl: '',
  sortOrder: 100,
  active: true,
};
type Draft = typeof emptyDraft;

function parsePhases(text: string): GuidePhase[] {
  return text.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
    const sep = l.indexOf('|');
    if (sep === -1) return { title: 'Фаза', text: l };
    return { title: l.slice(0, sep).trim(), text: l.slice(sep + 1).trim() };
  });
}

function phasesToText(phases: GuidePhase[]): string {
  return (phases || []).map(p => `${p.title} | ${p.text}`).join('\n');
}

function draftFromGuide(g: Guide): Draft {
  return {
    id: g.id,
    kind: g.kind,
    gameModuleId: g.gameModuleId || '',
    roleCode: g.roleCode || '',
    title: g.title,
    subtitle: g.subtitle || '',
    goal: g.goal || '',
    phasesText: phasesToText(g.phases),
    tipsText: (g.tips || []).join('\n'),
    mistakesText: (g.mistakes || []).join('\n'),
    icon: g.icon || 'scroll',
    color: g.color || 'var(--violet)',
    imageUrl: g.imageUrl || '',
    videoUrl: g.videoUrl || '',
    sortOrder: g.sortOrder,
    active: g.active,
  };
}

const inputS: React.CSSProperties = {
  width: '100%', padding: '9px 12px', fontSize: 14,
  background: 'var(--bg-deep)', color: 'var(--text)',
  border: '1px solid var(--border)', borderRadius: 8, outline: 'none', boxSizing: 'border-box',
};

export function GuidesTab() {
  const [guides, setGuides] = useState<Guide[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  async function load() {
    setLoading(true);
    try {
      const d = await api('/api/admin/guides');
      setGuides(d.guides || []);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { load(); }, []);

  function flash(t: string) {
    setMsg(t);
    setTimeout(() => setMsg(''), 2500);
  }

  async function save() {
    if (!draft || !draft.title.trim()) { flash('Укажите название'); return; }
    setSaving(true);
    try {
      const body = {
        kind: draft.kind,
        gameModuleId: draft.gameModuleId || null,
        roleCode: draft.kind === 'role' ? (draft.roleCode || 'civilian') : null,
        title: draft.title,
        subtitle: draft.subtitle || null,
        goal: draft.goal || null,
        phases: parsePhases(draft.phasesText),
        tips: draft.tipsText.split('\n').map(s => s.trim()).filter(Boolean),
        mistakes: draft.mistakesText.split('\n').map(s => s.trim()).filter(Boolean),
        icon: draft.icon,
        color: draft.color,
        imageUrl: draft.imageUrl || null,
        videoUrl: draft.videoUrl || null,
        sortOrder: draft.sortOrder,
        active: draft.active,
      };
      if (draft.id) {
        await api(`/api/admin/guides/${draft.id}`, { method: 'PUT', body: JSON.stringify(body) });
        flash('Гайд сохранён');
      } else {
        await api('/api/admin/guides', { method: 'POST', body: JSON.stringify(body) });
        flash('Гайд создан');
      }
      setDraft(null);
      load();
    } catch (e: any) {
      flash(e.message || 'Ошибка сохранения');
    } finally {
      setSaving(false);
    }
  }

  async function removeGuide(g: Guide) {
    if (!confirm(`Удалить гайд «${g.title}»?`)) return;
    await api(`/api/admin/guides/${g.id}`, { method: 'DELETE' });
    flash('Гайд удалён');
    load();
  }

  async function toggleActive(g: Guide) {
    await api(`/api/admin/guides/${g.id}`, {
      method: 'PUT',
      body: JSON.stringify({ kind: g.kind, title: g.title, active: !g.active, gameModuleId: g.gameModuleId, roleCode: g.roleCode }),
    });
    load();
  }

  const gameGuides = guides.filter(g => g.kind === 'game');
  const roleGuides = guides.filter(g => g.kind === 'role');

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
        <h2 style={{ margin: 0 }}>Контент → Гайды</h2>
        <button
          onClick={() => setDraft({ ...emptyDraft })}
          style={{ padding: '9px 18px', background: 'var(--ok)', color: 'var(--on-accent)', border: 'none', borderRadius: 8, fontWeight: 700, cursor: 'pointer' }}
        >
          + Новый гайд
        </button>
      </div>

      {msg && <div style={{ padding: '8px 14px', background: '#14532d', borderRadius: 8, marginBottom: 12, fontSize: 14 }}>{msg}</div>}

      {loading && <div style={{ opacity: 0.6 }}>Загрузка…</div>}

      {!loading && !draft && (
        <>
          <Section title={`Гайды игр (${gameGuides.length})`} guides={gameGuides} onEdit={g => setDraft(draftFromGuide(g))} onDelete={removeGuide} onToggle={toggleActive} />
          <Section title={`Гайды ролей (${roleGuides.length})`} guides={roleGuides} onEdit={g => setDraft(draftFromGuide(g))} onDelete={removeGuide} onToggle={toggleActive} />
        </>
      )}

      {draft && (
        <div className="lg" style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: 16, maxWidth: 760 }}>
          <h3 style={{ margin: '0 0 12px' }}>{draft.id ? 'Редактирование гайда' : 'Новый гайд'}</h3>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <label style={lbl}>Тип
              <select value={draft.kind} onChange={e => setDraft({ ...draft, kind: e.target.value as any })} style={inputS}>
                <option value="role">Роль</option>
                <option value="game">Игра</option>
              </select>
            </label>
            <label style={lbl}>Модуль игры
              <select value={draft.gameModuleId} onChange={e => setDraft({ ...draft, gameModuleId: e.target.value })} style={inputS}>
                <option value="mountain_aul">mountain_aul (Тайна горного аула)</option>
                <option value="">Все игры (платформа)</option>
              </select>
            </label>
            {draft.kind === 'role' && (
              <label style={lbl}>Код роли
                <select value={draft.roleCode} onChange={e => setDraft({ ...draft, roleCode: e.target.value })} style={inputS}>
                  {['civilian', 'mafia', 'commissar', 'doctor', 'mistress', 'tamada'].map(r => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              </label>
            )}
            <label style={lbl}>Название
              <input value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} style={inputS} />
            </label>
            <label style={lbl}>Подзаголовок
              <input value={draft.subtitle} onChange={e => setDraft({ ...draft, subtitle: e.target.value })} style={inputS} />
            </label>
            <label style={lbl}>Цвет
              <input value={draft.color} onChange={e => setDraft({ ...draft, color: e.target.value })} style={inputS} placeholder="var(--violet)" />
            </label>
            <label style={lbl}>Иконка (SVG-ключ)
              <select value={draft.icon} onChange={e => setDraft({ ...draft, icon: e.target.value })} style={inputS}>
                {ICONS.map(i => <option key={i} value={i}>{i}</option>)}
              </select>
            </label>
            <label style={lbl}>Порядок сортировки
              <input type="number" value={draft.sortOrder} onChange={e => setDraft({ ...draft, sortOrder: parseInt(e.target.value, 10) || 0 })} style={inputS} />
            </label>
            <label style={lbl}>Картинка (URL)
              <input value={draft.imageUrl} onChange={e => setDraft({ ...draft, imageUrl: e.target.value })} style={inputS} placeholder="/assets/uploads/..." />
            </label>
            <label style={lbl}>Короткое видео (URL)
              <input value={draft.videoUrl} onChange={e => setDraft({ ...draft, videoUrl: e.target.value })} style={inputS} />
            </label>
          </div>

          <label style={{ ...lbl, marginTop: 12 }}>Цель (одна фраза — «кто ты и чего добиваешься»)
            <textarea value={draft.goal} onChange={e => setDraft({ ...draft, goal: e.target.value })} rows={2} style={inputS} />
          </label>

          <label style={{ ...lbl, marginTop: 12 }}>Фазы — по строке на фазу, формат: «Название | текст»
            <textarea value={draft.phasesText} onChange={e => setDraft({ ...draft, phasesText: e.target.value })} rows={5} style={inputS} />
          </label>

          <label style={{ ...lbl, marginTop: 12 }}>Советы — по одному в строке
            <textarea value={draft.tipsText} onChange={e => setDraft({ ...draft, tipsText: e.target.value })} rows={4} style={inputS} />
          </label>

          <label style={{ ...lbl, marginTop: 12 }}>Частые ошибки новичков — по одной в строке
            <textarea value={draft.mistakesText} onChange={e => setDraft({ ...draft, mistakesText: e.target.value })} rows={3} style={inputS} />
          </label>

          <label style={{ ...lbl, marginTop: 10, display: 'flex', alignItems: 'center', gap: 8 }}>
            <input type="checkbox" checked={draft.active} onChange={e => setDraft({ ...draft, active: e.target.checked })} />
            Активен (виден игрокам)
          </label>

          {/* Предпросмотр «как увидит игрок» */}
          <div style={{ marginTop: 16, padding: 14, borderRadius: 12, background: 'var(--bg-deep)', border: '1px solid var(--border)' }}>
            <div style={{ fontSize: 12, opacity: 0.6, letterSpacing: 1, marginBottom: 8 }}>ПРЕДПРОСМОТР (как увидит игрок)</div>
            <div style={{ border: `1px solid ${draft.color}66`, borderRadius: 12, padding: 14 }}>
              <div style={{ fontSize: 16, fontWeight: 800, color: draft.color }}>{draft.title || 'Название'}</div>
              {draft.subtitle && <div style={{ fontSize: 12, opacity: 0.7 }}>{draft.subtitle}</div>}
              {draft.goal && <div style={{ fontSize: 12.5, marginTop: 8, opacity: 0.85 }}><b style={{ color: draft.color }}>Цель:</b> {draft.goal}</div>}
              {parsePhases(draft.phasesText).slice(0, 2).map((p, i) => (
                <div key={i} style={{ fontSize: 12, marginTop: 6, opacity: 0.8 }}><b>{p.title}.</b> {p.text}</div>
              ))}
              {draft.tipsText.split('\n').filter(Boolean).slice(0, 2).map((t, i) => (
                <div key={i} style={{ fontSize: 12, opacity: 0.75, marginTop: 4 }}>• {t}</div>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
            <button onClick={save} disabled={saving} style={{
              padding: '10px 24px', background: 'var(--ok)', color: 'var(--on-accent)', border: 'none', borderRadius: 8, fontWeight: 800, cursor: 'pointer',
            }}>{saving ? 'Сохранение…' : 'Сохранить'}</button>
            <button onClick={() => setDraft(null)} style={{
              padding: '10px 24px', background: 'transparent', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 8, cursor: 'pointer',
            }}>Отмена</button>
          </div>
        </div>
      )}
    </div>
  );
}

function Section({ title, guides, onEdit, onDelete, onToggle }: {
  title: string;
  guides: Guide[];
  onEdit: (g: Guide) => void;
  onDelete: (g: Guide) => void;
  onToggle: (g: Guide) => void;
}) {
  return (
    <div style={{ marginBottom: 22 }}>
      <div style={{ fontSize: 14, opacity: 0.6, letterSpacing: 1, textTransform: 'uppercase', marginBottom: 8 }}>{title}</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {guides.map(g => (
          <div className="lg" key={g.id} style={{
            display: 'flex', alignItems: 'center', gap: 12,
            padding: '10px 14px', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10,
            opacity: g.active ? 1 : 0.55,
          }}>
            <div style={{
              width: 34, height: 34, borderRadius: 9, flexShrink: 0,
              background: `${g.color || 'var(--violet)'}22`, border: `1px solid ${g.color || 'var(--violet)'}66`,
              display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 15,
            }}>{g.kind === 'game' ? '📖' : '🎭'}</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: 14 }}>
                {g.title}
                <span style={{ fontSize: 12, opacity: 0.55, marginLeft: 8 }}>{g.code}</span>
                {g.roleCode && <span style={{ fontSize: 12, opacity: 0.55, marginLeft: 8 }}>роль: {g.roleCode}</span>}
                {g.language !== 'ru' && <span style={{ fontSize: 12, opacity: 0.55, marginLeft: 8 }}>{g.language}</span>}
              </div>
              {g.subtitle && <div style={{ fontSize: 12, opacity: 0.6 }}>{g.subtitle}</div>}
            </div>
            <button onClick={() => onToggle(g)} style={miniBtn}>{g.active ? 'Скрыть' : 'Включить'}</button>
            <button onClick={() => onEdit(g)} style={miniBtn}>Редактировать</button>
            <button onClick={() => onDelete(g)} style={{ ...miniBtn, background: '#7f1d1d', color: '#fff' }}>Удалить</button>
          </div>
        ))}
        {guides.length === 0 && <div style={{ opacity: 0.6, fontSize: 14 }}>Пусто</div>}
      </div>
    </div>
  );
}

const lbl: React.CSSProperties = { display: 'block', fontSize: 12, opacity: 0.75, marginBottom: 4 };

const miniBtn: React.CSSProperties = {
  padding: '6px 12px', fontSize: 12, fontWeight: 700,
  background: 'var(--surface-2)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 7, cursor: 'pointer',
};
