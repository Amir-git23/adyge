import { useEffect, useState } from 'react';
import { Icon } from '../icons';

interface AutoAward {
  type: string; title: string; userId: number; nickname: string;
  description: string; prize: number;
}
interface MvpView {
  endsAt: number;
  candidates: Array<{ userId: number; nickname: string; rating?: number | null }>;
  counts: Record<number, number>;
  votedCount: number; totalVoters: number;
}

const AWARD_META: Record<string, { icon: string; color: string }> = {
  best_detective: { icon: 'eagle', color: '#60a5fa' },
  best_liar: { icon: 'dagger', color: '#ef4444' },
  most_suspicious: { icon: 'scales', color: '#facc15' },
  best_mafia: { icon: 'dagger', color: '#f87171' },
  best_town: { icon: 'mountain', color: '#4ade80' },
  mvp: { icon: 'medal', color: '#4ade80' },
};

/**
 * Модалка «Награды партии»: авторасчёт номинаций + голосование за MVP
 * + полная разбивка заработка (за что именно выданы жьгъэ).
 */
export function MatchAwardsModal({
  awards, mvpVoting, mvpResult, myUserId, onVote, onClose, rewardsBreakdown,
}: {
  awards: AutoAward[];
  mvpVoting: MvpView | null;
  mvpResult: any;
  myUserId: number;
  onVote: (targetUserId: number) => void;
  onClose: () => void;
  rewardsBreakdown?: Array<{ userId: number; nickname: string; items: Array<{ label: string; amount: number }>; total: number }>;
}) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);

  const secLeft = mvpVoting ? Math.max(0, Math.ceil((mvpVoting.endsAt - now) / 1000)) : 0;

  // MVP-результат — финальный экран
  if (mvpResult) {
    const mvp = mvpResult.mvp;
    return (
      <div style={{
        position: 'fixed', inset: 0, zIndex: 12000,
        background: 'rgba(3,5,12,0.82)', backdropFilter: 'blur(4px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20,
      }}>
        <div style={{
          width: '100%', maxWidth: 400, borderRadius: 20, padding: 24, textAlign: 'center',
          background: 'linear-gradient(150deg, #14532d, #0f0a1f)',
          border: '2px solid #4ade80', boxShadow: '0 0 60px rgba(74,222,128,0.35)',
          animation: 'ma-pop 0.45s cubic-bezier(0.2, 1.4, 0.4, 1) both',
        }}>
          <style>{`@keyframes ma-pop { from { transform: scale(0.7); opacity: 0; } to { transform: scale(1); opacity: 1; } }`}</style>
          <div style={{ display: 'flex', justifyContent: 'center' }}><Icon name="medal" size={64} color="#4ade80" /></div>
          <div style={{ fontSize: 12, letterSpacing: 4, color: '#4ade80', marginTop: 10, fontWeight: 800 }}>MVP ПАРТИИ</div>
          {mvp ? (
            <>
              <div style={{ fontSize: 32, fontWeight: 900, margin: '8px 0' }}>{mvp.nickname}</div>
              <div style={{ fontSize: 14, opacity: 0.8 }}>{mvp.votes} голосов горцев</div>
              {mvp.prize > 0 && (
                <div style={{
                  marginTop: 12, display: 'inline-block', padding: '8px 18px', borderRadius: 12,
                  background: 'rgba(34,211,238,0.14)', border: '1px solid rgba(34,211,238,0.5)',
                  color: '#22d3ee', fontSize: 18, fontWeight: 900,
                }}>+{mvp.prize} жьгъе</div>
              )}
            </>
          ) : (
            <div style={{ fontSize: 16, opacity: 0.85, marginTop: 10 }}>
              {mvpResult.message || 'Голосов нет — MVP не присуждён'}
            </div>
          )}
          <button onClick={onClose} style={{
            marginTop: 18, width: '100%', padding: 14, fontSize: 15, fontWeight: 800,
            background: 'linear-gradient(90deg,#4ade80,#16a34a)', color: '#052e16',
            border: 'none', borderRadius: 12, cursor: 'pointer',
          }}>Отлично</button>
        </div>
      </div>
    );
  }

  if (!awards.length && !mvpVoting && !(rewardsBreakdown && rewardsBreakdown.length)) return null;

  const iAmVoter = mvpVoting?.candidates?.some(c => c.userId === myUserId) ?? false;
  const myRow = (rewardsBreakdown || []).find(r => r.userId === myUserId);

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 12000,
      background: 'rgba(3,5,12,0.8)', backdropFilter: 'blur(4px)',
      display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
    }}>
      <div style={{
        width: '100%', maxWidth: 460, borderRadius: '20px 20px 0 0', padding: '20px 18px 28px',
        background: 'var(--card-bg, #12172e)', border: '1px solid var(--card-border, #242b52)', borderBottom: 'none',
        maxHeight: '82vh', overflowY: 'auto',
        animation: 'ma-rise 0.4s cubic-bezier(0.2, 1.2, 0.4, 1) both',
      }}>
        <style>{`@keyframes ma-rise { from { transform: translateY(60px); opacity: 0; } to { transform: none; opacity: 1; } }`}</style>

        {awards.length > 0 && (
          <>
            <div style={{ fontSize: 18, fontWeight: 900, color: '#facc15', textAlign: 'center', letterSpacing: 1, marginBottom: 14 }}>
              Награды партии
            </div>
            {awards.map((a, i) => {
              const meta = AWARD_META[a.type] || { icon: 'medal', color: '#4ade80' };
              const mine = a.userId === myUserId;
              return (
                <div key={a.type + i} style={{
                  display: 'flex', alignItems: 'center', gap: 12, padding: 12, marginBottom: 8,
                  borderRadius: 14, background: mine ? `${meta.color}1c` : 'rgba(255,255,255,0.04)',
                  border: `1px solid ${meta.color}55`,
                  animation: `ma-rise 0.4s ease-out ${(i + 1) * 0.12}s both`,
                }}>
                  <Icon name={meta.icon as any} size={30} color={meta.color} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 11, fontWeight: 800, color: meta.color, letterSpacing: 1 }}>{a.title.toUpperCase()}</div>
                    <div style={{ fontSize: 16, fontWeight: 800 }}>{a.nickname}{mine && ' — это ты!'}</div>
                    <div style={{ fontSize: 11, opacity: 0.65 }}>{a.description}</div>
                  </div>
                  {a.prize > 0 && (
                    <div style={{ padding: '5px 10px', borderRadius: 9, background: 'rgba(34,211,238,0.12)', border: '1px solid rgba(34,211,238,0.4)', color: '#22d3ee', fontSize: 13, fontWeight: 800 }}>+{a.prize}</div>
                  )}
                </div>
              );
            })}
          </>
        )}

        {myRow && myRow.items?.length > 0 && (
          <div style={{ marginTop: awards.length ? 16 : 0, padding: 14, borderRadius: 14, background: 'rgba(34,211,238,0.06)', border: '1px solid rgba(34,211,238,0.4)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 8 }}>
              <div style={{ fontSize: 13, fontWeight: 900, color: '#22d3ee', letterSpacing: 1 }}>МОЙ ЗАРАБОТОК ЗА ПАРТИЮ</div>
              <div style={{ fontSize: 18, fontWeight: 900, color: myRow.total >= 0 ? '#4ade80' : '#f87171' }}>
                {myRow.total >= 0 ? '+' : ''}{myRow.total} жьгъэ
              </div>
            </div>
            {myRow.items.map((it, i) => (
              <div key={i} style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0', fontSize: 13 }}>
                <span style={{ opacity: 0.75 }}>{it.label}</span>
                <b style={{ color: it.amount >= 0 ? '#4ade80' : '#f87171' }}>{it.amount >= 0 ? '+' : ''}{it.amount}</b>
              </div>
            ))}
          </div>
        )}

        {mvpVoting && (
          <div style={{ marginTop: awards.length ? 16 : 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <div style={{ fontSize: 15, fontWeight: 900, color: '#4ade80' }}>Кто MVP?</div>
              <div style={{
                padding: '4px 12px', borderRadius: 9, background: 'rgba(0,0,0,0.4)',
                border: '1px solid #4ade8055', color: '#4ade80', fontWeight: 900, fontSize: 14,
                fontVariantNumeric: 'tabular-nums',
              }}>{Math.floor(secLeft / 60)}:{String(secLeft % 60).padStart(2, '0')}</div>
            </div>
            {iAmVoter ? (
              <>
                <div style={{ fontSize: 11, opacity: 0.6, marginBottom: 8 }}>
                  Голосуй за лучшего игрока матча. За себя нельзя.
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  {mvpVoting.candidates.map(c => {
                    const cnt = mvpVoting.counts?.[c.userId] || 0;
                    const self = c.userId === myUserId;
                    return (
                      <button key={c.userId} disabled={self} onClick={() => onVote(c.userId)} style={{
                        padding: '10px 12px', borderRadius: 11, textAlign: 'left',
                        background: cnt > 0 ? 'rgba(74,222,128,0.12)' : 'rgba(255,255,255,0.04)',
                        border: cnt > 0 ? '1px solid #4ade8066' : '1px solid var(--card-border, #242b52)',
                        color: self ? '#5b6478' : 'var(--text, #e8ecf5)',
                        fontSize: 13, fontWeight: 700, cursor: self ? 'not-allowed' : 'pointer',
                        display: 'flex', justifyContent: 'space-between', gap: 6,
                      }}>
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.nickname}</span>
                        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          {c.rating !== null && c.rating !== undefined && (
                            <span style={{
                              fontSize: 10, fontWeight: 800, padding: '2px 6px', borderRadius: 7,
                              background: 'rgba(250,204,21,0.12)', border: '1px solid #facc1544', color: '#facc15',
                            }} title="Рейтинг по алгоритму (вклад в игру)">{c.rating}</span>
                          )}
                          {cnt > 0 && <span style={{ color: '#4ade80' }}>{cnt}</span>}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <div style={{ fontSize: 11, opacity: 0.55, marginTop: 8 }}>
                  Проголосовали: {mvpVoting.votedCount} / {mvpVoting.totalVoters}
                </div>
              </>
            ) : (
              <div style={{ fontSize: 13, opacity: 0.7, textAlign: 'center', padding: 12 }}>
                Голосование идёт среди участников матча. Проголосовали: {mvpVoting.votedCount} / {mvpVoting.totalVoters}
              </div>
            )}
          </div>
        )}

        <button onClick={onClose} style={{
          marginTop: 16, width: '100%', padding: 12, fontSize: 14, fontWeight: 700,
          background: 'transparent', color: 'var(--text, #e8ecf5)',
          border: '1px solid var(--card-border, #242b52)', borderRadius: 12, cursor: 'pointer',
        }}>Свернуть</button>
      </div>
    </div>
  );
}
