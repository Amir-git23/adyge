import { useEffect, useMemo, useRef, useState } from 'react';
import { ItemPreview } from './ItemPreview';

interface Props {
  caseData: any;
  result: any;
  onClose: () => void;
}

export function CaseRevealModal({ caseData, result, onClose }: Props) {
  const [phase, setPhase] = useState<'spin' | 'reveal'>('spin');
  const reelRef = useRef<HTMLDivElement>(null);

  // Лента из 60 ячеек: результат ставим в центральную позицию (index 50)
  const reel = useMemo(() => {
    const items = caseData.items || [];
    if (!items.length) return [];
    const arr: any[] = [];
    for (let i = 0; i < 60; i++) {
      arr.push(items[Math.floor(Math.random() * items.length)]);
    }
    arr[50] = items.find((x: any) => x.itemId === result.itemId) || items[0];
    return arr;
  }, [caseData, result]);

  useEffect(() => {
    const isLottery = result.kind === 'lottery';
    const duration = isLottery ? 1800 : 4200;
    const t1 = setTimeout(() => setPhase('reveal'), duration);
    return () => clearTimeout(t1);
  }, [result.kind]);

  if (result.kind === 'lottery') {
    return <LotteryReveal caseData={caseData} result={result} phase={phase} onClose={onClose} />;
  }

  const CELL_W = 110;
  const CENTER = 50 * CELL_W;

  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.88)', zIndex: 9999,
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 16,
    }}>
      <div style={{ color: '#22d3ee', fontWeight: 700, marginBottom: 16, fontSize: 16 }}>
        Открытие кейса · {caseData.name}
      </div>

      <div style={{ position: 'relative', width: '100%', maxWidth: 520, height: 130, overflow: 'hidden',
        borderRadius: 16, background: '#0a0e1f', border: '1px solid #1f2544' }}>
        {/* центральная подсветка */}
        <div style={{
          position: 'absolute', left: '50%', top: 0, bottom: 0, width: 2, background: '#22d3ee',
          boxShadow: '0 0 16px #22d3ee', zIndex: 3, transform: 'translateX(-50%)',
        }} />
        <div ref={reelRef} style={{
          display: 'flex', gap: 8, padding: '16px 0',
          transform: phase === 'spin' ? `translateX(calc(50% - ${CENTER}px))` : `translateX(calc(50% - ${CENTER}px))`,
          transition: phase === 'spin' ? 'transform 4s cubic-bezier(0.15, 0.85, 0.25, 1)' : 'none',
          width: 'max-content',
        }}>
          {reel.map((it, i) => (
            <div key={i} style={{
              width: CELL_W - 8, height: 96, flexShrink: 0,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              background: 'linear-gradient(145deg,#12172e,#0d1124)',
              borderRadius: 12,
              border: `1px solid ${it.rarityColor || '#2a3042'}88`,
              boxShadow: i === 50 ? `0 0 24px ${it.rarityColor || '#22d3ee'}` : 'none',
            }}>
              <ItemPreview item={it} size="md" />
            </div>
          ))}
        </div>
      </div>

      {phase === 'reveal' && (
        <div style={{
          marginTop: 22, padding: 20, borderRadius: 16, textAlign: 'center',
          background: 'linear-gradient(145deg,#12172e,#1a1230)',
          border: `2px solid ${result.rarityColor}`,
          boxShadow: `0 0 32px ${result.rarityColor}66`,
          maxWidth: 340,
        }}>
          <div style={{ fontSize: 11, opacity: 0.65 }}>Выпало</div>
          <div style={{ marginTop: 8 }}>
            <ItemPreview item={{
              category: result.itemCategory,
              name: result.itemName,
              previewConfig: result.previewConfig,
              rarityColor: result.rarityColor,
            }} size="lg" />
          </div>
          <div style={{ fontSize: 18, fontWeight: 800, marginTop: 10 }}>{result.itemName}</div>
          <div style={{ fontSize: 13, color: result.rarityColor, fontWeight: 700, marginTop: 4 }}>
            {result.rarityName}
          </div>
          {result.pityTriggered && (
            <div style={{ fontSize: 11, color: '#facc15', marginTop: 6 }}>★ Pity сработал</div>
          )}
          <button onClick={onClose} style={{
            marginTop: 14, padding: '10px 28px', fontSize: 14, fontWeight: 700,
            background: 'linear-gradient(90deg,#22d3ee,#8b5cf6)', color: '#fff',
            border: 'none', borderRadius: 10, cursor: 'pointer',
          }}>Забрать</button>
        </div>
      )}
    </div>
  );
}

function LotteryReveal({ caseData, result, phase, onClose }: Props & { phase: string }) {
  const items = caseData.items || [];
  const [shuffled] = useState(() => {
    const arr = [...items];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  });

  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.88)', zIndex: 9999,
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 16,
    }}>
      <div style={{ color: '#facc15', fontWeight: 700, marginBottom: 16, fontSize: 16 }}>
        🎟 Лотерея · {caseData.name}
      </div>

      <div style={{
        display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(70px, 1fr))',
        gap: 10, maxWidth: 440, width: '100%',
      }}>
        {shuffled.map((it: any, i: number) => {
          const isWin = it.itemId === result.itemId;
          const revealed = phase === 'reveal';
          return (
            <div key={i} style={{
              aspectRatio: '1',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              borderRadius: 14,
              background: revealed && isWin
                ? `linear-gradient(145deg, ${it.rarityColor}44, #1a1230)`
                : 'linear-gradient(145deg, #12172e, #0d1124)',
              border: revealed && isWin ? `2px solid ${it.rarityColor}` : '1px solid #1f2544',
              boxShadow: revealed && isWin ? `0 0 32px ${it.rarityColor}` : 'none',
              transform: revealed && isWin ? 'scale(1.08)' : 'scale(1)',
              transition: 'all 0.3s ease',
              opacity: revealed && !isWin ? 0.35 : 1,
            }}>
              {revealed ? <ItemPreview item={it} size="sm" /> : <div style={{ fontSize: 26, opacity: 0.4 }}>🎫</div>}
            </div>
          );
        })}
      </div>

      {phase === 'reveal' && (
        <div style={{
          marginTop: 22, padding: 18, borderRadius: 16, textAlign: 'center',
          background: 'linear-gradient(145deg,#1a1230,#12172e)',
          border: `2px solid ${result.rarityColor}`,
          boxShadow: `0 0 32px ${result.rarityColor}66`,
          maxWidth: 340,
        }}>
          <div style={{ fontSize: 11, opacity: 0.65 }}>Ваш приз</div>
          <div style={{ fontSize: 18, fontWeight: 800, marginTop: 6 }}>{result.itemName}</div>
          <div style={{ fontSize: 13, color: result.rarityColor, fontWeight: 700, marginTop: 2 }}>
            {result.rarityName}
          </div>
          <button onClick={onClose} style={{
            marginTop: 12, padding: '10px 28px', fontSize: 14, fontWeight: 700,
            background: 'linear-gradient(90deg,#22d3ee,#8b5cf6)', color: '#fff',
            border: 'none', borderRadius: 10, cursor: 'pointer',
          }}>Забрать</button>
        </div>
      )}
    </div>
  );
}