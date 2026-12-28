import { useEffect, useMemo, useRef, useState } from 'react';
import { ItemPreview } from './ItemPreview';

interface Props {
  caseData: any;
  result: any;
  onClose: () => void;
}

/* ==================== Церемониальные звуки (WebAudio, без файлов) ==================== */

let audioCtx: AudioContext | null = null;
function ac(): AudioContext | null {
  try {
    if (!audioCtx) {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      if (!AC) return null;
      audioCtx = new AC();
    }
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return audioCtx;
  } catch { return null; }
}

function note(freq: number, at: number, dur: number, gain = 0.12, type: OscillatorType = 'triangle') {
  try {
    const ctx = ac();
    if (!ctx) return;
    const t0 = ctx.currentTime + at;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(ctx.destination);
    o.start(t0);
    o.stop(t0 + dur + 0.05);
  } catch {}
}

function sndTick() { note(1400 + Math.random() * 300, 0, 0.045, 0.05, 'square'); }
function sndThud() { note(150, 0, 0.18, 0.16, 'sine'); note(96, 0.02, 0.22, 0.12, 'sine'); }
function sndOpen() { note(320, 0, 0.12, 0.09, 'sine'); note(480, 0.09, 0.14, 0.08, 'sine'); }
function sndFanfare(order: number) {
  // 540: обычный аккорд, 540+ (легендарные) — торжественный длинный перезвон
  const seq = order >= 40
    ? [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5, 1318.5]
    : [523.25, 659.25, 783.99, 1046.5];
  seq.forEach((f, i) => note(f, i * 0.13, order >= 40 && i >= 4 ? 0.5 : 0.3, 0.12));
  if (order >= 40) {
    seq.forEach((f, i) => note(f * 2, i * 0.13 + 0.06, 0.35, 0.05, 'sine'));
    note(1318.5, 1.05, 0.9, 0.1);
  }
}

/* ==================== Вспомогалки торжества ==================== */

const CONFETTI_COLORS_BASE = ['#facc15', '#f59e0b', '#ffffff', '#22d3ee', '#a855f7', '#4ade80', '#ec4899'];

export function Confetti({ color, intensity }: { color: string; intensity: number }) {
  const n = intensity >= 40 ? 84 : intensity >= 30 ? 54 : 32;
  const colors = [color, ...CONFETTI_COLORS_BASE];
  const parts = useMemo(() => Array.from({ length: n }, (_, i) => ({
    left: Math.random() * 100,
    tx: (Math.random() - 0.5) * 300,
    ty: -(140 + Math.random() * 300),
    rot: (Math.random() - 0.5) * 900,
    delay: Math.random() * 0.45,
    dur: 1.2 + Math.random() * 1.6,
    size: 7 + Math.random() * 9,
    c: colors[i % colors.length],
  })), [n]);
  return (
    <div style={{ position: 'fixed', inset: 0, pointerEvents: 'none', overflow: 'hidden', zIndex: 5 }}>
      <style>{`
        @keyframes aul-confetti {
          0% { transform: translate(0, 0) rotate(0deg); opacity: 1; }
          70% { opacity: 1; }
          100% { transform: translate(var(--tx), 82vh) rotate(var(--rot)); opacity: 0; }
        }
      `}</style>
      {parts.map((p, i) => (
        <div key={i} style={{
          position: 'absolute', left: `${p.left}%`, top: '14%',
          width: p.size, height: p.size * 0.55, background: p.c, borderRadius: 2,
          ['--tx' as any]: `${p.tx}px`, ['--rot' as any]: `${p.rot}deg`,
          animation: `aul-confetti ${p.dur}s cubic-bezier(0.2, 0.6, 0.6, 1) ${p.delay}s forwards`,
        }} />
      ))}
    </div>
  );
}

export function Rays({ color }: { color: string }) {
  const rays = Array.from({ length: 14 }, (_, i) => i * (360 / 14));
  return (
    <div style={{
      position: 'absolute', top: '50%', left: '50%', width: 560, height: 560,
      pointerEvents: 'none', zIndex: 0, opacity: 0.55,
      transform: 'translate(-50%, -50%)', animation: 'aul-rays-spin 14s linear infinite',
    }}>
      <style>{`@keyframes aul-rays-spin { from { transform: translate(-50%, -50%) rotate(0deg); } to { transform: translate(-50%, -50%) rotate(360deg); } }`}</style>
      {rays.map(deg => (
        <div key={deg} style={{
          position: 'absolute', top: '50%', left: '50%', width: 250, height: 2.5,
          transformOrigin: '0 50%',
          transform: `rotate(${deg}deg)`,
          background: `linear-gradient(90deg, ${color}66, transparent)`,
          filter: 'blur(1px)',
        }} />
      ))}
    </div>
  );
}

