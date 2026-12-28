// ─── Пулы неповторяющихся анимаций ТВ-экрана ────────────────────────────────
// Как pickLobbyPhrase: пока пул не исчерпан — повторов не будет.
// Каждое имя анимации соответствует @keyframes, объявленным в TV_GLOBAL_CSS.

export const ENTRY_ANIMS = [
  'tv-in-fall',      // падает с неба, как горный орёл
  'tv-in-horse',     // врывается справа, как всадник
  'tv-in-rise',      // поднимается из тумана
  'tv-in-flip',      // кувырок через плечо
  'tv-in-walk',      // выходит из-за кулис
  'tv-in-zoom',      // наезжает из глубины
  'tv-in-spiral',    // влетает по спирали
  'tv-in-drop',      // плюхается сверху с отскоком
  'tv-in-slide',     // скользит по льду
  'tv-in-unfold',    // разворачивается, как папаха
  'tv-in-stomp',     // приземляется с танцем
  'tv-in-fade',      // проявляется из света костра
] as const;

export const READY_ANIMS = [
  'tv-ready-pulse',
  'tv-ready-spin',
  'tv-ready-jump',
  'tv-ready-bling',
] as const;

const usedEntry = new Map<string, Set<string>>();

function pickNoRepeat(pool: readonly string[], key: string): string {
  if (!usedEntry.has(key)) usedEntry.set(key, new Set());
  const used = usedEntry.get(key)!;
  const avail = pool.filter(a => !used.has(a));
  let pick: string;
  if (avail.length) pick = avail[Math.floor(Math.random() * avail.length)];
  else { used.clear(); pick = pool[Math.floor(Math.random() * pool.length)]; }
  used.add(pick);
  return pick;
}

/** Анимация появления новой карточки игрока — без повторов подряд */
export function pickEntryAnim(userId: number | string): string {
  return pickNoRepeat(ENTRY_ANIMS, 'entry:' + userId);
}

/** Анимация пометки «готов» */
export function pickReadyAnim(userId: number | string): string {
  return pickNoRepeat(READY_ANIMS, 'ready:' + userId);
}

/** Сброс (при смене комнаты) */
export function resetAnimPools(): void {
  usedEntry.clear();
}

// idle-анимации из магазина (cosmetic_animation) → keyframes TV
export function shopAnimToStyle(animCfg: any, baseColor: string): { animation: string } | null {
  if (!animCfg || typeof animCfg !== 'object') return null;
  const name = animCfg.animationName || 'pulse';
  const dur = animCfg.duration || 2000;
  const keymap: Record<string, string> = {
    bounce: 'tv-ready-jump',
    spin: 'tv-ready-spin',
    glow: 'tv-ready-pulse',
    pulse: 'tv-ready-pulse',
  };
  const kf = keymap[name] || 'tv-ready-pulse';
  return { animation: `${kf} ${dur}ms ease-in-out infinite` };
}

