// Линейные SVG-иконки для навигации (24×24, цвет — currentColor).
// Одинаковый вид на любой ОС, в отличие от эмодзи.

import type { ReactNode } from 'react';

type IconProps = { size?: number };

function Svg({ size = 20, children }: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"
      fill="none" stroke="currentColor" strokeWidth={1.8}
      strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none' }}
    >
      {children}
    </svg>
  );
}

/** Главная — сетка дашборда */
export function IconHome({ size }: IconProps) {
  return (
    <Svg size={size}>
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.6" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1.6" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.6" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="1.6" />
    </Svg>
  );
}

/** Комнаты и игры — геймпад */
export function IconGamepad({ size }: IconProps) {
  return (
    <Svg size={size}>
      <rect x="2.5" y="7" width="19" height="10.5" rx="5.25" />
      <path d="M7.5 10v4.5M5.25 12.25h4.5" />
      <circle cx="15.3" cy="10.9" r=".9" />
      <circle cx="18" cy="13.6" r=".9" />
    </Svg>
  );
}

/** Турниры — кубок */
export function IconTrophy({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M8 4h8v5.2a4 4 0 0 1-8 0z" />
      <path d="M8 5.5H5.3a2.7 2.7 0 0 0 2.8 3.3M16 5.5h2.7a2.7 2.7 0 0 1-2.8 3.3" />
      <path d="M12 13.2v3.3M8.5 19.5h7M12 16.5v3" />
    </Svg>
  );
}

/** Гайды — открытая книга */
export function IconBook({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M12 6.6c-1.8-1.5-4.4-2-7-1.5v12.2c2.6-.5 5.2 0 7 1.5 1.8-1.5 4.4-2 7-1.5V5.1c-2.6-.5-5.2 0-7 1.5z" />
      <path d="M12 6.6v12.2" />
    </Svg>
  );
}

/** Пользователи — люди */
export function IconUsers({ size }: IconProps) {
  return (
    <Svg size={size}>
      <circle cx="9" cy="8.3" r="3.3" />
      <path d="M3.5 19.5c.6-3.3 2.8-5.2 5.5-5.2s4.9 1.9 5.5 5.2" />
      <path d="M15.3 5.4a3.3 3.3 0 0 1 0 5.8M17.3 14.6c1.7.6 2.8 2.4 3.1 4.9" />
    </Svg>
  );
}

/** Заявки на ник — карандаш */
export function IconPencil({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M4 20l.9-3.9L15.6 5.4a2.1 2.1 0 0 1 3 0l0 0a2.1 2.1 0 0 1 0 3L7.9 19.1 4 20z" />
      <path d="M13.6 7.4l3 3" />
    </Svg>
  );
}

/** Предметы — самоцвет */
export function IconGem({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M7 4h10l4 5-9 11L3 9z" />
      <path d="M3 9h18M9.5 4 8 9l4 11M14.5 4 16 9l-4 11" />
    </Svg>
  );
}

/** Кейсы — куб */
export function IconBox({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M3.5 8 12 4l8.5 4v8L12 20l-8.5-4z" />
      <path d="M3.5 8 12 12l8.5-4M12 12v8" />
    </Svg>
  );
}

/** Коллективные кейсы — подарок */
export function IconGift({ size }: IconProps) {
  return (
    <Svg size={size}>
      <rect x="3.5" y="8" width="17" height="4" rx="1" />
      <path d="M5 12v6.5a1.5 1.5 0 0 0 1.5 1.5h11a1.5 1.5 0 0 0 1.5-1.5V12M12 8v12" />
      <path d="M12 8c-1.5-4-6-4-6-1s4.5 1 6 1zM12 8c1.5-4 6-4 6-1s-4.5 1-6 1z" />
    </Svg>
  );
}

/** Бэзэр — лавка с навесом */
export function IconStore({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M4.5 10.5V19a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-8.5" />
      <path d="M3.5 5.5h17l1 4.5a2.4 2.4 0 0 1-4.75.3 2.4 2.4 0 0 1-4.75 0 2.4 2.4 0 0 1-4.75 0A2.4 2.4 0 0 1 2.5 10z" />
      <path d="M9.5 20v-5.5h5V20" />
    </Svg>
  );
}

/** Промокоды — билет */
export function IconTicket({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M4 8a1.5 1.5 0 0 1 1.5-1.5h13A1.5 1.5 0 0 1 20 8v1.8a2.2 2.2 0 0 0 0 4.4V16a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 16v-1.8a2.2 2.2 0 0 0 0-4.4z" />
      <path d="M14.5 8v1.3M14.5 11.3v1.4M14.5 14.7V16" />
    </Svg>
  );
}

/** Достижения — медаль */
export function IconMedal({ size }: IconProps) {
  return (
    <Svg size={size}>
      <circle cx="12" cy="14.2" r="5.3" />
      <path d="M9.2 9.6 6.6 3.5h4L12 7.8l1.4-4.3h4l-2.6 6.1" />
    </Svg>
  );
}

/** Настройки — ползунки */
export function IconSliders({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M3.5 7h8.5M17.5 7h3M3.5 12h3M12.5 12h8M3.5 17h8.5M17.5 17h3" />
      <circle cx="14.5" cy="7" r="2" />
      <circle cx="9.5" cy="12" r="2" />
      <circle cx="14.5" cy="17" r="2" />
    </Svg>
  );
}

/** Экономика — стопка монет */
export function IconCoins({ size }: IconProps) {
  return (
    <Svg size={size}>
      <ellipse cx="12" cy="6.5" rx="7" ry="3" />
      <path d="M5 6.5v5c0 1.7 3.1 3 7 3s7-1.3 7-3v-5" />
      <path d="M5 11.5v5c0 1.7 3.1 3 7 3s7-1.3 7-3v-5" />
    </Svg>
  );
}

/** Аналитика — столбики */
export function IconChart({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M3.5 20.5h17" />
      <rect x="5.5" y="11" width="3.6" height="9.5" rx=".9" />
      <rect x="10.2" y="5" width="3.6" height="15.5" rx=".9" />
      <rect x="14.9" y="8" width="3.6" height="12.5" rx=".9" />
    </Svg>
  );
}

/** История — часы */
export function IconClock({ size }: IconProps) {
  return (
    <Svg size={size}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3.2 2.1" />
    </Svg>
  );
}

/** Шеврон вниз — для кнопок меню */
export function IconChevronDown({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M6.5 9.5 12 15l5.5-5.5" />
    </Svg>
  );
}

/** Выход */
export function IconLogout({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M14.5 4.5H18a1.5 1.5 0 0 1 1.5 1.5v12a1.5 1.5 0 0 1-1.5 1.5h-3.5" />
      <path d="m9.5 8 4 4-4 4M13.5 12H4.5" />
    </Svg>
  );
}

/** Администратор — силуэт */
export function IconUser({ size }: IconProps) {
  return (
    <Svg size={size}>
      <circle cx="12" cy="8.5" r="3.5" />
      <path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5" />
    </Svg>
  );
}
