import { useId, type CSSProperties } from 'react';

export function Sparkline({ data, color = 'var(--accent)', width = 120, height = 40, fill = true }: {
  data: number[]; color?: string; width?: number; height?: number; fill?: boolean;
}) {
  const id = useId();
  const arr = data.length ? data : [0, 0];
  const min = Math.min(...arr);
  const max = Math.max(...arr);
  const span = max - min || 1;
  const step = width / Math.max(1, arr.length - 1);
  const pts = arr.map((v, i) => {
    const x = i * step;
    const y = height - 4 - ((v - min) / span) * (height - 8);
    return `${x},${y}`;
  }).join(' ');
  const area = `0,${height} ${pts} ${width},${height}`;
  return (
    <svg viewBox={`0 0 ${width} ${height}`} style={{ width: '100%', height }}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.45" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      {fill && <polygon points={area} fill={`url(#${id})`} />}
      <polyline points={pts} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function CircularGauge({ value, max = 100, size = 110, stroke = 10, color = 'var(--accent)', track = 'var(--border-soft)', label, sublabel, gradientTo }: {
  value: number; max?: number; size?: number; stroke?: number; color?: string; track?: string;
  label?: string; sublabel?: string; gradientTo?: string;
}) {
  const id = useId();
  const pct = Math.max(0, Math.min(1, max > 0 ? value / max : 0));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const dash = c * pct;
  return (
    <div style={{ position: 'relative', width: size, height: size, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
      <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={color} />
            <stop offset="100%" stopColor={gradientTo || color} />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none"
          stroke={`url(#${id})`} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={`${dash} ${c - dash}`}
          style={{ filter: `drop-shadow(0 0 6px ${color})` }}
        />
      </svg>
      <div style={{ position: 'absolute', textAlign: 'center' }}>
        {label && <div style={{ fontSize: size > 90 ? 20 : 16, fontWeight: 800, color: 'var(--text)' }}>{label}</div>}
        {sublabel && <div style={{ fontSize: 12, opacity: 0.65, marginTop: 2 }}>{sublabel}</div>}
      </div>
    </div>
  );
}

export function MultiRing({ rings, size = 110 }: {
  rings: Array<{ value: number; max: number; color: string; track?: string }>;
  size?: number;
}) {
  const stroke = 8;
  const gap = 4;
  return (
    <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
      {rings.map((rg, i) => {
        const r = (size - stroke) / 2 - i * (stroke + gap);
        const c = 2 * Math.PI * r;
        const pct = Math.max(0, Math.min(1, rg.max > 0 ? rg.value / rg.max : 0));
        const dash = c * pct;
        return (
          <g key={i}>
            <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={rg.track || 'var(--border-soft)'} strokeWidth={stroke} />
            <circle cx={size / 2} cy={size / 2} r={r} fill="none"
              stroke={rg.color} strokeWidth={stroke} strokeLinecap="round"
              strokeDasharray={`${dash} ${c - dash}`}
              style={{ filter: `drop-shadow(0 0 4px ${rg.color})` }}
            />
          </g>
        );
      })}
    </svg>
  );
}

export function MiniBarChart({ data, labels, color = 'var(--accent)', height = 130, highlightIndex }: {
  data: number[]; labels?: string[]; color?: string; height?: number; highlightIndex?: number;
}) {
  const id = useId();
  const arr = data.length ? data : [0, 0, 0, 0, 0, 0, 0];
  const max = Math.max(1, ...arr);
  const maxIdx = highlightIndex ?? arr.indexOf(Math.max(...arr));
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, height, padding: '0 4px' }}>
        {arr.map((v, i) => {
          const pct = Math.max(6, (v / max) * 100);
          const isMax = i === maxIdx;
          return (
            <div key={i} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', height: '100%', justifyContent: 'flex-end' }}>
              {isMax && v > 0 && (
                <div style={{ fontSize: 12, fontWeight: 700, color, marginBottom: 4, padding: '2px 6px', borderRadius: 6, background: 'rgba(34,211,238,0.15)' }}>
                  {v}
                </div>
              )}
              <svg viewBox="0 0 12 100" preserveAspectRatio="none" style={{ width: '100%', height: `${pct}%` }}>
                <defs>
                  <linearGradient id={`${id}-${i}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={isMax ? color : '#3b82f6'} />
                    <stop offset="100%" stopColor={isMax ? 'var(--violet)' : '#1e3a8a'} stopOpacity="0.35" />
                  </linearGradient>
                </defs>
                <rect x="2" y="0" width="8" height="100" rx="4" fill={`url(#${id}-${i})`}
                  style={isMax ? { filter: `drop-shadow(0 0 8px ${color})` } : undefined} />
              </svg>
            </div>
          );
        })}
      </div>
      {labels && (
        <div style={{ display: 'flex', gap: 10, marginTop: 8, padding: '0 4px' }}>
          {labels.map((l, i) => (
            <div key={i} style={{ flex: 1, textAlign: 'center', fontSize: 12, opacity: i === maxIdx ? 0.95 : 0.6, color: i === maxIdx ? color : undefined }}>
              {l}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function AreaChart({ data, color = 'var(--pink)', height = 150 }: { data: number[]; color?: string; height?: number }) {
  const id = useId();
  const arr = data.length >= 2 ? data : [0, 0];
  const w = 300;
  const h = 100;
  const min = Math.min(...arr);
  const max = Math.max(...arr);
  const span = max - min || 1;
  const step = w / (arr.length - 1);
  const pts = arr.map((v, i) => `${i * step},${h - 8 - ((v - min) / span) * (h - 16)}`).join(' ');
  const area = `0,${h} ${pts} ${w},${h}`;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} style={{ width: '100%', height }}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.5" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      {[0.25, 0.5, 0.75].map(k => (
        <line key={k} x1="0" y1={h * k} x2={w} y2={h * k} stroke="var(--border-soft)" strokeWidth="1" strokeDasharray="4 4" />
      ))}
      <polygon points={area} fill={`url(#${id})`} />
      <polyline points={pts} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" />
    </svg>
  );
}

export function DotMeter({ percent, color = 'var(--accent)', count = 10 }: { percent: number; color?: string; count?: number }) {
  const filled = Math.round((Math.max(0, Math.min(100, percent)) / 100) * count);
  return (
    <div style={{ display: 'flex', gap: 5 }}>
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} style={{
          width: 12, height: 12, borderRadius: '50%',
          background: i < filled ? color : 'transparent',
          border: `2px solid ${i < filled ? color : 'var(--border)'}`,
          boxShadow: i < filled ? `0 0 8px ${color}` : 'none',
        }} />
      ))}
    </div>
  );
}

export function WaveChart({ data, color = 'var(--accent)', height = 70 }: { data: number[]; color?: string; height?: number }) {
  const id = useId();
  const arr = data.length >= 2 ? data : [1, 2, 1, 3, 2];
  const w = 300, h = 60;
  const max = Math.max(...arr), min = Math.min(...arr);
  const span = max - min || 1;
  const pts = arr.map((v, i) => {
    const x = (i / (arr.length - 1)) * w;
    const y = h - 10 - ((v - min) / span) * (h - 20);
    return `${x},${y}`;
  }).join(' ');
  return (
    <svg viewBox={`0 0 ${w} ${h}`} style={{ width: '100%', height }}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.6" />
          <stop offset="100%" stopColor="var(--violet)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={`0,${h} ${pts} ${w},${h}`} fill={`url(#${id})`} />
      <polyline points={pts} fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
        style={{ filter: `drop-shadow(0 0 6px ${color})` }} />
    </svg>
  );
}

// Цветовая шкала теплокарты: прозрачный → cyan var(--accent) → violet var(--violet)
function heatColor(v: number, max: number): string {
  if (max <= 0 || v <= 0) return 'rgba(34,211,238,0.05)';
  const t = Math.min(1, v / max);
  // интерполяция cyan (34,211,238) → violet (139,92,246)
  const r = Math.round(34 + (139 - 34) * t);
  const g = Math.round(211 + (92 - 211) * t);
  const b = Math.round(238 + (246 - 238) * t);
  const a = 0.15 + 0.85 * t;
  return `rgba(${r},${g},${b},${a})`;
}

export function HeatMap({ matrix, rowLabels, colLabels, cellSize = 22, gap = 3, emptyLabel = 'нет данных' }: {
  matrix: number[][];
  rowLabels: string[];
  colLabels?: string[];
  cellSize?: number;
  gap?: number;
  emptyLabel?: string;
}) {
  const rows = matrix.length ? matrix : [[]];
  const cols = Math.max(...rows.map(r => r.length), 1);
  const max = Math.max(...rows.flat(), 0);
  // подписи колонок: показываем каждую 2-ю, чтобы уместить 24 часа
  const showCol = (i: number) => i % 2 === 0;
  return (
    <div style={{ overflowX: 'auto' }}>
      <div style={{ display: 'inline-block', minWidth: '100%' }}>
        {/* шапка с колонками */}
        <div style={{ display: 'flex', alignItems: 'flex-end', marginLeft: 46 }}>
          {Array.from({ length: cols }).map((_, c) => (
            <div key={c} style={{
              width: cellSize, marginRight: gap, fontSize: 12, opacity: 0.55,
              textAlign: 'center', whiteSpace: 'nowrap',
            }}>{colLabels && colLabels[c] !== undefined && showCol(c) ? colLabels[c] : ''}</div>
          ))}
        </div>
        {rows.map((row, ri) => (
          <div key={ri} style={{ display: 'flex', alignItems: 'center', marginTop: gap }}>
            <div style={{ width: 42, marginRight: 4, fontSize: 12, opacity: 0.7, textAlign: 'right' }}>
              {rowLabels[ri] ?? ''}
            </div>
            {Array.from({ length: cols }).map((_, ci) => {
              const v = row[ci] ?? 0;
              return (
                <div key={ci} title={`${rowLabels[ri] ?? ''} ${colLabels?.[ci] ?? ci}:00 — ${v}`}
                  style={{
                    width: cellSize, height: cellSize, marginRight: gap, borderRadius: 5,
                    background: heatColor(v, max), border: v > 0 ? '1px solid rgba(34,211,238,0.25)' : '1px solid var(--surface-2)',
                    cursor: 'default',
                  }} />
              );
            })}
          </div>
        ))}
        {/* легенда */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 12, fontSize: 12, opacity: 0.6 }}>
          <span>{emptyLabel}</span>
          {[0.05, 0.3, 0.5, 0.75, 1].map((t, i) => (
            <div key={i} style={{
              width: 14, height: 14, borderRadius: 4,
              background: t === 0.05 ? 'rgba(34,211,238,0.05)' : heatColor(t, 1),
              border: '1px solid var(--surface-2)',
            }} />
          ))}
          <span>пик: {max}</span>
        </div>
      </div>
    </div>
  );
}

export const cardStyle: CSSProperties = {
  background: 'linear-gradient(145deg, var(--surface) 0%, var(--bg-deep) 100%)',
  border: '1px solid var(--border-soft)',
  borderRadius: 18,
  padding: 20,
  boxShadow: 'var(--shadow)',
};