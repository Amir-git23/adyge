import { useEffect, useState } from 'react';
import { Confetti, Rays } from './CaseRevealModal';
import { ItemPreview } from './ItemPreview';

/**
 * Торжественная модалка открытия КОЛЛЕКТИВНОГО кейса.
 * Прилетает по событию collective-case:opened: приз + победители.
 * Сама закрывается через 12 секунд или по клику.
 */
export function CollectiveCeremonyModal({ data, onClose }: { data: any; onClose: () => void }) {
  const [show, setShow] = useState(true);
  const prize = data?.result?.prize;
  const winners: Array<any> = data?.result?.winners || [];
  const rc: string = prize?.rarityColor || '#ec4899';

  useEffect(() => {
    const t = setTimeout(() => setShow(false), 12000);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => { if (!show) onClose(); }, [show]);

  if (!prize) return null;

  return (
    <div
      onClick={() => setShow(false)}
      style={{
        position: 'fixed', inset: 0, zIndex: 9998,
        background: 'rgba(0,0,0,0.9)',
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
        padding: 18, animation: 'aul-cc-in 0.5s ease both',
      }}
    >
      <style>{`
        @keyframes aul-cc-in { from { opacity: 0; } to { opacity: 1; } }
        @keyframes aul-cc-card {
          0% { transform: scale(0.5); opacity: 0; }
          100% { transform: scale(1); opacity: 1; }
        }
        @keyframes aul-cc-float { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-7px); } }
      `}</style>

      <div style={{ position: 'relative' }}>
        <Rays color={rc} />
        <Confetti color={rc} intensity={prize.rarityOrder ?? 30} />
        <div
          onClick={e => e.stopPropagation()}
          style={{
            position: 'relative', zIndex: 2, textAlign: 'center',
            padding: '28px 34px 24px', borderRadius: 24,
            background: 'linear-gradient(150deg, #16102e, #0d1124)',
            border: `2.5px solid ${rc}`,
            boxShadow: `0 0 52px ${rc}77, inset 0 0 30px ${rc}2e`,
            maxWidth: 380, width: '100%',
            animation: 'aul-cc-card 0.7s cubic-bezier(0.2, 1.4, 0.4, 1) both',
          }}
        >
          <div style={{
            fontSize: 11, fontWeight: 900, letterSpacing: 3, color: '#ec4899',
            textShadow: '0 0 12px rgba(236, 72, 153, 0.6)',
          }}>
            🎁 КОЛЛЕКТИВНЫЙ КЕЙС ОТКРЫТ
          </div>
          <div style={{ fontSize: 13, opacity: 0.65, marginTop: 4 }}>{data.caseName}</div>

          <div style={{ margin: '16px 0', animation: 'aul-cc-float 2.4s ease-in-out 0.7s infinite' }}>
            <ItemPreview item={{
              category: prize.itemCategory,
              name: prize.itemName,
              previewConfig: prize.previewConfig,
              rarityColor: prize.rarityColor,
            }} size="lg" />
          </div>

          <div style={{ fontSize: 11, opacity: 0.6, letterSpacing: 2 }}>ГЛАВНЫЙ ПРИЗ</div>
          <div style={{ fontSize: 22, fontWeight: 900, marginTop: 4, textShadow: `0 0 16px ${rc}66` }}>
            {prize.itemName}
          </div>
          <div style={{ fontSize: 13, fontWeight: 800, color: rc, marginTop: 4, letterSpacing: 1 }}>
            {prize.rarityName}
          </div>

          <div style={{ marginTop: 16, fontSize: 13, fontWeight: 800, opacity: 0.85 }}>Получатели:</div>
          <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 4 }}>
            {winners.map((w, i) => (
              <div key={i} style={{
                padding: '7px 12px', borderRadius: 10, fontSize: 13,
                background: 'rgba(255,255,255,0.06)', border: `1px solid ${rc}44`,
                display: 'flex', justifyContent: 'space-between', alignItems: 'center',
              }}>
                <span style={{ fontWeight: 800 }}>{w.nickname}</span>
                <span style={{ color: rc, fontWeight: 700 }}>
                  {w.item ? 'приз' : `+${w.currency} жьгъе`}
                </span>
              </div>
            ))}
          </div>

          <div style={{ fontSize: 11, opacity: 0.45, marginTop: 14 }}>
            Нажми, чтобы продолжить
          </div>
        </div>
      </div>
    </div>
  );
}
