# Task 7 — «Танки»: аркада в реальном времени (телефон — джойстик, ТВ — экран) + гараж

## Status: DONE

## Что сделано
- `games/tanks/catalog.ts` — 6 машин (роли light/medium/heavy/td), 4 линии улучшений × 5 уровней, `effectiveStats`,
  `upgradeCost`, `powerIndex` (единый бюджет силы ≈ 55 у всех), `normalizeLoadout`.
- `games/tanks/engine.ts` — детерминированная симуляция: `createTanksState`, `setInput`, `advance` (фиксированный шаг
  1/20 с, MAX_DT 0,25), `standings`. Нет DOM/времени системы/случайности без seed.
- `games/tanks/index.ts` — GameModule: `realtime {tickHz: 20, inputHz: 30}`, `loadouts: 'tanks'`, `validateStart`
  (команды — чётное число), `onInput` (только сохранить намерение), `onTick`, `getPublicView` (ТВ), `getPrivateView`
  (свой танк + компактная таблица), `getResults` (места по убийствам → урон → смерти; команды).
- Контракт `shared/src/index.ts`: добавлены `validateStart?`, `realtime?`, `onInput?`, `loadouts?`.
- Сервер: `handleGameInput` (лимит inputHz/с на игрока, без рассылки), `tickRealtimeMatches` (50 мс, пауза
  замораживает), `registerLoadoutProvider('tanks', …)` → `options.__loadouts/__catalog` в `createState`;
  `server/src/tanks/garage.ts` — таблицы `tank_garage`, `tank_upgrades`, `tank_selected`; каталог с правками
  (`system_settings.tanks.catalog`); роуты `/api/tanks/*` (каталог публичный, гараж/покупки с requireAuth),
  `/api/admin/tanks/*` (конфиг, сброс, выдача, сброс улучшений). Покупки — через `debit` (reason tank_buy/tank_upgrade).
- ТВ: `clients/tv/src/Tanks.tsx` (Canvas 60 к/с, интерполяция снимков 20 Гц, эффекты, HUD, WebAudio),
  `tanksFeed.ts` (хранилище снимков), `tanksMock.ts` (`/tv/#tanks-mock`). App кладёт `game:public`/`game:event`
  танков в ленту без setState.
- Телефон: `clients/play/src/Tanks.tsx` — `TanksPhone` (два джойстика, HUD, мини-карта, вибрация), `TanksLobbyCard`,
  `TanksGarageScreen`; `tanksFeed.ts`; `tanksMock.tsx` (`/play/#tanks-mock`). Вход — `socket.emit('game:input', {input})` 20 Гц.
- Админка: вкладка «Танки» (каталог, цены, вкл/выкл, статы, индекс силы, выдача, сброс улучшений);
  `components/TanksSettings.tsx` — настройки комнаты при создании и в лобби.
- Тесты: `scripts/test-tanks.mts` (81), `scripts/test-tanks-server.mts` (46), сквозной `scripts/qa-tanks-e2e.mjs`.

## Контракт
- Вход игрока: `game:input { input: { move: {x,y}, aim: number|null, fire: boolean } }` → `onInput`; без ack, без рассылки.
- Сервер → клиенты 20 Гц: `game:public` (арена, игроки без input, снаряды, бонусы, лента, время) и `game:private`
  (`you`, `tank` с `respawnIn/reload/reloadTotal`, `board[]`). События: countdown, start, fire, hit, kill, shellLost,
  respawn, powerup:spawn, powerup:pick, finish.
- `validateStart` вызывается в `startMatch` до `createState`; текст ошибки → 422.
- Модуль с `loadouts` получает в `options.__loadouts` (userId → Loadout) и `options.__catalog` (TankDef[]) от провайдера.
- `createState` удаляет служебные поля перед mergeSettings.

## Gotchas
- `advance()` ограничивает один вызов 0,25 с — в тестах гнать шагами по STEP.
- Вход «стареет» через 1 с (INPUT_STALE_S) — танк останавливается, если телефон молчит.
- Shell спавнится на кончике ствола; стрельба снимает щит возрождения.
- Фланги карт: карта 0 «Крепость», 1 «Ущелье», 2 «Площадь»; точки спавна FFA — по периметру, команды — слева/справа.
- В e2e боты должны использовать `transports: ['polling','websocket']` с cookie в extraHeaders — иначе сокет
  не авторизуется и `getUserActiveRoom` пуст.

## Verification
- `pnpm typecheck`, `pnpm build` — все пакеты; `pnpm test` — 580 + 81 + 46 проверок, 0 провалов.
- `node scripts/qa-tanks-e2e.mjs` — гараж через API (недостаточно средств, покупка, повтор, улучшение), комната,
  команды с нечётным числом отклонены, матч с двумя телефонами и ТВ, боты, итоги, гараж на телефоне, вкладка админки;
  ошибок в консоли нет. Скриншоты в data/shots/tanks.