function Shockwaves({ color }: { color: string }) {
  return (
    <div style={{ position: 'absolute', top: '50%', left: '50%', width: 0, height: 0, zIndex: 1, pointerEvents: 'none' }}>
      {[0, 0.28, 0.56].map((d, i) => (
        <div key={i} style={{
          position: 'absolute', top: 0, left: 0, width: 180, height: 180,
          margin: -90, borderRadius: '50%', border: `3px solid ${color}`,
          animation: `aul-wave 0.9s ease-out ${d}s both`,
        }} />
      ))}
      <style>{`
        @keyframes aul-wave {
          0% { transform: scale(0.2); opacity: 0.9; }
          100% { transform: scale(3.4); opacity: 0; }
        }
      `}</style>
    </div>
  );
}

/* ==================== Главный компонент ==================== */

const SHAKE_MS = 850;   // тряска перед запуском
const BOX_SPIN_MS = 4200; // прокрутка ленты кейса

export function CaseRevealModal({ caseData, result, onClose }: Props) {
  const isLottery = result.kind === 'lottery';
  const intensity = result.rarityOrder ?? 0;
  const rc = result.rarityColor || '#22d3ee';
  const [phase, setPhase] = useState<'open' | 'spin' | 'reveal'>('open');
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  const later = (fn: () => void, ms: number) => {
    const t = setTimeout(fn, ms);
    timers.current.push(t);
  };

  function skip() {
    // Пропустить церемонию → сразу приз
    timers.current.forEach(clearTimeout);
    timers.current = [];
    setPhase('reveal');
    sndFanfare(intensity);
  }

  useEffect(() => {
    sndOpen();
    const spinMs = isLottery ? 2400 : BOX_SPIN_MS;
    later(() => { setPhase('spin'); sndThud(); }, SHAKE_MS);
    later(() => { setPhase('reveal'); sndFanfare(intensity); }, SHAKE_MS + spinMs);
    return () => { timers.current.forEach(clearTimeout); timers.current = []; };
  }, []);

  const common = { caseData, result, phase, onClose, rc, intensity, skip };
  return isLottery ? <LotteryReveal {...common} /> : <BoxReveal {...common} />;
}

type RevealProps = Props & {
  phase: 'open' | 'spin' | 'reveal';
  onClose: () => void;
  rc: string;
  intensity: number;
  skip: () => void;
};

/** Карточка приза — общая для кейса и лотереи. */
function PrizeCard({ result, rc, intensity, caseData, onClose }: any) {
  const dropped = (caseData.items || []).find((x: any) => x.itemId === result.itemId);
  const chance = dropped?.probability;
  return (
    <div style={{
      position: 'relative', zIndex: 2, padding: '26px 34px 22px', borderRadius: 22, textAlign: 'center',
      background: 'linear-gradient(145deg,#12172e,#1a1230)',
      border: `2.5px solid ${rc}`,
      boxShadow: `0 0 46px ${rc}88, inset 0 0 30px ${rc}33`,
      maxWidth: 350,
      animation: 'aul-prize-in 0.65s cubic-bezier(0.2, 1.4, 0.4, 1) both',
    }}>
      <style>{`
        @keyframes aul-prize-in { 0% { transform: scale(0.4); opacity: 0; } 100% { transform: scale(1); opacity: 1; } }
        @keyframes aul-prize-float { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-7px); } }
      `}</style>
      <div style={{
        fontSize: 12, fontWeight: 900, letterSpacing: 3, color: rc,
        textShadow: `0 0 12px ${rc}`, marginBottom: 4,
      }}>
        ✦ {String(result.rarityName || '').toUpperCase()} ✦
      </div>
      <div style={{ fontSize: 11, opacity: 0.65, letterSpacing: 2 }}>ВЫПАЛО</div>
      <div style={{ margin: '14px 0', animation: 'aul-prize-float 2.4s ease-in-out 0.7s infinite' }}>
        <ItemPreview item={{
          category: result.itemCategory,
          name: result.itemName,
          previewConfig: result.previewConfig,
          rarityColor: result.rarityColor,
        }} size="lg" />
      </div>
      <div style={{ fontSize: 21, fontWeight: 900, marginTop: 8, textShadow: `0 0 14px ${rc}55` }}>
        {result.itemName}
      </div>
      <div style={{ fontSize: 13, color: rc, fontWeight: 800, marginTop: 5, letterSpacing: 1 }}>
        {result.rarityName}
      </div>
      {typeof chance === 'number' && chance > 0 && (
        <div style={{ fontSize: 12, opacity: 0.65, marginTop: 5 }}>
          Шанс этого предмета: <b style={{ color: rc }}>{(chance * 100).toFixed(2)}%</b>
        </div>
      )}
      {result.pityTriggered && (
        <div style={{ fontSize: 12, color: '#facc15', marginTop: 6, fontWeight: 700 }}>
          ★ Гарантия сработала — редкость не выпадала задолго
        </div>
      )}
      <button onClick={onClose} style={{
        marginTop: 16, padding: '12px 34px', fontSize: 15, fontWeight: 800,
        background: `linear-gradient(90deg, ${rc}, #8b5cf6)`, color: '#fff',
        border: 'none', borderRadius: 12, cursor: 'pointer',
        boxShadow: `0 6px 22px ${rc}55`,
      }}>Забрать</button>
    </div>
  );
}

