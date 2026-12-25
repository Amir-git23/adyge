// ─── Дождь на ТВ-экране «Адыгэ» ─────────────────────────────────────────────
// Единственная анимация платформы: спокойный косой дождь на фоне.
// Всё остальное (вход игроков, частицы, конфетти, эмодзи, свечение) удалено.

export const TV_GLOBAL_CSS = `
@keyframes tv-rain-fall {
  0%   { transform: translate3d(0, -12vh, 0); opacity: 0; }
  8%   { opacity: var(--rain-opacity, 0.35); }
  100% { transform: translate3d(var(--rain-drift, 6vw), 112vh, 0); opacity: 0; }
}
.tv-rain-layer { position: fixed; inset: 0; overflow: hidden; pointer-events: none; }
.tv-rain-drop {
  position: absolute;
  top: 0;
  width: 1.5px;
  border-radius: 2px;
  background: linear-gradient(180deg, transparent, rgba(190, 215, 235, 0.9));
  will-change: transform, opacity;
}
.tv-rain-drop.far  { width: 1px; filter: blur(0.5px); }
`;
