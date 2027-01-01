import { Icon } from '../icons';

interface AutoAward {
  type: string; title: string; userId: number; nickname: string;
  description: string; prize: number;
}
/** MVP, вычисленный сервером по нескольким алгоритмам (без голосования) */
export interface MvpResult {
  userId: number;
  nickname: string;
  total: number;
  parts: Array<{ key: string; label: string; value: number }>;
  prize: number;
}

const AWARD_META: Record<string, { icon: string; color: string }> = {
  best_detective: { icon: 'eagle', color: '#60a5fa' },
  best_liar: { icon: 'dagger', color: '#ef4444' },
  most_suspicious: { icon: 'scales', color: '#facc15' },
  best_mafia: { icon: 'dagger', color: '#f87171' },
  best_town: { icon: 'mountain', color: '#4ade80' },
  mvp: { icon: 'medal', color: '#4ade80' },
  // «Танки»: награды по показателям боя
  tanks_sniper: { icon: 'saber', color: '#22d3ee' },
  tanks_sapper: { icon: 'flame', color: '#fb923c' },
  tanks_ricochet: { icon: 'moon', color: '#a5f3fc' },
  tanks_fortress: { icon: 'mountain', color: '#a78bfa' },
  tanks_capturer: { icon: 'crown', color: '#facc15' },
};

/**
 * Модалка «Награды партии»: авторасчёт номинаций + MVP по алгоритмам
 * + полная разбивка заработка (за что именно выданы жьгъэ).
 */
export function MatchAwardsModal({
  awards, mvp, myUserId, onClose, rewardsBreakdown,
}: {
  awards: AutoAward[];
  mvp: MvpResult | null;
  myUserId: number;
  onClose: () => void;
  rewardsBreakdown?: Array<{ userId: number; nickname: string; items: Array<{ label: string; amount: number }>; total: number }>;
}) {
  if (!awards.length && !mvp && !(rewardsBreakdown && rewardsBreakdown.length)) return null;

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

        {mvp && (
          <div style={{
            padding: 14, borderRadius: 16, marginBottom: awards.length ? 16 : 0,
            background: 'linear-gradient(150deg, rgba(20,83,45,0.55), rgba(15,10,31,0.7))',
            border: '2px solid #4ade80', boxShadow: '0 0 30px rgba(74,222,128,0.25)',
            animation: 'ma-rise 0.5s ease-out both',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <Icon name="medal" size={40} color="#4ade80" />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 11, fontWeight: 800, color: '#4ade80', letterSpacing: 2 }}>MVP ПАРТИИ · ПО АЛГОРИТМАМ</div>
                <div style={{ fontSize: 24, fontWeight: 900 }}>{mvp.nickname}{mvp.userId === myUserId && ' — это ты!'}</div>
                <div style={{ fontSize: 12, opacity: 0.7 }}>{mvp.total} баллов от сервера</div>
              </div>
              {mvp.prize > 0 && (
                <div style={{
                  padding: '6px 12px', borderRadius: 10,
                  background: 'rgba(34,211,238,0.14)', border: '1px solid rgba(34,211,238,0.5)',
                  color: '#22d3ee', fontSize: 15, fontWeight: 900,
                }}>+{mvp.prize}</div>
              )}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
              {mvp.parts.filter(p => p.value !== 0).map(p => (
                <span key={p.key} style={{
                  padding: '4px 9px', borderRadius: 8, fontSize: 11, fontWeight: 700,
                  background: p.value > 0 ? 'rgba(74,222,128,0.1)' : 'rgba(248,113,113,0.1)', border: `1px solid ${p.value > 0 ? 'rgba(74,222,128,0.3)' : 'rgba(248,113,113,0.35)'}`,
                }}>{p.label} <b style={{ color: p.value > 0 ? '#4ade80' : '#f87171' }}>{p.value > 0 ? '+' : '−'}{Math.abs(p.value)}</b></span>
              ))}
            </div>
            <div style={{ fontSize: 10, opacity: 0.5, marginTop: 8 }}>
              MVP вычислен сервером по нескольким независимым алгоритмам — без голосования: результативность, эффективность и вклад в итог.
            </div>
          </div>
        )}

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
          <div style={{ marginTop: (awards.length || mvp) ? 16 : 0, padding: 14, borderRadius: 14, background: 'rgba(34,211,238,0.06)', border: '1px solid rgba(34,211,238,0.4)' }}>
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

        <button onClick={onClose} style={{
          marginTop: 16, width: '100%', padding: 12, fontSize: 14, fontWeight: 700,
          background: 'transparent', color: 'var(--text, #e8ecf5)',
          border: '1px solid var(--card-border, #242b52)', borderRadius: 12, cursor: 'pointer',
        }}>Свернуть</button>
      </div>
    </div>
  );
}