/** Кнопка «Пропустить» — общий низ модалки. */
function SkipButton({ visible, onSkip, rc }: { visible: boolean; onSkip: () => void; rc: string }) {
  if (!visible) return null;
  return (
    <button onClick={onSkip} style={{
      marginTop: 26, padding: '9px 22px', fontSize: 13, fontWeight: 700,
      background: 'rgba(255,255,255,0.06)', color: '#a9b2cc',
      border: '1px solid rgba(255,255,255,0.18)', borderRadius: 999, cursor: 'pointer',
    }}>Пропустить →</button>
  );
}

/* ==================== Кейс: тряска → лента (вес = шансам) → приз ==================== */

const CELL_W = 116;
const CELL_GAP = 8;
const STEP = CELL_W + CELL_GAP;
const WIN_INDEX = 50;      // позиция результата в ленте
const START_INDEX = 10;    // с какой позиции стартует лента

function BoxReveal({ caseData, result, phase, onClose, rc, intensity, skip }: RevealProps) {
  const items = caseData.items || [];

  // Лента из 60 ячеек, наполнение — ПО РЕАЛЬНЫМ ШАНСАМ предмета,
  // чтобы прокрутка честно показывала, что выпадает редко.
  const reel = useMemo(() => {
    if (!items.length) return [];
    const weighted: any[] = [];
    for (const it of items) {
      const p = it.probability || 0.01;
      const copies = Math.max(1, Math.round(p * 100));
      for (let k = 0; k < copies; k++) weighted.push(it);
    }
    const arr: any[] = [];
    for (let i = 0; i < 60; i++) arr.push(weighted[Math.floor(Math.random() * weighted.length)] || items[0]);
    arr[WIN_INDEX] = items.find((x: any) => x.itemId === result.itemId) || items[0];
    return arr;
  }, [caseData]);

  // Реальная прокрутка: плавное торможение точно на ячейке результата.
  // Лента позиционируется left:50%, так что translateX(-X) ставит центр ячейки X
  // ровно под маркер (учтён зазор между ячейками — прежняя версия промахивалась).
  const [spinning, setSpinning] = useState(false);
  useEffect(() => {
    if (phase !== 'spin') { setSpinning(false); return; }
    const raf = requestAnimationFrame(() => requestAnimationFrame(() => setSpinning(true)));
    return () => cancelAnimationFrame(raf);
  }, [phase]);

  // Тики синхронно с торможением: быстро → медленно
  useEffect(() => {
    if (phase !== 'spin') return;
    const plan: number[] = [];
    let t = 0;
    for (let i = 0; i < 14; i++) { t += 85; plan.push(t); }
    for (let i = 0; i < 8; i++) { t += 130; plan.push(t); }
    for (let i = 0; i < 6; i++) { t += 210; plan.push(t); }
    for (let i = 0; i < 3; i++) { t += 300; plan.push(t); }
    const ids = plan.map(ms => setTimeout(() => sndTick(), ms));
    return () => ids.forEach(clearTimeout);
  }, [phase]);

  const centerX = (idx: number) => idx * STEP + CELL_W / 2;

  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.92)', zIndex: 9999,
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 16,
    }}>
      <div style={{
        color: rc, fontWeight: 900, marginBottom: 10, fontSize: 17, letterSpacing: 2,
        textShadow: `0 0 18px ${rc}88`, textTransform: 'uppercase',
      }}>
        {phase === 'reveal' ? '★ Выпадение ★' : 'Открытие кейса'}
      </div>
      <div style={{ fontSize: 12, opacity: 0.6, marginBottom: 18 }}>{caseData.name}</div>

      {/* Сцена */}
      <div style={{ position: 'relative', width: '100%', maxWidth: 640, display: 'flex', justifyContent: 'center' }}>
        {phase === 'open' && (
          <div style={{
            fontSize: 110, lineHeight: 1, animation: 'aul-case-shake 0.45s ease-in-out infinite',
            filter: `drop-shadow(0 0 34px ${rc})`,
          }}>
            <style>{`
              @keyframes aul-case-shake {
                0%, 100% { transform: rotate(-4deg) scale(1); }
                25% { transform: rotate(3deg) scale(1.05); }
                50% { transform: rotate(-2deg) scale(1.1); }
                75% { transform: rotate(4deg) scale(1.05); }
              }
            `}</style>
            🎁
          </div>
        )}

        {phase === 'spin' && (
          <div style={{ position: 'relative', width: '100%', height: 138, overflow: 'hidden',
            borderRadius: 16, background: '#0a0e1f', border: `1px solid ${rc}66`,
            boxShadow: `0 0 28px ${rc}44, inset 0 0 40px rgba(0,0,0,0.6)` }}>
            {/* затемнение по краям — взгляд держится на центре */}
            <div style={{ position: 'absolute', inset: 0, zIndex: 2, pointerEvents: 'none',
              background: 'linear-gradient(90deg, rgba(10,14,31,0.95) 0%, transparent 18%, transparent 82%, rgba(10,14,31,0.95) 100%)' }} />
            {/* подсветка центральной зоны */}
            <div style={{ position: 'absolute', left: '50%', top: 0, bottom: 0, width: CELL_W, transform: 'translateX(-50%)',
              zIndex: 1, background: `linear-gradient(180deg, ${rc}22, transparent 30%, transparent 70%, ${rc}22)`,
              border: `1px solid ${rc}44`, borderRadius: 12 }} />
            {/* маркер: линия + треугольники */}
            <div style={{
              position: 'absolute', left: '50%', top: -4, bottom: -4, width: 3, background: rc,
              boxShadow: `0 0 16px ${rc}, 0 0 34px ${rc}88`, zIndex: 4, transform: 'translateX(-50%)',
            }} />
            <div style={{
              position: 'absolute', left: '50%', top: -7, width: 14, height: 14, zIndex: 5,
              transform: 'translateX(-50%) rotate(45deg)', background: rc,
              boxShadow: `0 0 10px ${rc}`,
            }} />
            <div style={{
              position: 'absolute', left: '50%', bottom: -7, width: 14, height: 14, zIndex: 5,
              transform: 'translateX(-50%) rotate(45deg)', background: rc,
              boxShadow: `0 0 10px ${rc}`,
            }} />
            <div style={{
              position: 'absolute', left: '50%', top: 0, width: 'max-content',
              display: 'flex', gap: CELL_GAP, padding: '16px 0',
              transform: `translateX(-${spinning ? centerX(WIN_INDEX) : centerX(START_INDEX)}px)`,
              transition: spinning ? `transform ${BOX_SPIN_MS}ms cubic-bezier(0.12, 0.8, 0.18, 1)` : 'none',
            }}>
              {reel.map((it, i) => (
                <div key={i} style={{
                  width: CELL_W, height: 102, flexShrink: 0,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  background: 'linear-gradient(145deg,#12172e,#0d1124)',
                  borderRadius: 12,
                  border: `1.5px solid ${it.rarityColor || '#2a3042'}88`,
                  boxShadow: i === WIN_INDEX ? `0 0 26px ${it.rarityColor || rc}` : `inset 0 0 10px ${it.rarityColor || '#2a3042'}22`,
                }}>
                  <ItemPreview item={it} size="md" />
                </div>
              ))}
            </div>
          </div>
        )}

        {phase === 'reveal' && (
          <div style={{ position: 'relative', display: 'flex', justifyContent: 'center' }}>
            <Rays color={rc} />
            <Shockwaves color={rc} />
            <Confetti color={rc} intensity={intensity} />
            <PrizeCard result={result} rc={rc} intensity={intensity} caseData={caseData} onClose={onClose} />
          </div>
        )}
      </div>

      <SkipButton visible={phase !== 'reveal'} onSkip={skip} rc={rc} />
    </div>
  );
}

