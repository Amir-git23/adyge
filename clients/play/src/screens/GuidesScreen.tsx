import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { Icon, RoleIcon } from '../icons';

interface GuidePhase { title: string; text: string }
interface Guide {
  id: number; code: string; kind: 'game' | 'role';
  gameModuleId: string | null; roleCode: string | null;
  title: string; subtitle: string | null; goal: string | null;
  phases: GuidePhase[]; tips: string[]; mistakes: string[];
  icon: string | null; color: string | null;
  imageUrl: string | null; videoUrl: string | null;
}

const ROLE_COLOR: Record<string, string> = {
  mafia: '#ef4444', commissar: '#60a5fa', doctor: '#4ade80',
  mistress: '#ec4899', tamada: '#facc15', civilian: '#4ade80',
};

/** Названия игр для заголовков групп (гайды приходят с gameModuleId) */
const GAME_TITLES: Record<string, string> = {
  mountain_aul: 'Тайна горного аула',
  chess: 'Шахматы',
  checkers: 'Шашки',
};

export function GuidesScreen({ onBack, myRole }: { onBack?: () => void; myRole?: string | null }) {
  const [guides, setGuides] = useState<Guide[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'game' | 'role'>('all');
  const [openCode, setOpenCode] = useState<string | null>(null);

  useEffect(() => {
    // все гайды платформы: «аул» (игра + роли), шахматы, шашки — ниже они группируются по игре
    api('/api/guides')
      .then(d => setGuides(d.guides || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  // Если передана «моя роль» — сразу раскрываем её карточку
  useEffect(() => {
    if (myRole) {
      const g = guides.find(x => x.kind === 'role' && x.roleCode === myRole);
      if (g) setOpenCode(g.code);
    }
  }, [myRole, guides]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return guides.filter(g => {
      if (filter === 'game' && g.kind !== 'game') return false;
      if (filter === 'role' && g.kind !== 'role') return false;
      if (q && !(g.title.toLowerCase().includes(q) || (g.subtitle || '').toLowerCase().includes(q))) return false;
      return true;
    });
  }, [guides, query, filter]);

  const gameGuides = filtered.filter(g => g.kind === 'game');
  const roleGuides = filtered.filter(g => g.kind === 'role');
  // гайды игр — группами по игре, в порядке первого появления
  const gameGroups = useMemo(() => {
    const order: string[] = [];
    const byGame = new Map<string, Guide[]>();
    for (const g of gameGuides) {
      const key = g.gameModuleId || '';
      if (!byGame.has(key)) { byGame.set(key, []); order.push(key); }
      byGame.get(key)!.push(g);
    }
    return order.map(key => ({ key, title: GAME_TITLES[key] || key, guides: byGame.get(key)! }));
  }, [gameGuides]);

  return (
    <div style={{ padding: 16, minHeight: '100vh', display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Шапка */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <div style={{ fontSize: 22, fontWeight: 900 }}>Правила и роли</div>
          <div style={{ fontSize: 12, opacity: 0.6, marginTop: 2 }}>Справочник платформы — всегда под рукой</div>
        </div>
        {onBack && (
          <button onClick={onBack} style={{
            padding: '8px 14px', fontSize: 13, fontWeight: 700,
            background: 'transparent', color: 'var(--text, #e8ecf5)',
            border: '1px solid var(--card-border, #242b52)', borderRadius: 10, cursor: 'pointer',
          }}>Назад</button>
        )}
      </div>

      {/* Поиск + фильтры */}
      <div style={{ display: 'flex', gap: 8 }}>
        <input
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="Поиск по гайдам…"
          style={{
            flex: 1, padding: '12px 14px', fontSize: 14,
            background: 'var(--bg-input, #0a0e1f)', color: 'var(--text, #e8ecf5)',
            border: '1px solid var(--card-border, #242b52)', borderRadius: 12, outline: 'none',
          }}
        />
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        {([['all', 'Все'], ['game', 'Игры'], ['role', 'Роли']] as const).map(([id, label]) => (
          <button key={id} onClick={() => setFilter(id)} style={{
            flex: 1, padding: 10, fontSize: 13, fontWeight: 700,
            background: filter === id ? 'linear-gradient(90deg,#22d3ee,#8b5cf6)' : 'rgba(255,255,255,0.05)',
            color: filter === id ? '#fff' : '#a9b2cc',
            border: 'none', borderRadius: 10, cursor: 'pointer',
          }}>{label}</button>
        ))}
      </div>

      {loading && <div style={{ opacity: 0.6, padding: 20, textAlign: 'center' }}>Загрузка гайдов…</div>}

      {!loading && gameGroups.map(group => (
        <div key={group.key || 'other'} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {group.title && (
            <div style={{ fontSize: 12, opacity: 0.6, letterSpacing: 1, textTransform: 'uppercase', marginTop: 6 }}>
              {group.title}
            </div>
          )}
          {group.guides.map(g => (
            <GuideCard key={g.code} guide={g} open={openCode === g.code}
              onToggle={() => setOpenCode(openCode === g.code ? null : g.code)} />
          ))}
        </div>
      ))}

      {!loading && roleGuides.length > 0 && (
        <div style={{ fontSize: 12, opacity: 0.6, letterSpacing: 1, textTransform: 'uppercase', marginTop: 6 }}>
          Роли · {roleGuides.length}
        </div>
      )}
      {!loading && roleGuides.map(g => (
        <GuideCard key={g.code} guide={g} open={openCode === g.code}
          highlight={myRole === g.roleCode}
          onToggle={() => setOpenCode(openCode === g.code ? null : g.code)} />
      ))}

      {!loading && filtered.length === 0 && (
        <div style={{ opacity: 0.55, padding: 30, textAlign: 'center', fontSize: 14 }}>
          Ничего не найдено. Попробуй другой запрос.
        </div>
      )}
    </div>
  );
}

function GuideCard({ guide, open, onToggle, highlight }: {
  guide: Guide; open: boolean; onToggle: () => void; highlight?: boolean;
}) {
  const color = guide.color || (guide.roleCode ? ROLE_COLOR[guide.roleCode] : '#a855f7');
  const isGame = guide.kind === 'game';

  return (
    <div style={{
      borderRadius: 16, overflow: 'hidden',
      background: 'var(--card-bg, #12172e)',
      border: `1px solid ${highlight ? color : 'var(--card-border, #242b52)'}`,
      boxShadow: highlight ? `0 0 18px ${color}44` : 'none',
    }}>
      <button onClick={onToggle} style={{
        width: '100%', padding: 14, display: 'flex', alignItems: 'center', gap: 12,
        background: 'transparent', border: 'none', cursor: 'pointer', textAlign: 'left',
        color: 'var(--text, #e8ecf5)',
      }}>
        <div style={{
          width: 44, height: 44, borderRadius: 12, flexShrink: 0,
          background: `${color}22`, border: `1px solid ${color}66`,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
          {guide.kind === 'role' && guide.roleCode
            ? <RoleIcon role={guide.roleCode} size={26} color={color} />
            : <Icon name={(guide.icon || 'scroll') as any} size={26} color={color} />}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 15, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 8 }}>
            {guide.title}
            {highlight && (
              <span style={{ fontSize: 9, fontWeight: 800, padding: '2px 7px', borderRadius: 6, background: `${color}33`, color }}>ТВОЯ РОЛЬ</span>
            )}
          </div>
          {guide.subtitle && <div style={{ fontSize: 11, opacity: 0.6, marginTop: 2 }}>{guide.subtitle}</div>}
        </div>
        <div style={{ fontSize: 18, opacity: 0.5, transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.25s' }}>▾</div>
      </button>

      {open && (
        <div style={{ padding: '0 14px 14px', display: 'flex', flexDirection: 'column', gap: 12 }}>

          {guide.imageUrl && (
            <img src={guide.imageUrl} alt="" style={{ width: '100%', borderRadius: 10, maxHeight: 180, objectFit: 'cover' }} />
          )}
          {guide.videoUrl && (
            <video src={guide.videoUrl} controls style={{ width: '100%', borderRadius: 10, maxHeight: 220 }} />
          )}

          {guide.goal && (
            <div style={{
              padding: 12, borderRadius: 10, fontSize: 13, lineHeight: 1.55,
              background: `${color}14`, border: `1px solid ${color}44`,
            }}>
              <b style={{ color }}>Цель:</b> {guide.goal}
            </div>
          )}

          {(guide.phases || []).length > 0 && (
            <div>
              <div style={{ fontSize: 11, opacity: 0.6, letterSpacing: 1, textTransform: 'uppercase', marginBottom: 6 }}>По фазам</div>
              {(guide.phases || []).map((p, i) => (
                <div key={i} style={{
                  padding: '9px 12px', marginBottom: 6, borderRadius: 10, fontSize: 13, lineHeight: 1.5,
                  background: 'rgba(255,255,255,0.04)', border: '1px solid var(--card-border, #242b52)',
                }}>
                  <b style={{ color }}>{p.title}.</b> {p.text}
                </div>
              ))}
            </div>
          )}

          {(guide.tips || []).length > 0 && (
            <div>
              <div style={{ fontSize: 11, opacity: 0.6, letterSpacing: 1, textTransform: 'uppercase', marginBottom: 6 }}>Советы</div>
              {(guide.tips || []).map((t, i) => (
                <div key={i} style={{ fontSize: 13, lineHeight: 1.5, padding: '5px 0 5px 18px', position: 'relative', opacity: 0.9 }}>
                  <span style={{ position: 'absolute', left: 0, color }}>•</span>{t}
                </div>
              ))}
            </div>
          )}

          {(guide.mistakes || []).length > 0 && (
            <div>
              <div style={{ fontSize: 11, opacity: 0.6, letterSpacing: 1, textTransform: 'uppercase', marginBottom: 6 }}>Частые ошибки новичков</div>
              {(guide.mistakes || []).map((t, i) => (
                <div key={i} style={{ fontSize: 13, lineHeight: 1.5, padding: '5px 0 5px 18px', position: 'relative', opacity: 0.85 }}>
                  <span style={{ position: 'absolute', left: 0, color: '#f87171' }}>✕</span>{t}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
