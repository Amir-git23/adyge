# Task 6 — Liquid Glass («жидкое стекло») для телефона, ТВ и админки

## Status: DONE

## What
Прозрачные стеклянные поверхности с преломлением у кромки, радужной кромкой, живой рябью,
плывущим бликом, бликом за пальцем/курсором и зерном. Настраивается из админки (профили
play / tv / admin) и per-темы игрока (`previewConfig.glass`). Выключено — поверхности темы как раньше.

## Files
- `shared/src/liquid-glass/config.ts` — `LiquidGlassConfig`, `GLASS_RANGES` (диапазоны и подписи для слайдеров),
  `GLASS_PRESETS`, `resolveGlass()` (толерантный разбор любого JSON), `detectChromium/detectMobile/resolveQuality`,
  `parseColor/luminance/glassTint`. Без DOM.
- `shared/src/liquid-glass/css.ts` — `glassVars()` → CSS-переменные (`--lg-tint`, `--lg-backdrop`, `--lg-rim`,
  `--lg-dur`…), `LIQUID_GLASS_CSS` (класс `.lg` и `::before`/`::after`, keyframes), `lensScales()`, `GLASS_GRAIN_DATA_URI`.
- `shared/src/liquid-glass/runtime.ts` — `installLiquidGlass()` (стиль + SVG `<filter id="lg-refract">` + pointer),
  `applyLiquidGlass({cfg, theme})` (переменные на корне, `data-lg` на `<html>`, фильтр, рябь, FPS-guard),
  `buildLensMap()` (SDF rounded box → R/G = вектор к центру), `registerGlassFilter(id, cfg)` (свой фильтр для предпросмотра),
  `setQualityOverride`, `readQualityCap/clearQualityCap`, `onQualityDowngrade`.
- `server/src/admin/appearance-settings.ts` — профили в `system_settings` (ключ `appearance.glass`),
  `GET /api/settings/appearance` (публично), `GET/PATCH /api/admin/settings/appearance` (requireAdmin, zod, аудит).
- `clients/admin/src/components/LiquidGlass.tsx` — `useAdminLiquidGlass(theme)`, `GlassPreview`, `adminGlassTheme`.
- `clients/admin/src/components/GlassControls.tsx` — переиспользуемые пресеты/тумблеры/слайдеры (compact — для формы темы).
- `clients/admin/src/components/GlassSettings.tsx` — секция «Жидкое стекло» в SettingsTab: вкладки профилей, живое
  применение профиля admin к панели, «Сохранить на сервере», «Отменить», «Сбросить вкладку», «Вернуть качество».
- `clients/play/src/App.tsx` — `buildTheme(ed, gameId, globalGlass)` → `theme.glass`; `applyLiquidGlass` в effect;
  профиль play читается с `/api/settings/appearance`; классом `lg` помечены ~60 поверхностей (`var(--card-bg)`), навигация — `lg lg--quiet`.
- `clients/tv/src/App.tsx` — `theme.fx.glass` поверх профиля tv; панели `CARD_STYLE`/`CARD`/`cardStyle()` помечены `lg`;
  плитки игроков и доски — `lg lg--soft`. Готовность игрока = зелёный `--lg-ambient`.
- `clients/admin/src/styles/shell.css` — живой фон оболочки (`.shell::before`), `.content` прозрачен при стекле;
  topbar и рейки — `lg lg--soft`.
- `scripts/test-liquid-glass.mts` (`pnpm test:glass`, 68 проверок), `scripts/qa-glass-shots.mjs` (скриншоты on/off/crystal).

## Contract gotchas
- Класс `.lg` перекрывает инлайн `background` через `!important` — помечайте только элементы, у которых фон = поверхность
  (`var(--card-bg)`, `var(--surface)`, `var(--tv-card)`). Элементы с особым фоном (градиент, фото, выбор) не помечать.
- Правила стекла действуют только при `[data-lg="on"]` на предке. Предпросмотры ставят `data-lg` на своём корне.
- `backdrop-filter: url(#filter)` работает только в Chromium; на телефонах качество «среднее» (без линзы) — не добавляйте
  `url()` в переменные для play.
- Пресет в PATCH применяется к текущему профилю, затем накладываются остальные поля патча (иначе старые значения «перекрыли» бы пресет).
- Решает только `glass.enabled`. Флаг `effects.glassmorphism` — справочный (у всех старых тем он false).
- FPS-guard: < 30 fps три окна по 2 с → шаг вниз (high→medium→low), только на сессию (не в localStorage).

## Verification
- `pnpm typecheck`, `pnpm build` — все пакеты. `pnpm test` — 580+ проверок, 0 провалов (включая 68 `test:glass`).
- `node scripts/qa-glass-shots.mjs` — телефон (390×844), ТВ (1920×1080), админка (1440×900, день/вечер), on/off/crystal;
  ошибок в консоли нет. A/B на сетке: линии изгибаются у кромки только на `high`. Блик движется (96 % пикселей панели
  за 4 с), `--lg-glare-a` 0.3 при движении курсора → 0 через 0.9 с, `feTurbulence.baseFrequency` меняется.
