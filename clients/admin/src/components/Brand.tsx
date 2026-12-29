// Логотип «Адыгэ» для React: значок (BrandMark), эмблема одним цветом (BrandEmblem),
// надпись «АДЫГЭ» (BrandWordmark) и локап — знак с надписью (BrandLockup).
// Одинаковые копии лежат в clients/tv, clients/play и clients/admin — править все три.
// Геометрия — shared/src/brand/logo.ts (генерируется design/logo/make-logo.py).
import { useId, type CSSProperties } from 'react';
import {
  LOGO_GREEN, LOGO_GOLD, LOGO_VIEWBOX, LOGO_BADGE_R, LOGO_RIM_R, LOGO_EMBLEM_SHIFT,
  LOGO_GOLD_STOPS, LOGO_GREEN_STOPS, LOGO_EMBLEM_D, LOGO_EMBLEM_DARK_D, LOGO_EMBLEM_LIGHT_D,
  WORDMARK_LETTERS, WORDMARK_WIDTH, WORDMARK_CAP, EMBLEM_TOP, EMBLEM_BOTTOM,
} from '../../../../shared/src/brand/logo';

// Надпись: свисание «Д» ниже базовой линии ≈ 30 единиц при высоте заглавных 100
const WORD_DESCENDER = 30;
const WORD_VIEW_W = WORDMARK_WIDTH + 8;
const WORD_VIEW_H = WORDMARK_CAP + WORD_DESCENDER + 8;
const EMBLEM_VIEW = `-300 ${EMBLEM_TOP - 10} 600 ${EMBLEM_BOTTOM - EMBLEM_TOP + 20}`;

function Stops({ list }: { list: Array<[number, string]> }) {
  return <>{list.map(([o, c]) => <stop key={o} offset={o} stopColor={c} />)}</>;
}

/** Градиенты знака; id уникален для каждого экземпляра, чтобы несколько знаков на странице не конфликтовали */
function Gradients({ id }: { id: string }) {
  return (
    <defs>
      <linearGradient id={`${id}g`} x1="0" y1={EMBLEM_TOP + LOGO_EMBLEM_SHIFT} x2="0" y2={EMBLEM_BOTTOM + LOGO_EMBLEM_SHIFT} gradientUnits="userSpaceOnUse">
        <Stops list={LOGO_GOLD_STOPS} />
      </linearGradient>
      <radialGradient id={`${id}d`} cx="50%" cy="36%" r="72%">
        <Stops list={LOGO_GREEN_STOPS} />
      </radialGradient>
      <linearGradient id={`${id}r`} x1="0" y1={-LOGO_RIM_R} x2="0" y2={LOGO_RIM_R} gradientUnits="userSpaceOnUse">
        <stop offset="0" stopColor="#FFE98A" /><stop offset="0.5" stopColor={LOGO_GOLD} /><stop offset="1" stopColor="#B57A05" />
      </linearGradient>
      <linearGradient id={`${id}s`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#fff" stopOpacity={0.16} /><stop offset="1" stopColor="#fff" stopOpacity={0} />
      </linearGradient>
      <linearGradient id={`${id}w`} x1="0" y1={-WORDMARK_CAP - 4} x2="0" y2={WORD_DESCENDER} gradientUnits="userSpaceOnUse">
        <Stops list={LOGO_GOLD_STOPS} />
      </linearGradient>
    </defs>
  );
}

/** Эмблема: базовый контур + тёмные и светлые грани (свет сверху справа) */
function Emblem({ fill }: { fill: string }) {
  return (
    <g transform={`translate(0 ${LOGO_EMBLEM_SHIFT})`} fill={fill}>
      <path d={LOGO_EMBLEM_D} />
      <g fill="#000" opacity={0.17}><path d={LOGO_EMBLEM_DARK_D} /></g>
      <g fill="#fff" opacity={0.3}><path d={LOGO_EMBLEM_LIGHT_D} /></g>
    </g>
  );
}

type MarkProps = {
  size?: number;
  /** Плоские цвета темы (без градиентов). Если не заданы — фирменные градиенты */
  green?: string;
  gold?: string;
  /** Золотой ободок (по умолчанию есть) */
  ring?: boolean;
  title?: boolean;
  style?: CSSProperties;
  className?: string;
};

/** Круглый значок «Адыгэ»: зелёный диск, золотой ободок, 12 звёзд и три стрелы */
export function BrandMark({ size = 36, green, gold, ring = true, title = false, style, className }: MarkProps) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const flat = green !== undefined || gold !== undefined;
  return (
    <svg width={size} height={size} viewBox={LOGO_VIEWBOX} role={title ? 'img' : 'presentation'}
      aria-label={title ? 'Адыгэ' : undefined} className={className} style={{ display: 'block', flexShrink: 0, ...style }}>
      {!flat && <Gradients id={id} />}
      <circle r={LOGO_BADGE_R} fill={flat ? green ?? LOGO_GREEN : `url(#${id}d)`} />
      {!flat && <ellipse cx={0} cy={-175} rx={250} ry={165} fill={`url(#${id}s)`} opacity={0.6} />}
      {ring && <circle r={LOGO_RIM_R} fill="none" stroke={flat ? gold : `url(#${id}r)`} strokeWidth={6} />}
      {ring && <circle r={LOGO_RIM_R - 8} fill="none" stroke="#032" strokeOpacity={0.18} strokeWidth={2} />}
      <Emblem fill={flat ? gold ?? LOGO_GOLD : `url(#${id}g)`} />
    </svg>
  );
}

