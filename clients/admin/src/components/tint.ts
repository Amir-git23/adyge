import type { CSSProperties } from 'react';

/**
 * Цвет из данных (редкость, категория) как ЦВЕТ ТЕКСТА.
 * Цвета редкостей заданы для тёмного интерфейса игрока (яркие); в панели их
 * нужно смешивать с цветом текста темы: на светлой теме — затемнить, чтобы
 * не бледнеть на белом, на тёмной — чуть подсветить. Доля цвета — --data-mix.
 */
export const dataColor = (hex: string | null | undefined): CSSProperties => ({
  ['--dc' as any]: hex || 'var(--text-muted)',
  color: 'color-mix(in srgb, var(--dc) var(--data-mix), var(--text))',
} as CSSProperties);

/** Та же краска для рамок и подложек — без смешения (цвет остаётся различимым) */
export const dataTint = (hex: string | null | undefined, pct: number): string =>
  `color-mix(in srgb, ${hex || 'var(--text-muted)'} ${pct}%, transparent)`;
