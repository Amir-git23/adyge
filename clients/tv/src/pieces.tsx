import type { CSSProperties } from 'react';

/** Шашка: 'w'/'b' — простая, 'W'/'B' — дамка (контракт agent-ctx/5-checkers-contract.md) */
export type CheckersPiece = 'w' | 'W' | 'b' | 'B';

export const isWhiteCheckers = (p: CheckersPiece): boolean => p === 'w' || p === 'W';
export const isCheckersKing = (p: CheckersPiece): boolean => p === 'W' || p === 'B';

/** Корона дамки — тот же глиф, что и у ферзя в шахматах (есть во всех шрифтах символов) */
const CROWN_FONT = '"Segoe UI Symbol", "Noto Sans Symbols 2", "Noto Sans Symbols2", "Apple Symbols", "DejaVu Sans", "FreeSerif", "Noto Sans Symbols", sans-serif';

/**
 * Шашка для ТВ: плоский кружок с ободком и внутренним кольцом, у дамки — корона.
 * Читается с дивана на любом ТВ не хуже шахматных глифов. `size` — диаметр в px.
 */
export function CheckersDisc({ piece, size }: { piece: CheckersPiece; size: number }) {
  const white = isWhiteCheckers(piece);
  const king = isCheckersKing(piece);
  const ring: CSSProperties = { position: 'absolute', inset: '17%', borderRadius: '50%', border: `1px solid ${white ? 'rgba(0,0,0,0.2)' : 'rgba(255,255,255,0.22)'}` };
  const crown: CSSProperties = {
    position: 'relative', fontFamily: CROWN_FONT, fontSize: size * 0.52, lineHeight: 1,
    color: white ? '#5c420e' : '#fde68a',
    textShadow: white ? '0 1px 0 rgba(255,255,255,0.7)' : '0 1px 0 rgba(0,0,0,0.85)',
  };
  return (
    <span style={{
      width: size, height: size, boxSizing: 'border-box', borderRadius: '50%', position: 'relative',
      display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, lineHeight: 1,
      background: white
        ? 'radial-gradient(circle at 36% 30%, #fffdf5 0%, #f3e7c6 48%, #c9b07c 100%)'
        : 'radial-gradient(circle at 36% 30%, #5c5c6b 0%, #2b2b35 48%, #0f0f15 100%)',
      border: `${Math.max(2, Math.round(size * 0.05))}px solid ${white ? '#7a6238' : '#c9c0ad'}`,
      boxShadow: '0 4px 9px rgba(0,0,0,0.42), inset 0 0 0 2px rgba(0,0,0,0.06)',
    }}>
      <span style={ring} />
      {king && <span style={crown}>♛</span>}
    </span>
  );
}

/** Иконка шашек для шапки/плашек: две шашки и дамка */
export function CheckersIcon({ size }: { size: number }) {
  return (
    <span aria-hidden style={{ display: 'inline-flex', alignItems: 'center', gap: size * 0.12 }}>
      <CheckersDisc piece="w" size={size * 0.78} />
      <CheckersDisc piece="b" size={size * 0.78} />
      <CheckersDisc piece="W" size={size} />
    </span>
  );
}
