import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { api } from '../api';
import { backBtnCss, cardCss, Chip, fmtPoints, gameLabel, PlayerLink, relativeTime, fmtDate } from './ui';

type RangeKey = 'today' | '7d' | '30d' | 'all';
type CatKey = 'all' | 'match' | 'achievement' | 'tournament';

const RANGES: Array<{ key: RangeKey; label: string }> = [
  { key: 'today', label: 'Сегодня' },
  { key: '7d', label: '7 дней' },
  { key: '30d', label: '30 дней' },
  { key: 'all', label: 'Всё время' },
];

const CATS: Array<{ key: CatKey; label: string }> = [
  { key: 'all', label: 'Все' },
  { key: 'match', label: 'Матчи' },
  { key: 'achievement', label: 'Достижения' },
  { key: 'tournament', label: 'Турниры' },
];

const GAMES: Array<{ key: string; label: string }> = [
  { key: 'all', label: 'Все игры' },
  { key: 'mountain_aul', label: 'Горный аул' },
];

const EVENT_META: Record<string, { badge: string; color: string; cat: CatKey }> = {
  match_started:       { badge: 'МН',   color: '#22d3ee', cat: 'match' },
  match_finished:      { badge: 'МФ',   color: '#4ade80', cat: 'match' },
  achievement:         { badge: 'ДСТ',  color: '#f59e0b', cat: 'achievement' },
  tournament_round:    { badge: 'ТРН',  color: '#8b5cf6', cat: 'tournament' },
  tournament_champion: { badge: 'ЧЕМП', color: '#f59e0b', cat: 'tournament' },
};

const PAGE_SIZE = 20;

function rangeFrom(key: RangeKey): number | undefined {
  if (key === 'today') return new Date().setHours(0, 0, 0, 0);
  if (key === '7d') return Date.now() - 7 * 86400000;
  if (key === '30d') return Date.now() - 30 * 86400000;
  return undefined;
}