/** Эмблема одним цветом без диска — для шапок, печати, светлых и тёмных фонов */
export function BrandEmblem({ size = 28, color = LOGO_GOLD, title = false, style, className }: {
  size?: number; color?: string; title?: boolean; style?: CSSProperties; className?: string;
}) {
  const [x, y, w, h] = EMBLEM_VIEW.split(' ').map(Number);
  return (
    <svg width={(size * w) / h} height={size} viewBox={EMBLEM_VIEW} role={title ? 'img' : 'presentation'}
      aria-label={title ? 'Адыгэ' : undefined} className={className} style={{ display: 'block', flexShrink: 0, ...style }}>
      <Emblem fill={color} />
    </svg>
  );
}

/** Надпись «АДЫГЭ» контурами (без шрифтов): золотым градиентом или одним цветом */
export function BrandWordmark({ height = 24, color, title = false, style, className }: {
  height?: number; color?: string; title?: boolean; style?: CSSProperties; className?: string;
}) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const fill = color || `url(#${id}w)`;
  return (
    <svg width={(height * WORD_VIEW_W) / WORD_VIEW_H} height={height}
      viewBox={`${-WORD_VIEW_W / 2} ${-WORDMARK_CAP - 4} ${WORD_VIEW_W} ${WORD_VIEW_H}`}
      role={title ? 'img' : 'presentation'} aria-label={title ? 'Адыгэ' : undefined}
      className={className} style={{ display: 'block', flexShrink: 0, ...style }}>
      {!color && <defs>
        <linearGradient id={`${id}w`} x1="0" y1={-WORDMARK_CAP - 4} x2="0" y2={WORD_DESCENDER} gradientUnits="userSpaceOnUse">
          <Stops list={LOGO_GOLD_STOPS} />
        </linearGradient>
      </defs>}
      <g fill={fill}>
        {WORDMARK_LETTERS.map(l => <path key={l.ch} d={l.d} />)}
      </g>
    </svg>
  );
}

/** Локап: знак и под ним надпись «АДЫГЭ» */
export function BrandLockup({ size = 120, wordColor, gap, align = 'center', ...mark }: MarkProps & {
  wordColor?: string; gap?: number | string; align?: 'center' | 'left' | 'right';
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: align, gap: gap ?? size * 0.07 }}>
      <BrandMark size={size} {...mark} />
      <BrandWordmark height={size * 0.17} color={wordColor} />
    </div>
  );
}

export { LOGO_GREEN, LOGO_GOLD };
