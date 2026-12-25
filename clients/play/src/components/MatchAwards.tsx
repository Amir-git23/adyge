import { Icon } from '../icons';

interface AutoAward {
  type: string; title: string; userId: number; nickname: string;
  description: string; prize: number;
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
 * Модалка «Награды партии»: авторасчёт номинаций + итог MVP.
 * MVP больше НЕ выбирается голосованием — его считает алгоритм на сервере
 * сразу после матча (событие match:mvp-result).
 */
export function MatchAwardsModal({
  awards, mvpResult, myUserId, onClose, rewardsBreakdown,
}: {
  awards: AutoAward[];
  mvpResult: any;
  myUserId: number;
  onClose: () => void;
  rewardsBreakdown?: Array<{ userId: number; nickname: string; items: Array<{ label: string; amount: number }>; total: number }>;
}) {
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
        }}>
          <div style={{ display: 'flex', justifyContent: 'center' }}><Icon name="medal" size={64} color="#4ade80" /></div>
          <div style={{ fontSize: 12, letterSpacing: 4, color: '#4ade80', marginTop: 10, fontWeight: 800 }}>MVP ПАРТИИ</div>
          {mvp ? (
            <>
              <div style={{ fontSize: 32, fontWeight: 900, margin: '8px 0' }}>{mvp.nickname}</div>
              {mvp.rating !== null && mvp.rating !== undefined && (
                <div style={{ fontSize: 14, opacity: 0.8 }}>
                  Рейтинг алгоритма: <b style={{ color: '#facc15' }}>{mvp.rating}</b>
                </div>
              )}
              {mvp.topFactors?.length > 0 && (
                <div style={{ fontSize: 12, opacity: 0.7, marginTop: 6, lineHeight: 1.5 }}>
                  {mvp.topFactors.join(' · ')}
                </div>
              )}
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
              {mvpResult.message || 'MVP не присуждён'}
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

  if (!awards.length && !(rewardsBreakdown && rewardsBreakdown.length)) return null;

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
      }}>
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

        <button onClick={onClose} style={{
          marginTop: 16, width: '100%', padding: 12, fontSize: 14, fontWeight: 700,
          background: 'transparent', color: 'var(--text, #e8ecf5)',
          border: '1px solid var(--card-border, #242b52)', borderRadius: 12, cursor: 'pointer',
        }}>Свернуть</button>
      </div>
    </div>
  );
}
