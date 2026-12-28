import { useEffect, useState, type CSSProperties } from 'react';
import { io } from 'socket.io-client';
import { toast, confirmDialog } from '../components/Toast';
import { api, WS_URL } from '../api';
import { cardCss, backBtnCss, PlayerLink, fmtDate } from './ui';

const PLACE_ACCENT: Record<number, string> = { 1: '#f59e0b', 2: '#c0c8d8', 3: '#cd7f32' };

const STATUS_LABELS: Record<string, string> = {
  draft: 'Набор участников',
  active: 'Идёт',
  running: 'Идёт',
  finished: 'Завершён',
};

const ROUND_STATUS: Record<string, string> = {
  pending: 'ожидание',
  scheduled: 'ожидание',
  active: 'идёт',
  playing: 'идёт',
  in_progress: 'идёт',
  finished: 'завершён',
  done: 'завершён',
};

function roundStatusLabel(s?: string | null): string {
  return (s && ROUND_STATUS[s]) || s || '—';
}

export function TournamentScreen({ onBack, onOpenPlayer, myUserId }: {
  onBack: () => void;
  onOpenPlayer?: (userId: number) => void;
  myUserId?: number | null;
}) {
  const [list, setList] = useState<any[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [details, setDetails] = useState<any>(null);

  async function loadList() {
    try {
      const d = await api('/api/tournaments');
      setList(d.tournaments || []);
    } catch {}
  }
  useEffect(() => { loadList(); }, []);

  async function loadDetails(id: number) {
    try {
      const d = await api(`/api/tournaments/${id}`);
      setDetails(d.tournament);
    } catch {}
  }
  useEffect(() => {
    if (selected !== null) loadDetails(selected);
    const t = setInterval(() => { if (selected !== null) loadDetails(selected); }, 4000);
    return () => clearInterval(t);
  }, [selected]);

  // Живое обновление через сокет (не дожидаясь опроса раз в 4 с)
  useEffect(() => {
    if (selected === null) return;
    const s = io(WS_URL, { withCredentials: true, transports: ['websocket', 'polling'] });
    s.on('tournament:update', (payload: any) => {
      const t = payload?.tournament;
      if (t && t.id === selected) setDetails(t);
    });
    return () => { s.disconnect(); };
  }, [selected]);

  async function join(id: number) {
    try {
      await api(`/api/tournaments/${id}/join`, { method: 'POST' });
      await loadDetails(id);
      await loadList();
    } catch (e: any) { toast(e.message, 'error'); }
  }
  async function leave(id: number) {
    try {
      await api(`/api/tournaments/${id}/leave`, { method: 'POST' });
      await loadDetails(id);
      await loadList();
    } catch (e: any) { toast(e.message, 'error'); }
  }

  if (selected !== null && details) {
    const isBracket = details.format === 'single_elim' || details.format === 'double_elim';
    const joined = myUserId != null && (details.participants || []).some((p: any) => p.userId === myUserId);
    const statusLabel = STATUS_LABELS[details.status] || details.status;
    return (
      <div style={{ padding: 16 }}>
        <button onClick={() => { setSelected(null); setDetails(null); }} style={backBtnCss}>← Назад</button>

        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, marginTop: 12, flexWrap: 'wrap' }}>
          <h2 style={{ fontSize: 20, margin: 0, lineHeight: 1.25 }}>{details.name}</h2>
          {details.formatLabel && (
            <span style={{
              fontSize: 11, fontWeight: 800, padding: '3px 10px', borderRadius: 999,
              background: 'rgba(139,92,246,0.16)', border: '1px solid rgba(139,92,246,0.55)', color: '#c4b5fd',
              marginTop: 3, whiteSpace: 'nowrap',
            }}>{details.formatLabel}</span>
          )}
        </div>

        <div style={{ fontSize: 12, opacity: 0.65, marginTop: 6, marginBottom: 14, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <span>{details.gameName}</span>
          <span style={{ color: details.status === 'active' ? '#4ade80' : details.status === 'finished' ? '#94a3b8' : '#f59e0b', fontWeight: 700 }}>
            ● {statusLabel}
          </span>
          <span>Раунд {details.currentRound} из {details.roundsPlanned}</span>
          {details.lives != null && (
            <span style={{
              padding: '1px 8px', borderRadius: 999, fontSize: 11, fontWeight: 700,
              background: 'rgba(248,113,113,0.14)', border: '1px solid rgba(248,113,113,0.5)', color: '#f87171',
            }}>Жизни: {details.lives}</span>
          )}
        </div>

        {details.myMatch && (
          <MyMatchCard match={details.myMatch} tournament={details} onOpenPlayer={onOpenPlayer} />
        )}

        {details.status === 'draft' && (
          <button
            onClick={() => (joined ? leave(details.id) : join(details.id))}
            style={{
              ...btnCss, width: '100%', marginTop: 12,
              background: joined
                ? 'transparent'
                : 'linear-gradient(90deg,var(--accent),var(--gradient))',
              color: joined ? '#f87171' : '#fff',
              border: joined ? '1px solid rgba(248,113,113,0.55)' : 'none',
            }}>
            {joined ? 'Покинуть турнир' : 'Участвовать'}
          </button>
        )}

        <Standings participants={details.participants || []} onOpenPlayer={onOpenPlayer} />

        {isBracket ? (
          <BracketView rounds={details.rounds || []} onOpenPlayer={onOpenPlayer} />
        ) : (
          <RoundsList rounds={details.rounds || []} onOpenPlayer={onOpenPlayer} />
        )}

        <div style={{ fontSize: 11, opacity: 0.45, marginTop: 16 }}>
          Создан: {fmtDate(details.createdAt)}
        </div>
      </div>
    );
  }

  return (
    <div style={{ padding: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <h1 style={{ fontSize: 22, margin: 0 }}>Турниры</h1>
        <button onClick={onBack} style={backBtnCss}>← Назад</button>
      </div>
      {list.length === 0 && <div style={{ padding: 20, background: 'var(--card-bg)', borderRadius: 12, opacity: 0.7 }}>Турниров пока нет</div>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {list.map(t => (
          <button key={t.id} onClick={() => setSelected(t.id)} style={{
            padding: 14, background: 'var(--card-bg)',
            borderRadius: 'var(--radius)', border: '1px solid var(--card-border)',
            textAlign: 'left', color: 'var(--text)', cursor: 'pointer',
            display: 'flex', alignItems: 'center', gap: 12,
          }}>
            <div style={{
              width: 40, height: 40, borderRadius: 12, flexShrink: 0,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              background: 'rgba(245,158,11,0.14)', border: '1px solid rgba(245,158,11,0.45)',
              color: '#f59e0b', fontWeight: 900, fontSize: 18,
            }}>T</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: 14 }}>{t.name}</div>
              <div style={{ fontSize: 11, opacity: 0.65, marginTop: 3 }}>
                {t.status === 'active' ? `Раунд ${t.currentRound}/${t.roundsPlanned}` : STATUS_LABELS[t.status] || t.status}
                {' · '}{t.participantsCount} участн.
              </div>
            </div>
            {t.formatLabel && (
              <span style={{
                fontSize: 10, fontWeight: 800, padding: '2px 8px', borderRadius: 999, flexShrink: 0,
                background: 'rgba(139,92,246,0.16)', border: '1px solid rgba(139,92,246,0.5)', color: '#c4b5fd',
              }}>{t.formatLabel}</span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}

// ─── «Мой следующий матч» ────────────────────────────────────────────────────

function MyMatchCard({ match, tournament, onOpenPlayer }: {
  match: any; tournament: any; onOpenPlayer?: (userId: number) => void;
}) {
  const [copied, setCopied] = useState(false);
  const isLive = match.status
    ? ['active', 'playing', 'in_progress'].includes(String(match.status))
    : tournament.currentRound === match.roundNumber;

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(String(match.joinCode || ''));
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {}
  }

  return (
    <div style={{
      background: 'linear-gradient(120deg, var(--accent, #22d3ee), var(--gradient, #8b5cf6))',
      padding: 2, borderRadius: 16, marginTop: 4, marginBottom: 12,
      boxShadow: '0 8px 26px rgba(34,211,238,0.22)',
    }}>
      <div style={{ background: 'var(--card-bg)', borderRadius: 14, padding: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: 1.2, color: 'var(--accent, #22d3ee)' }}>
            {isLive ? 'МОЙ МАТЧ — ИДЁТ СЕЙЧАС' : 'МОЙ СЛЕДУЮЩИЙ МАТЧ'}
          </div>
          {isLive && (
            <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 800, color: '#4ade80' }}>
              <span style={{
                width: 8, height: 8, borderRadius: '50%', background: '#4ade80',
                boxShadow: '0 0 8px #4ade80', display: 'inline-block',
              }} />
              LIVE
            </span>
          )}
        </div>

        <div style={{ fontSize: 13, opacity: 0.8, marginTop: 6 }}>
          Раунд {match.roundNumber} · Стол {match.tableNumber}
        </div>

        {match.joinCode && (
          <button onClick={copyCode} style={{
            marginTop: 12, width: '100%', padding: '12px 14px',
            background: 'rgba(0,0,0,0.3)', border: '1px dashed rgba(34,211,238,0.6)', borderRadius: 12,
            color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          }}>
            <span>
              <span style={{ display: 'block', fontSize: 10, opacity: 0.6, textAlign: 'left', letterSpacing: 1 }}>
                КОД СТОЛА
              </span>
              <span style={{ fontSize: 30, fontWeight: 900, letterSpacing: 6, color: 'var(--accent, #22d3ee)', textShadow: '0 0 14px rgba(34,211,238,0.5)' }}>
                {match.joinCode}
              </span>
            </span>
            <span style={{ fontSize: 11, fontWeight: 700, opacity: 0.8 }}>
              {copied ? 'Скопировано' : 'Нажми, чтобы скопировать'}
            </span>
          </button>
        )}

        {(match.players || []).length > 0 && (
          <div style={{ marginTop: 12 }}>
            <div style={{ fontSize: 11, opacity: 0.6, marginBottom: 6 }}>За столом</div>
            {match.players.map((p: any) => (
              <div key={p.userId} style={{
                display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                padding: '5px 0', borderBottom: '1px solid var(--card-border)', fontSize: 13,
              }}>
                <PlayerLink userId={p.userId} nickname={p.nickname} onOpen={onOpenPlayer} />
                <span style={{ opacity: 0.7 }}>
                  {p.place != null ? `место ${p.place}` : ''}
                  {p.points != null && p.place != null ? ' · ' : ''}
                  {p.points != null ? `${p.points} очк.` : ''}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Таблица результатов ─────────────────────────────────────────────────────

function Standings({ participants, onOpenPlayer }: {
  participants: any[]; onOpenPlayer?: (userId: number) => void;
}) {
  const sorted = [...participants].sort((a, b) =>
    (b.points || 0) - (a.points || 0) ||
    (b.wins || 0) - (a.wins || 0) ||
    (b.totalScore || 0) - (a.totalScore || 0));

  return (
    <div style={{ marginTop: 16 }}>
      <h3 style={{ fontSize: 15, margin: '0 0 10px' }}>Таблица результатов</h3>
      <div style={cardCss}>
        <div style={{ display: 'flex', fontSize: 10, opacity: 0.55, fontWeight: 700, paddingBottom: 6, borderBottom: '1px solid var(--card-border)' }}>
          <span style={{ width: 30 }}>#</span>
          <span style={{ flex: 1 }}>Игрок</span>
          <span style={{ width: 44, textAlign: 'right' }}>Очки</span>
          <span style={{ width: 34, textAlign: 'right' }}>В</span>
          <span style={{ width: 34, textAlign: 'right' }}>П</span>
        </div>
        {sorted.map((p, i) => {
          const place = i + 1;
          const accent = PLACE_ACCENT[place];
          return (
            <div key={p.userId} style={{
              display: 'flex', alignItems: 'center', fontSize: 13,
              padding: '7px 0', borderBottom: '1px solid var(--card-border)',
              opacity: p.eliminated ? 0.5 : 1,
            }}>
              <span style={{ width: 30, fontWeight: 800, color: accent || 'inherit', display: 'flex', alignItems: 'center', gap: 3 }}>
                {p.rank != null ? p.rank : place}
                {accent && <span style={{ width: 5, height: 5, borderRadius: '50%', background: accent, display: 'inline-block' }} />}
              </span>
              <span style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <PlayerLink userId={p.userId} nickname={p.nickname} onOpen={onOpenPlayer} style={{ fontWeight: 600 }} />
                {p.eliminated && (
                  <span style={{
                    fontSize: 9.5, fontWeight: 800, padding: '1px 6px', borderRadius: 999,
                    background: 'rgba(248,113,113,0.14)', border: '1px solid rgba(248,113,113,0.45)', color: '#f87171',
                  }}>
                    выбыл{p.outPlace != null ? ` · место ${p.outPlace}` : ''}
                  </span>
                )}
              </span>
              <span style={{ width: 44, textAlign: 'right', color: 'var(--accent, #22d3ee)', fontWeight: 700 }}>{p.points ?? 0}</span>
              <span style={{ width: 34, textAlign: 'right', color: '#4ade80' }}>{p.wins ?? 0}</span>
              <span style={{ width: 34, textAlign: 'right', color: '#f87171' }}>{p.losses ?? 0}</span>
            </div>
          );
        })}
        {sorted.length === 0 && <div style={{ fontSize: 12, opacity: 0.6, paddingTop: 8 }}>Пока нет участников</div>}
      </div>
    </div>
  );
}

// ─── Сетка на вылет (горизонтальные колонны раундов) ─────────────────────────

function BracketView({ rounds, onOpenPlayer }: {
  rounds: any[]; onOpenPlayer?: (userId: number) => void;
}) {
  if (!rounds.length) return null;
  return (
    <div style={{ marginTop: 16 }}>
      <h3 style={{ fontSize: 15, margin: '0 0 10px' }}>Сетка</h3>
      <div style={{
        display: 'flex', gap: 12, overflowX: 'auto', paddingBottom: 8,
        WebkitOverflowScrolling: 'touch',
      }}>
        {rounds.map(r => (
          <div key={r.roundNumber} style={{ minWidth: 200, maxWidth: 240, flexShrink: 0 }}>
            <div style={{
              fontSize: 11, fontWeight: 800, marginBottom: 8,
              display: 'flex', justifyContent: 'space-between', alignItems: 'center',
              color: r.status === 'finished' ? '#94a3b8' : 'var(--accent, #22d3ee)',
            }}>
              <span>Раунд {r.roundNumber}</span>
              <span style={{ fontSize: 10, opacity: 0.7 }}>{roundStatusLabel(r.status)}</span>
            </div>
            {(r.tables || []).map((tb: any) => (
              <MatchCard key={tb.id} table={tb} onOpenPlayer={onOpenPlayer} />
            ))}
            {(!r.tables || r.tables.length === 0) && (
              <div style={{
                padding: 12, fontSize: 11, opacity: 0.5, textAlign: 'center',
                border: '1px dashed var(--card-border)', borderRadius: 12,
              }}>Столы не назначены</div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function MatchCard({ table, onOpenPlayer }: {
  table: any; onOpenPlayer?: (userId: number) => void;
}) {
  const players = [...(table.players || [])].sort((a: any, b: any) => (a.place ?? 99) - (b.place ?? 99));
  const finished = table.status === 'finished' || table.status === 'done';
  return (
    <div style={{
      padding: 10, borderRadius: 12, marginBottom: 8, fontSize: 12,
      background: finished ? 'rgba(0,0,0,0.25)' : 'var(--card-bg)',
      border: `1px solid ${finished ? 'var(--card-border)' : 'rgba(34,211,238,0.45)'}`,
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, opacity: 0.6, marginBottom: 5 }}>
        <span>Стол {table.tableNumber}</span>
        <span>{roundStatusLabel(table.status)}</span>
      </div>
      {players.map((p: any) => {
        const isWinner = p.place === 1;
        return (
          <div key={p.userId} style={{
            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
            padding: '3px 0',
            color: isWinner ? '#4ade80' : p.place != null ? 'inherit' : '#a9b2cc',
            fontWeight: isWinner ? 800 : 500,
          }}>
            <PlayerLink userId={p.userId} nickname={p.nickname} onOpen={onOpenPlayer} />
            <span style={{ fontSize: 11, opacity: 0.75 }}>
              {p.place != null ? `${p.place} место` : ''}
              {p.points != null ? ` · ${p.points} очк.` : ''}
            </span>
          </div>
        );
      })}
    </div>
  );
}

// ─── Список раундов/столов (rounds / swiss) ──────────────────────────────────

function RoundsList({ rounds, onOpenPlayer }: {
  rounds: any[]; onOpenPlayer?: (userId: number) => void;
}) {
  if (!rounds.length) return null;
  return (
    <div style={{ marginTop: 16 }}>
      <h3 style={{ fontSize: 15, margin: '0 0 10px' }}>Раунды</h3>
      {rounds.map((r: any) => (
        <div key={r.roundNumber} style={{ marginTop: 4, marginBottom: 14 }}>
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>
            Раунд {r.roundNumber}
            <span style={{
              marginLeft: 8, fontSize: 10.5, fontWeight: 700, padding: '2px 8px', borderRadius: 999,
              background: r.status === 'finished' ? 'rgba(148,163,184,0.14)' : 'rgba(74,222,128,0.14)',
              border: `1px solid ${r.status === 'finished' ? 'rgba(148,163,184,0.4)' : 'rgba(74,222,128,0.45)'}`,
              color: r.status === 'finished' ? '#94a3b8' : '#4ade80',
            }}>{roundStatusLabel(r.status)}</span>
          </div>
          {(r.tables || []).map((tb: any) => (
            <div key={tb.id} style={{
              padding: 10, background: 'var(--card-bg)', borderRadius: 12, marginBottom: 8,
              fontSize: 12.5, border: '1px solid var(--card-border)',
            }}>
              <div style={{ fontWeight: 700, marginBottom: 4, display: 'flex', justifyContent: 'space-between' }}>
                <span>Стол #{tb.tableNumber}</span>
                {tb.joinCode && <span style={{ opacity: 0.7, fontWeight: 600 }}>код {tb.joinCode}</span>}
              </div>
              {[...(tb.players || [])].sort((a: any, b: any) => (a.place ?? 99) - (b.place ?? 99)).map((p: any) => {
                const isWinner = p.place === 1;
                return (
                  <div key={p.userId} style={{
                    display: 'flex', justifyContent: 'space-between', padding: '3px 0',
                    color: isWinner ? '#4ade80' : undefined, fontWeight: isWinner ? 800 : 500,
                  }}>
                    <PlayerLink userId={p.userId} nickname={p.nickname} onOpen={onOpenPlayer} />
                    <span style={{ opacity: 0.7 }}>место: {p.place ?? '—'}{p.points != null ? ` · ${p.points} очк.` : ''}</span>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

const btnCss: CSSProperties = {
  padding: '13px 20px', fontSize: 14, fontWeight: 700,
  background: 'linear-gradient(90deg,#22d3ee,#8b5cf6)', color: '#fff',
  border: 'none', borderRadius: 12, cursor: 'pointer',
};