/* ==================== Лотерея: рулетка по кругу → приз ==================== */

const LOT_COLS = 5;

function LotteryReveal({ caseData, result, phase, onClose, rc, intensity, skip }: RevealProps) {
  const items = caseData.items || [];
  const [hi, setHi] = useState(0);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  const cells = useMemo(() => {
    const arr = [...items];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }, [caseData]);

  // Рулетка: бегущий огонёк идёт ПО КРУГУ (по клеткам сетки), замедляется
  // и останавливается ровно на победителе. Раньше прыгал хаотично.
  useEffect(() => {
    if (phase !== 'spin') return;
    timersRef.current.forEach(clearTimeout);
    timersRef.current = [];
    const n = Math.max(1, cells.length);
    let winIdx = cells.findIndex((x: any) => x.itemId === result.itemId);
    if (winIdx < 0) winIdx = 0;

    const base = 30;
    const total = base + ((winIdx - (base % n)) + n) % n; // последний шаг — точно на победителя
    const delays: number[] = [];
    let t = 0;
    for (let i = 0; i < total; i++) {
      const nearEnd = total - i;
      t += i < 10 ? 85 : i < total - 6 ? 140 : nearEnd <= 6 ? 260 : 180;
      delays.push(t);
    }
    const ids = delays.map((ms, i) => setTimeout(() => { setHi(i % n); sndTick(); }, ms));
    timersRef.current = ids;
    return () => { ids.forEach(clearTimeout); };
  }, [phase]);

  useEffect(() => () => { timersRef.current.forEach(clearTimeout); }, []);

  const revealed = phase === 'reveal';
  const winIdx = Math.max(0, cells.findIndex((x: any) => x.itemId === result.itemId));

  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.92)', zIndex: 9999,
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 16,
    }}>
      <div style={{
        color: '#facc15', fontWeight: 900, marginBottom: 6, fontSize: 17, letterSpacing: 2,
        textShadow: '0 0 18px rgba(250, 204, 21, 0.6)', textTransform: 'uppercase',
      }}>
        {revealed ? '★ Розыгрыш ★' : 'Лотерея'}
      </div>
      <div style={{ fontSize: 12, opacity: 0.6, marginBottom: 16 }}>{caseData.name}</div>

      {phase === 'open' && (
        <div style={{ fontSize: 100, lineHeight: 1, animation: 'aul-case-shake 0.45s ease-in-out infinite', filter: 'drop-shadow(0 0 30px #facc15)' }}>
          <style>{`
            @keyframes aul-case-shake {
              0%, 100% { transform: rotate(-4deg) scale(1); }
              25% { transform: rotate(3deg) scale(1.05); }
              50% { transform: rotate(-2deg) scale(1.1); }
              75% { transform: rotate(4deg) scale(1.05); }
            }
          `}</style>
          🎟
        </div>
      )}

      {phase !== 'open' && (
        <div style={{ position: 'relative', width: '100%', maxWidth: 480 }}>
          {revealed && (
            <>
              <Rays color={rc} />
              <Shockwaves color={rc} />
              <Confetti color={rc} intensity={intensity} />
            </>
          )}
          <div style={{
            position: 'relative', zIndex: 2,
            display: 'grid', gridTemplateColumns: `repeat(${Math.min(LOT_COLS, Math.max(3, cells.length || 9))}, 1fr)`,
            gap: 10,
          }}>
            {cells.map((it: any, i: number) => {
              const isWin = revealed && i === winIdx;
              const isHi = !revealed && i === hi;
              return (
                <div key={i} style={{
                  aspectRatio: '1',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  borderRadius: 14,
                  background: isWin
                    ? `linear-gradient(145deg, ${it.rarityColor}55, #1a1230)`
                    : isHi
                      ? `linear-gradient(145deg, ${rc}33, #12172e)`
                      : 'linear-gradient(145deg, #12172e, #0d1124)',
                  border: isWin ? `2.5px solid ${it.rarityColor}` : isHi ? `2px solid ${rc}` : '1px solid #1f2544',
                  boxShadow: isWin ? `0 0 34px ${it.rarityColor}` : isHi ? `0 0 16px ${rc}88` : 'none',
                  transform: isWin ? 'scale(1.12)' : isHi ? 'scale(1.06)' : 'scale(1)',
                  transition: 'all 0.22s ease',
                  opacity: revealed && !isWin ? 0.3 : isHi || isWin ? 1 : 0.72,
                }}>
                  <ItemPreview item={it} size="sm" />
                </div>
              );
            })}
          </div>
        </div>
      )}

      {revealed && (
        <div style={{ marginTop: 24 }}>
          <PrizeCard result={result} rc={rc} intensity={intensity} caseData={caseData} onClose={onClose} />
        </div>
      )}

      <SkipButton visible={phase !== 'reveal'} onSkip={skip} rc={rc} />
    </div>
  );
}