/** Глобальный CSS ТВ: кейфреймы всех анимаций и фоновых эффектов */
export const TV_GLOBAL_CSS = `
@keyframes tv-in-fall { 0% { transform: translateY(-90vh) scale(1.2); opacity: 0; } 55% { opacity: 1; } 75% { transform: translateY(2vh) scale(0.96); } 100% { transform: translateY(0) scale(1); opacity: 1; } }
@keyframes tv-in-horse { 0% { transform: translateX(120vw) skewX(-18deg); opacity: 0; } 30% { opacity: 1; } 75% { transform: translateX(-3vw) skewX(6deg); } 100% { transform: translateX(0) skewX(0); opacity: 1; } }
@keyframes tv-in-rise { 0% { transform: translateY(70px); opacity: 0; filter: blur(14px); } 60% { filter: blur(2px); opacity: 0.9; } 100% { transform: translateY(0); opacity: 1; filter: blur(0); } }
@keyframes tv-in-flip { 0% { transform: rotateY(180deg) scale(0.6); opacity: 0; } 60% { transform: rotateY(-30deg) scale(1.08); opacity: 1; } 100% { transform: rotateY(0) scale(1); opacity: 1; } }
@keyframes tv-in-walk { 0% { transform: translateX(-90px); opacity: 0; } 35% { opacity: 1; } 100% { transform: translateX(0); opacity: 1; } }
@keyframes tv-in-zoom { 0% { transform: scale(2.6); opacity: 0; } 55% { transform: scale(0.92); opacity: 1; } 100% { transform: scale(1); opacity: 1; } }
@keyframes tv-in-spiral { 0% { transform: rotate(-540deg) translateX(46vw) scale(0.4); opacity: 0; } 50% { opacity: 1; } 100% { transform: rotate(0) translateX(0) scale(1); opacity: 1; } }
@keyframes tv-in-drop { 0% { transform: translateY(-60vh); opacity: 0; } 40% { transform: translateY(0); opacity: 1; } 55% { transform: translateY(-9vh); } 72% { transform: translateY(0); } 84% { transform: translateY(-3vh); } 100% { transform: translateY(0); opacity: 1; } }
@keyframes tv-in-slide { 0% { transform: translateX(-110vw) rotate(-8deg); opacity: 0; } 60% { transform: translateX(4vw) rotate(4deg); opacity: 1; } 100% { transform: translateX(0) rotate(0); opacity: 1; } }
@keyframes tv-in-unfold { 0% { transform: scaleY(0.05) scaleX(1.5); opacity: 0; } 55% { transform: scaleY(1.14) scaleX(0.92); opacity: 1; } 100% { transform: scaleY(1) scaleX(1); opacity: 1; } }
@keyframes tv-in-stomp { 0% { transform: translateY(-40vh) rotate(-20deg); opacity: 0; } 45% { transform: translateY(0) rotate(0); opacity: 1; } 58% { transform: scale(1.14, 0.86); } 72% { transform: scale(0.92, 1.08); } 100% { transform: scale(1); opacity: 1; } }
@keyframes tv-in-fade { 0% { opacity: 0; filter: brightness(3); } 100% { opacity: 1; filter: brightness(1); } }
@keyframes tv-ready-pulse { 0%, 100% { box-shadow: 0 0 0 1px rgba(74,222,128,0.35); } 50% { box-shadow: 0 0 0 2px rgba(74,222,128,0.6); } }
@keyframes tv-ready-spin { 0% { transform: rotate(0); } 100% { transform: rotate(360deg); } }
@keyframes tv-ready-jump { 0%, 100% { transform: translateY(0); } 40% { transform: translateY(-10px) scale(1.04); } 60% { transform: translateY(-6px); } }
@keyframes tv-ready-bling { 0%, 100% { filter: brightness(1); } 50% { filter: brightness(1.25) saturate(1.15); } }
@keyframes tv-ember-rise { 0% { transform: translateY(0) translateX(0) scale(1); opacity: 0; } 12% { opacity: 0.95; } 60% { transform: translateY(-52vh) translateX(-22px) scale(0.8); } 100% { transform: translateY(-96vh) translateX(26px) scale(0.3); opacity: 0; } }
@keyframes tv-snow-fall { 0% { transform: translateY(-6vh) translateX(0); opacity: 0; } 10% { opacity: 0.85; } 100% { transform: translateY(104vh) translateX(44px); opacity: 0.25; } }
@keyframes tv-fly-wander { 0% { transform: translate(0, 0); opacity: 0; } 15% { opacity: 0.9; } 35% { transform: translate(40px, -30px); } 55% { transform: translate(-18px, -70px); opacity: 0.55; } 75% { transform: translate(30px, -110px); opacity: 0.9; } 100% { transform: translate(-8px, -160px); opacity: 0; } }
@keyframes tv-star-twinkle { 0%, 100% { opacity: 0.35; } 50% { opacity: 0.55; } }
@keyframes tv-neon-move { 0% { background-position: 0 0; } 100% { background-position: 90px 90px; } }
@keyframes tv-petal-drift { 0% { transform: translate(0, -6vh) rotate(0); opacity: 0; } 12% { opacity: 0.8; } 100% { transform: translate(-70px, 104vh) rotate(320deg); opacity: 0.15; } }
@keyframes tv-vignette-pulse { 0%, 100% { opacity: 0.4; } 50% { opacity: 0.5; } }
@keyframes tv-banner-in { 0% { transform: translateY(-46px) scale(0.86); opacity: 0; } 55% { transform: translateY(4px) scale(1.05); opacity: 1; } 100% { transform: translateY(0) scale(1); opacity: 1; } }
@keyframes tv-emote-pop { 0% { transform: scale(0.2) rotate(-14deg); opacity: 0; } 45% { transform: scale(1.22) rotate(8deg); opacity: 1; } 62% { transform: scale(0.94) rotate(-4deg); } 78% { transform: scale(1.06) rotate(2deg); } 100% { transform: scale(1) rotate(0); opacity: 1; } }
@keyframes tv-emote-float { 0%, 100% { transform: translateY(0) rotate(-3deg); } 50% { transform: translateY(-12px) rotate(4deg); } }
@keyframes tv-code-glow { 0%, 100% { text-shadow: 0 2px 10px rgba(0,0,0,0.45); } 50% { text-shadow: 0 2px 14px rgba(0,0,0,0.55); } }
@keyframes tv-title-shine { 0% { background-position: -200% 0; } 100% { background-position: 200% 0; } }
@keyframes tv-mist-drift { 0% { transform: translateX(-6%); } 50% { transform: translateX(6%); } 100% { transform: translateX(-6%); } }
@keyframes tv-float { 0%, 100% { transform: translateY(0) rotate(-1.5deg); } 50% { transform: translateY(-4px) rotate(1.5deg); } }
@keyframes tv-glow { 0%, 100% { filter: drop-shadow(0 2px 6px rgba(0,0,0,0.35)); } 50% { filter: drop-shadow(0 2px 10px rgba(0,0,0,0.45)); } }
@keyframes tv-fade { from { opacity: 0; transform: translateY(18px); } to { opacity: 1; transform: translateY(0); } }
/* Достижение: появление карточки с разворотом, вращающиеся лучи, блик по тексту */
@keyframes tv-ach-in { 0% { transform: scale(0.2) rotate(-16deg); opacity: 0; } 45% { transform: scale(1.18) rotate(6deg); opacity: 1; } 62% { transform: scale(0.94) rotate(-3deg); } 78% { transform: scale(1.06) rotate(1.5deg); } 100% { transform: scale(1) rotate(0); opacity: 1; } }
@keyframes tv-ach-out { 0% { transform: scale(1); opacity: 1; } 100% { transform: scale(0.7) translateY(-60px); opacity: 0; } }
@keyframes tv-ach-rays { 0% { transform: translate(-50%, -50%) rotate(0); } 100% { transform: translate(-50%, -50%) rotate(360deg); } }
@keyframes tv-ach-shine { 0% { background-position: -220% 0; } 100% { background-position: 220% 0; } }
@keyframes tv-ach-glow { 0%, 100% { box-shadow: 0 0 18px color-mix(in srgb, var(--ach-color) 60%, transparent), 0 18px 60px rgba(0,0,0,0.65); } 50% { box-shadow: 0 0 30px var(--ach-color), 0 18px 60px rgba(0,0,0,0.65); } }
@keyframes tv-ach-medal { 0%, 100% { transform: translateY(0) scale(1); } 50% { transform: translateY(-10px) scale(1.06); } }
/* Живые реакции-эмодзи: пузырь мягко всплывает снизу и растворяется */
@keyframes tv-react-rise { 0% { transform: translateY(0) scale(0.5); opacity: 0; } 10% { transform: translateY(-6vh) scale(1); opacity: 1; } 70% { opacity: 1; } 100% { transform: translateY(calc(-30vh + var(--react-drift, 0px))) scale(0.9); opacity: 0; } }
@keyframes tv-react-sway { 0%, 100% { margin-left: -7px; } 50% { margin-left: 7px; } }
.tv-anim { animation: tv-fade 0.7s ease-out both; }
/* Служебные кнопки ТВ (Тема / Голос / Табло): маленькие, полупрозрачные, не мешают чтению */
.tv-ctl { opacity: 0.45; transition: opacity 0.25s ease; cursor: pointer; }
.tv-ctl:hover, .tv-ctl:focus-visible { opacity: 1; }
/* Табличные цифры — таймер не «прыгает» при смене секунд */
.tv-num { font-variant-numeric: tabular-nums; }
/* Тонкие спокойные полосы прокрутки для панелей */
.tv-scroll { scrollbar-width: thin; scrollbar-color: rgba(255,255,255,0.22) transparent; }
.tv-scroll::-webkit-scrollbar { width: 6px; height: 6px; }
.tv-scroll::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.22); border-radius: 3px; }
.tv-scroll::-webkit-scrollbar-track { background: transparent; }
`;
