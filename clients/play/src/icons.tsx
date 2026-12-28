import type { CSSProperties } from 'react';

// ─── Иконки в кавказском стиле (вместо эмодзи) ──────────────────────────────
// Линейные SVG 24×24: кинжал, орёл, конь, шашка, папаха, башлык, кувшин и т.д.

export type IconKey =
  | 'mountain' | 'dagger' | 'eagle' | 'horse' | 'saber' | 'crown'
  | 'papakha' | 'hood' | 'jug' | 'path' | 'moon' | 'sun'
  | 'scroll' | 'urn' | 'trophy' | 'flame' | 'cards' | 'scales'
  | 'medal' | 'person' | 'chat' | 'coins' | 'snowman';

const PATHS: Record<IconKey, JSX.Element> = {
  mountain: (
    <>
      <path d="M3 19 L9 7 L12.5 13.5 L15 9.5 L21 19 Z" />
      <path d="M7.6 10.6 L9 9.2 L10.3 11" />
      <path d="M4.5 19 H19.5" />
    </>
  ),
  dagger: (
    <>
      <path d="M12 2.5 L13.4 8 L13.4 14.6 L12 16.6 L10.6 14.6 L10.6 8 Z" />
      <path d="M8.6 15.4 H15.4" />
      <path d="M12 16.6 V19.5" />
      <circle cx="12" cy="20.8" r="0.9" />
      <path d="M11 10.5 H13 M11 12.5 H13" />
    </>
  ),
  eagle: (
    <>
      <path d="M12 5.5 C10.5 3.5 7.5 3.2 5 4.8 C7.3 5.8 8.8 7.4 9.8 9.6 C10.6 8.9 11.3 8.6 12 8.6 C12.7 8.6 13.4 8.9 14.2 9.6 C15.2 7.4 16.7 5.8 19 4.8 C16.5 3.2 13.5 3.5 12 5.5 Z" />
      <path d="M12 8.6 V14.5" />
      <path d="M10.4 12.8 L12 14.5 L13.6 12.8" />
      <path d="M12 14.5 L10.8 18.5 M12 14.5 L13.2 18.5 M12 16.5 L12 20" />
    </>
  ),
  horse: (
    <>
      <path d="M6 20 C6 14.2 8 10.6 11.5 9 L11 5.6 L13.6 3.6 L15.2 6 L17.6 7.6 C18.6 8.1 19 9.1 18.7 10.3 L17.8 12.3 C16 12.5 14.6 11.5 14.2 10 C12.6 11.6 11.8 13.6 11.6 15.6 L11.4 20" />
      <circle cx="14.9" cy="8.4" r="0.5" />
    </>
  ),
  saber: (
    <>
      <path d="M4.5 18 C9 15.8 14.5 11.8 19 5.2 L20.6 6.6 C16.2 13.2 10.5 17.4 5.8 19.6 Z" />
      <path d="M5.8 19.6 L3.4 20.8" />
      <path d="M6.6 20.8 L9.4 18" />
    </>
  ),
  crown: (
    <>
      <path d="M4.5 16.5 L4.5 9.5 L8.5 12.5 L12 6.5 L15.5 12.5 L19.5 9.5 L19.5 16.5 Z" />
      <path d="M4.5 19 H19.5" />
      <circle cx="12" cy="10.2" r="0.4" />
    </>
  ),
  papakha: (
    <>
      <path d="M6.5 12 C6.5 8 8.3 5.8 12 5.8 C15.7 5.8 17.5 8 17.5 12" />
      <path d="M5 12 H19 V15.2 C19 16.8 17.2 17.8 12 17.8 C6.8 17.8 5 16.8 5 15.2 Z" />
      <path d="M8 13.5 V16.2 M10.5 13.8 V16.4 M13.5 13.8 V16.4 M16 13.5 V16.2" />
    </>
  ),
  // Альмасты — снежный человек: круглая голова в шапке, снежное тело, лапы-ветки
  snowman: (
    <>
      {/* шапка-башлык */}
      <path d="M9.2 5.6 C9.2 3.6 10.4 2.4 12 2.4 C13.6 2.4 14.8 3.6 14.8 5.6 L14.8 6.4 L9.2 6.4 Z" />
      <path d="M8.4 6.4 H15.6" />
      {/* голова */}
      <circle cx="12" cy="9.4" r="3" />
      {/* глаза-угольки */}
      <circle cx="10.9" cy="8.8" r="0.45" fill="currentColor" stroke="none" />
      <circle cx="13.1" cy="8.8" r="0.45" fill="currentColor" stroke="none" />
      {/* морковка-нос */}
      <path d="M12 9.6 L13.6 10.1 L12 10.6 Z" />
      {/* тело — снежный ком */}
      <circle cx="12" cy="16.4" r="4.6" />
      {/* пуговицы */}
      <circle cx="12" cy="14.8" r="0.5" fill="currentColor" stroke="none" />
      <circle cx="12" cy="17" r="0.5" fill="currentColor" stroke="none" />
      <circle cx="12" cy="19.2" r="0.5" fill="currentColor" stroke="none" />
      {/* лапы-ветки */}
      <path d="M7.4 14.6 L4.6 12.6 M4.6 12.6 L3.6 13.4" />
      <path d="M16.6 14.6 L19.4 12.6 M19.4 12.6 L20.4 13.4" />
      {/* снежинки вокруг */}
      <path d="M3.4 8.2 L4.8 8.2 M4.1 7.5 L4.1 8.9" />
      <path d="M19.6 18.2 L21 18.2 M20.3 17.5 L20.3 18.9" />
    </>
  ),
  hood: (
    <>
      <path d="M11.5 3 C7.8 3 5.5 6 5.5 9.8 C5.5 13.6 7.8 16.8 11.5 16.8 C12.4 16.8 13.2 16.6 13.9 16.2 L17.5 20" />
      <path d="M9.8 9.6 C9.8 7.8 10.8 6.7 12.3 6.7 C13.8 6.7 14.8 7.8 14.8 9.6 C14.8 12.2 13.8 14.3 12.3 14.3 C10.8 14.3 9.8 12.2 9.8 9.6 Z" />
    </>
  ),
  jug: (
    <>
      <path d="M9.2 3.8 H14.8 L15.8 6.8 C17.8 8.8 18.4 11.8 17 14.8 C16 17 14.2 18.2 12 18.2 C9.8 18.2 8 17 7 14.8 C5.6 11.8 6.2 8.8 8.2 6.8 L9.2 3.8 Z" />
      <path d="M16.2 8.8 C18.8 9.4 19.2 13 16.6 14" />
      <path d="M10 11 H14" />
    </>
  ),
  path: (
    <>
      <path d="M5 20.5 C8 17 4.5 14.5 8.5 11.5 C12.5 8.5 9.5 6.5 13 4" strokeDasharray="3 2.2" />
      <path d="M13 4 L15.5 4.5 M13 4 L13.6 6.5" />
    </>
  ),
  moon: (
    <>
      <path d="M14.5 3.5 C10.3 4.8 7.5 8.3 7.5 12.5 C7.5 16.8 10.4 20 14.5 20.8 C11.3 18.4 9.7 15.6 9.7 12.3 C9.7 9 11.5 5.8 14.5 3.5 Z" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 3.5 V5.6 M12 18.4 V20.5 M3.5 12 H5.6 M18.4 12 H20.5 M6 6 L7.4 7.4 M16.6 16.6 L18 18 M6 18 L7.4 16.6 M16.6 7.4 L18 6" />
    </>
  ),
  scroll: (
    <>
      <path d="M7.5 4 H16.5 C18 4 19 5 19 6.5 V15.5 C19 17 18 18 16.5 18 H7.5 C6 18 5 17 5 15.5 V6.5 C5 5 6 4 7.5 4 Z" />
      <path d="M8.5 8 H15.5 M8.5 11 H15.5 M8.5 14 H12.5" />
    </>
  ),
  urn: (
    <>
      <path d="M5 8.5 H19 L17.8 20 H6.2 Z" />
      <path d="M9.2 5.5 H14.8 V8.5" />
      <path d="M9.5 12.5 H14.5" />
    </>
  ),
  trophy: (
    <>
      <path d="M7.5 4 H16.5 V8.8 C16.5 12.2 14.6 14.2 12 14.2 C9.4 14.2 7.5 12.2 7.5 8.8 Z" />
      <path d="M7.5 5.8 H4.6 C4.6 8.8 5.6 10.4 7.5 10.6" />
      <path d="M16.5 5.8 H19.4 C19.4 8.8 18.4 10.4 16.5 10.6" />
      <path d="M12 14.2 V17 M9 20 H15 M9.8 17 H14.2" />
    </>
  ),
  flame: (
    <>
      <path d="M12 3 C13 6 16 7.6 16 11.4 C16 14.8 14.4 17.2 12 17.2 C9.6 17.2 8 14.8 8 11.4 C8 9.4 8.8 8 9.9 6.4 C10.2 7.9 11 8.9 12.1 9.4 C11.1 7.2 11.3 5.2 12 3 Z" />
      <path d="M8.5 20.5 H15.5" />
    </>
  ),
  cards: (
    <>
      <rect x="4" y="6.2" width="8" height="12" rx="1.6" transform="rotate(-8 8 12.2)" />
      <rect x="12.6" y="6" width="8" height="12" rx="1.6" transform="rotate(8 16.6 12)" />
    </>
  ),
  scales: (
    <>
      <path d="M12 3.5 V20 M8.5 20 H15.5" />
      <path d="M4 7 H20" />
      <path d="M4 7 L2.4 11.4 M4 7 L5.6 11.4" />
      <path d="M2.4 11.4 A2.4 2.4 0 0 0 6.8 11.4" />
      <path d="M20 7 L18.4 11.4 M20 7 L21.6 11.4" />
      <path d="M18 11.4 A2.4 2.4 0 0 0 22.4 11.4" />
    </>
  ),
  medal: (
    <>
      <path d="M8.6 3 L11 9.4 M15.4 3 L13 9.4" />
      <circle cx="12" cy="14.2" r="4.6" />
      <path d="M12 11.6 L12.9 13.3 L14.8 13.6 L13.4 14.9 L13.8 16.9 L12 15.9 L10.2 16.9 L10.6 14.9 L9.2 13.6 L11.1 13.3 Z" />
    </>
  ),
  person: (
    <>
      <circle cx="12" cy="7.4" r="3.3" />
      <path d="M5.5 20 C5.5 15.6 8 13.6 12 13.6 C16 13.6 18.5 15.6 18.5 20" />
    </>
  ),
  chat: (
    <>
      <path d="M4 5.5 H15.5 V12.5 H8 L4 15.5 Z" />
      <path d="M17.5 9.5 H20 V15 L17 12.8 H10.5" />
    </>
  ),
  coins: (
    <>
      <circle cx="8.5" cy="8.5" r="4.2" />
      <circle cx="15.5" cy="15.5" r="4.2" />
      <path d="M12.4 6.9 C13.6 6.2 15.2 6.3 16.3 7.2" />
    </>
  ),
};

export function Icon({
  name, size = 24, color = 'currentColor', style, strokeWidth = 1.7,
}: {
  name: IconKey;
  size?: number;
  color?: string;
  style?: CSSProperties;
  strokeWidth?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0, ...style }}
      aria-hidden
    >
      {PATHS[name] || PATHS.person}
    </svg>
  );
}

/** Иконка роли «Тайны горного аула» */
export function RoleIcon({ role, size = 24, color, style }: {
  role: string; size?: number; color?: string; style?: CSSProperties;
}) {
  const map: Record<string, IconKey> = {
    civilian: 'mountain', mafia: 'snowman', commissar: 'eagle',
    doctor: 'jug', mistress: 'hood', tamada: 'papakha',
  };
  return <Icon name={map[role] || 'person'} size={size} color={color} style={style} />;
}
