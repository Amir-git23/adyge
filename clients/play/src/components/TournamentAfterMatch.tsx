import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { api, WS_URL } from '../api';
import { cardCss, fmtPoints } from '../screens/ui';

const PLACE_ACCENT: Record<number, string> = { 1: '#f59e0b', 2: '#c0c8d8', 3: '#cd7f32' };

/**
 * Панель «Турнир после матча»: показывается на экране итогов партии.
 * Если игрок участвует в активном турнире — видит:
 *  - своё место в общей таблице и очки;
 *  - результаты последнего тура (сетку: столы и места);
 *  - свой следующий матч с кодом стола.
 * Обновляется вживую через tournament:update и опросом.
 */
export function TournamentAfterMatch({ myUserId }: { myUserId?: number | null }) {
  const [tour, setTour] = useState<any>(null);
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let alive = true;
    let socket: any = null;

    async function load() {
      if (myUserId == null) { setTour(null); return; }
      try {
        const d = await api('/api/tournaments');
        const actives = (d.tournaments || []).filter((t: any) => t.status === 'active');
        let found: any = null;
        for (const t of actives) {
          try {
            const det = await api(`/api/tournaments/${t.id}`);
            const me = (det.tournament?.participants || []).find((p: any) => p.userId === myUserId);
            if (me) { found = { ...det.tournament, me }; break; }
          } catch {}
        }
        if (alive) setTour(found);
      } catch {
        if (alive) setTour(null);
      }
    }

    load();
    const poll = setInterval(load, 6000);
    socket = io(WS_URL, { withCredentials: true, transports: ['websocket', 'polling'] });
    socket.on('tournament:update', () => { setTimeout(load, 600); });

    return () => {
      alive = false;
      clearInterval(poll);
      try { socket?.disconnect(); } catch {}
    };
  }, [myUserId]);

  if (!tour) return null;

  const sorted = [...(tour.participants || [])].sort((a: any, b: any) =>
    (b.points || 0) - (a.points || 0) || (b.wins || 0) - (a.wins || 0) || (b.totalScore || 0) - (a.totalScore || 0));
  const myRank = sorted.findIndex((p: any) => p.userId === myUserId) + 1;
  const lastFinishedRound = [...(tour.rounds || [])].filter((r: any) => r.status === 'finished').slice(-1)[0];
  const shownRounds = expanded
    ? (tour.rounds || []).filter((r: any) => r.status !== 'pending')
    : (lastFinishedRound ? [lastFinishedRound] : []);

  async function copyCode(code: string) {
    try {
      await navigator.clipboard.writeText(String(code));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {}
  }

  return (
    <div style={{
      borderRadius: 16, padding: 2,
      background: 'linear-gradient(120deg, #f59e0b, #ef4444)',
      boxShadow: '0 8px 26px rgba(245,158,11,0.25)',
    }}>
      <div className="lg" style={{ background: 'var(--card-bg)', borderRadius: 14, padding: 14 }}>
        {/* Шапка: турнир + моё место */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <div style={{ fontSize: 12, fontWeight: 900, letterSpacing: 1, color: '#f59e0b' }}>
            ТУРНИР · {String(tour.name).toUpperCase()}
          </div>
          <span style={{
            fontSize: 10, fontWeight: 800, padding: '3px 10px', borderRadius: 999, flexShrink: 0,
            background: 'rgba(245,158,11,0.14)', border: '1px solid rgba(245,158,11,0.5)', color: '#f59e0b',
          }}>Раунд {tour.currentRound}/{tour.roundsPlanned}</span>
        </div>

        <div style={{ display: 'flex', gap: 10, marginTop: 10, flexWrap: 'wrap' }}>
          <Stat label="Место" value={myRank > 0 ? `#${myRank}` : '—'} accent="#f59e0b" />
          <Stat label="Очки" value={fmtPoints(tour.me?.points ?? 0)} accent="#22d3ee" />
          <Stat label="Победы" value={String(tour.me?.wins ?? 0)} accent="#4ade80" />
          {tour.me?.eliminated
            ? <Stat label="Статус" value="выбыл" accent="#f87171" />
            : <Stat label="Статус" value="в игре" accent="#4ade80" />}
        </div>

        {/* Мой следующий матч */}
        {tour.myMatch && !tour.me?.eliminated && (
          <div style={{ marginTop: 12, padding: 12, borderRadius: 12, background: 'rgba(34,211,238,0.08)', border: '1px solid rgba(34,211,238,0.4)' }}>
            <div style={{ fontSize: 11, fontWeight: 800, color: '#22d3ee', letterSpacing: 1, marginBottom: 6 }}>
              СЛЕДУЮЩИЙ МАТЧ · РАУНД {tour.myMatch.roundNumber} · СТОЛ {tour.myMatch.tableNumber}
            </div>
            {tour.myMatch.joinCode ? (
              <button onClick={() => copyCode(tour.myMatch.joinCode)} style={{
                width: '100%', padding: '10px 12px', borderRadius: 10,
                background: 'rgba(0,0,0,0.35)', border: '1px dashed rgba(34,211,238,0.6)',
                color: '#fff', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center',
              }}>
                <span style={{ fontSize: 22, fontWeight: 900, letterSpacing: 5, color: '#22d3ee' }}>
                  {tour.myMatch.joinCode}
                </span>
                <span style={{ fontSize: 11, opacity: 0.75 }}>{copied ? 'Скопировано' : 'Нажми — скопировать'}</span>
              </button>
            ) : (
              <div style={{ fontSize: 12, opacity: 0.7 }}>
                Стол ещё не собран — код появится, когда тур начнётся.
              </div>
            )}
          </div>
        )}

        {/* Сетка последнего тура */}
        {shownRounds.length > 0 && (
          <div style={{ marginTop: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <div style={{ fontSize: 11, fontWeight: 800, color: '#f59e0b', letterSpacing: 1 }}>
                СЕТКА {expanded ? '(все туры)' : '(последний тур)'}
              </div>
              <button onClick={() => setExpanded(!expanded)} style={{
                fontSize: 11, fontWeight: 700, background: 'transparent',
                color: '#f59e0b', border: 'none', cursor: 'pointer',
              }}>{expanded ? 'свернуть' : 'показать все'}</button>
            </div>
            {shownRounds.map((r: any, ri: number) => (
              <div key={ri} style={{ marginBottom: 8 }}>
                <div style={{ fontSize: 11, opacity: 0.6, marginBottom: 4 }}>
                  Тур {r.roundNumber} · {r.status === 'playing' ? 'идёт' : 'завершён'}
                </div>
                {(r.tables || []).map((tb: any) => (
                  <div key={tb.id} className="lg" style={{
                    ...cardCss, padding: '8px 10px', marginBottom: 4,
                    opacity: tb.status === 'finished' ? 1 : 0.8,
                  }}>
                    <div style={{ fontSize: 10, opacity: 0.55, marginBottom: 4 }}>
                      Стол {tb.tableNumber} {tb.status === 'playing' ? '· идёт сейчас' : '· итоги'}
                    </div>
                    {[...(tb.players || [])].sort((a: any, b: any) =>
                      (a.place ?? 99) - (b.place ?? 99)).map((p: any) => {
                      const accent = PLACE_ACCENT[p.place];
                      return (
                        <div key={p.userId} style={{
                          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                          fontSize: 12, padding: '2px 0',
                          fontWeight: p.userId === myUserId ? 900 : 500,
                          color: p.userId === myUserId ? '#22d3ee' : 'inherit',
                        }}>
                          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span style={{ width: 16, color: accent || 'inherit', fontWeight: 800 }}>
                              {p.draw ? '½' : p.place != null ? `${p.place}` : '·'}
                            </span>
                            {p.nickname}
                          </span>
                          {p.points != null && <span style={{ opacity: 0.8 }}>{fmtPoints(p.points)} очк.</span>}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value, accent }: { label: string; value: string; accent: string }) {
  return (
    <div style={{
      flex: 1, minWidth: 70, padding: '8px 10px', borderRadius: 10,
      background: 'rgba(0,0,0,0.3)', border: `1px solid ${accent}44`, textAlign: 'center',
    }}>
      <div style={{ fontSize: 9, opacity: 0.6, letterSpacing: 1, fontWeight: 800 }}>{label.toUpperCase()}</div>
      <div style={{ fontSize: 17, fontWeight: 900, color: accent, marginTop: 2 }}>{value}</div>
    </div>
  );
}