export function ChronicleScreen({ onBack, myUserId, onOpenPlayer }: {
  onBack: () => void;
  myUserId?: number | null;
  onOpenPlayer?: (userId: number) => void;
}) {
  const [range, setRange] = useState<RangeKey>('7d');
  const [game, setGame] = useState('all');
  const [cat, setCat] = useState<CatKey>('all');
  const [q, setQ] = useState('');
  const [qDebounced, setQDebounced] = useState('');
  const [onlyMine, setOnlyMine] = useState(false);
  const [raw, setRaw] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());

  // Поиск с задержкой, чтобы не дёргать сервер на каждый символ
  useEffect(() => {
    const t = setTimeout(() => setQDebounced(q.trim()), 350);
    return () => clearTimeout(t);
  }, [q]);

  const query = useMemo(() => {
    const p = new URLSearchParams();
    const from = rangeFrom(range);
    if (from) p.set('from', String(from));
    if (game !== 'all') p.set('game', game);
    if (qDebounced) p.set('q', qDebounced);
    if (onlyMine && myUserId != null) p.set('playerId', String(myUserId));
    p.set('limit', String(PAGE_SIZE));
    return p;
  }, [range, game, qDebounced, onlyMine, myUserId]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const p = new URLSearchParams(query);
    p.set('offset', '0');
    api(`/api/chronicle?${p.toString()}`)
      .then((d: any) => {
        if (cancelled) return;
        setRaw(d.events || []);
        setTotal(d.total || 0);
      })
      .catch(() => {})
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [query]);

  async function loadMore() {
    if (raw.length >= total) return;
    const p = new URLSearchParams(query);
    p.set('offset', String(raw.length));
    try {
      const d = await api(`/api/chronicle?${p.toString()}`);
      setRaw(prev => [...prev, ...(d.events || [])]);
      setTotal(d.total || 0);
    } catch {}
  }

  // Категория фильтруется на клиенте: сервер принимает только один точный type
  const events = useMemo(() => {
    if (cat === 'all') return raw;
    return raw.filter(e => EVENT_META[e.type]?.cat === cat);
  }, [raw, cat]);

  function toggle(id: number) {
    setExpanded(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  return (
    <div style={{ padding: 16, minHeight: '100vh' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
        <h1 style={{ fontSize: 22, margin: 0 }}>Хроника аула</h1>
        <button onClick={onBack} style={backBtnCss}>← Назад</button>
      </div>

      {/* Фильтры */}
      <div className="lg" style={{ ...cardCss, display: 'flex', flexDirection: 'column', gap: 10, padding: 14, marginBottom: 14 }}>
        <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 2 }}>
          {RANGES.map(r => (
            <Chip key={r.key} active={range === r.key} onClick={() => setRange(r.key)}>{r.label}</Chip>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 2 }}>
          {GAMES.map(g => (
            <Chip key={g.key} active={game === g.key} onClick={() => setGame(g.key)}>{g.label}</Chip>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 2 }}>
          {CATS.map(c => (
            <Chip key={c.key} active={cat === c.key} onClick={() => setCat(c.key)}>{c.label}</Chip>
          ))}
          <Chip active={onlyMine} onClick={() => setOnlyMine(!onlyMine)}
            style={onlyMine ? undefined : { border: '1px solid rgba(74,222,128,0.55)', color: '#4ade80' }}>
            Только мои
          </Chip>
        </div>
        <input
          value={q}
          onChange={e => setQ(e.target.value)}
          placeholder="Поиск по событиям…"
          style={searchCss}
        />
      </div>

      <div style={{ fontSize: 11, opacity: 0.55, marginBottom: 8 }}>
        Событий: {total}{cat !== 'all' && raw.length < total ? ' (показаны совпадения по категории)' : ''}
      </div>

      {loading && <div style={{ opacity: 0.6, fontSize: 13 }}>Загрузка…</div>}
      {!loading && events.length === 0 && (
        <div className="lg" style={{ ...cardCss, textAlign: 'center', opacity: 0.7, fontSize: 13 }}>
          Событий нет — попробуй изменить фильтры
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {events.map(e => (
          <FeedItem key={e.id} e={e} open={expanded.has(e.id)} onToggle={() => toggle(e.id)} onOpenPlayer={onOpenPlayer} />
        ))}
      </div>

      {raw.length < total && !loading && (
        <button onClick={loadMore} style={{
          ...loadMoreCss, opacity: loading ? 0.5 : 1,
        }}>Показать ещё</button>
      )}
    </div>
  );
}

// ─── Элемент ленты ───────────────────────────────────────────────────────────

function FeedItem({ e, open, onToggle, onOpenPlayer }: {
  e: any; open: boolean; onToggle: () => void; onOpenPlayer?: (userId: number) => void;
}) {
  const meta = EVENT_META[e.type] || { badge: '?', color: '#94a3b8', cat: 'all' as CatKey };
  const hasDetails = e.type === 'match_finished' || e.type === 'match_started'
    || e.type === 'tournament_champion' || e.type === 'tournament_round'
    || e.actorUserId != null || e.targetUserId != null;

  return (
    <div style={{
      ...cardCss, padding: 0, overflow: 'hidden',
      borderLeft: `3px solid ${meta.color}`,
    }}>
      <button
        onClick={() => { if (hasDetails) onToggle(); }}
        style={{
          display: 'block', width: '100%', textAlign: 'left',
          padding: '12px 12px 12px 12px', background: 'transparent', border: 'none',
          color: 'var(--text, #e8ecf5)', cursor: hasDetails ? 'pointer' : 'default',
        }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
          <span style={{
            flexShrink: 0, width: 40, height: 26, borderRadius: 8,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: 10, fontWeight: 900, letterSpacing: 0.5,
            background: `${meta.color}1f`, border: `1px solid ${meta.color}66`, color: meta.color,
          }}>{meta.badge}</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 13.5, fontWeight: 700, lineHeight: 1.35 }}>{e.title}</div>
            <div style={{ fontSize: 11, opacity: 0.55, marginTop: 3 }}>
              {relativeTime(e.ts)}
              {e.gameModuleId ? ` · ${gameLabel(e.gameModuleId)}` : ''}
              {(e.type === 'match_started' || e.type === 'match_finished') && e.roomId ? ` · комната ${e.roomId}` : ''}
            </div>
            {(e.actorUserId != null || e.targetUserId != null) && (
              <div style={{ fontSize: 11, opacity: 0.7, marginTop: 3 }}>
                {e.actorUserId != null && e.actorNick && (
                  <span>Инициатор: <PlayerLink userId={e.actorUserId} nickname={e.actorNick} onOpen={onOpenPlayer} style={{ color: meta.color }} /></span>
                )}
                {e.targetUserId != null && e.targetNick && (
                  <span style={{ marginLeft: e.actorUserId != null ? 10 : 0 }}>
                    Участник: <PlayerLink userId={e.targetUserId} nickname={e.targetNick} onOpen={onOpenPlayer} style={{ color: meta.color }} />
                  </span>
                )}
              </div>
            )}
          </div>
          {hasDetails && (
            <span style={{ flexShrink: 0, fontSize: 11, opacity: 0.5, marginTop: 2 }}>{open ? '▲' : '▼'}</span>
          )}
        </div>
        {open && <EventDetails e={e} onOpenPlayer={onOpenPlayer} />}
      </button>
    </div>
  );
}

function EventDetails({ e, onOpenPlayer }: { e: any; onOpenPlayer?: (userId: number) => void }) {
  const p = e.payload || {};
  const blockTitle: CSSProperties = { fontSize: 10, fontWeight: 800, letterSpacing: 1, opacity: 0.55, margin: '10px 0 5px' };

  return (
    <div style={{ marginTop: 4, paddingTop: 8, borderTop: '1px dashed var(--card-border)', fontSize: 12.5 }}>
      {e.type === 'match_finished' && (
        <>
          <div style={{ fontSize: 11, opacity: 0.65 }}>
            Длительность: {p.durationMin != null ? `${p.durationMin} мин` : '—'}
            {p.playerCount != null ? ` · ${p.playerCount} игроков` : ''}
          </div>
          {(p.winners || []).length > 0 && (
            <>
              <div style={blockTitle}>ПОБЕДИТЕЛИ</div>
              {p.winners.map((w: any) => (
                <div key={w.userId} style={{ display: 'flex', justifyContent: 'space-between', color: '#f59e0b', fontWeight: 700 }}>
                  <PlayerLink userId={w.userId} nickname={w.nickname} onOpen={onOpenPlayer} />
                  <span>{fmtPoints(w.score)} очк.</span>
                </div>
              ))}
            </>
          )}
          {(p.topScores || []).length > 0 && (
            <>
              <div style={blockTitle}>ЛУЧШИЕ ОЧКИ</div>
              {p.topScores.map((t: any) => (
                <div key={t.userId} style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <PlayerLink userId={t.userId} nickname={t.nickname} onOpen={onOpenPlayer} />
                  <span style={{ opacity: 0.75 }}>{fmtPoints(t.score)} очк.</span>
                </div>
              ))}
            </>
          )}
          {(p.eliminations || []).length > 0 && (
            <>
              <div style={blockTitle}>ВЫБЫВШИЕ</div>
              {p.eliminations.map((el: any, i: number) => (
                <div key={`${el.userId}-${i}`} style={{ display: 'flex', justifyContent: 'space-between', color: '#f87171' }}>
                  <PlayerLink userId={el.userId} nickname={el.nickname} onOpen={onOpenPlayer} />
                  <span style={{ opacity: 0.75 }}>
                    {el.day != null ? `день ${el.day}` : ''}{el.cause ? ` · ${el.cause}` : ''}
                  </span>
                </div>
              ))}
            </>
          )}
        </>
      )}

      {e.type === 'match_started' && p.playerCount != null && (
        <div style={{ opacity: 0.75 }}>Игроков за столом: {p.playerCount}</div>
      )}

      {e.type === 'tournament_champion' && (p.champions || []).length > 0 && (
        <>
          <div style={blockTitle}>ЧЕМПИОН(Ы)</div>
          {p.champions.map((c: any) => (
            <div key={c.userId} style={{ color: '#f59e0b', fontWeight: 800 }}>
              <PlayerLink userId={c.userId} nickname={c.nickname} onOpen={onOpenPlayer} />
            </div>
          ))}
        </>
      )}

      {e.type === 'tournament_round' && p.roundNumber != null && (
        <div style={{ opacity: 0.75 }}>Раунд №{p.roundNumber}</div>
      )}

      <div style={{ fontSize: 10.5, opacity: 0.45, marginTop: 10 }}>Дата: {fmtDate(e.ts)}</div>
    </div>
  );
}

const searchCss: CSSProperties = {
  width: '100%', padding: '11px 14px', fontSize: 14,
  background: 'rgba(0,0,0,0.28)', color: 'var(--text, #e8ecf5)',
  border: '1px solid var(--card-border)', borderRadius: 12, outline: 'none',
};

const loadMoreCss: CSSProperties = {
  display: 'block', width: '100%', marginTop: 14, padding: '13px 0',
  fontSize: 14, fontWeight: 700, cursor: 'pointer',
  background: 'transparent', color: 'var(--accent, #22d3ee)',
  border: '1px solid rgba(34,211,238,0.5)', borderRadius: 12,
};
