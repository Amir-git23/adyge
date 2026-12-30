# Task 4 — Турнирный эфир на ТВ, конструктор турниров, тема для шахмат, живой список на телефоне

Статус: сделано (в `main`). Этот файл — контракт между частями. Если меняешь форму данных — меняй и этот файл.

## 1. Сервер

### `GET /api/tv/tournament` (публичный, как `/api/tv/active` и `/api/tv/live-board`)
```ts
{ tournament: TournamentDetails | null, boards: { tournamentId, roundNumber, boards[] } | null }
```
- Турнир выбирает сервер: идущий (`active`), иначе набирающий (`draft`), иначе завершённый не позже
  10 минут назад — чтобы на ТВ осталась церемония награждения. Несколько активных — свежий по `started_at`.
- `tournament` — тот же объект, что `GET /api/admin/tournaments/:id` (`getTournamentDetails()` без viewerId):
  `participants`, `rounds[].tables[]`, `bracket`, `settings`, `autoAdvance`.
- `boards` — только для `active` (иначе `null`), форма как у события `tournament:boards`.
- Обновления в реальном времени ТВ получает глобальным событием `tournament:update` (перезаходит за
  `GET /api/tv/tournament`) и `tournament:boards` (подписка `tv:tournament { tournamentId }`).

### `tournament:boards` — дополнение
- `boards[] += players: Array<{ userId, nickname }>` — все игроки стола (у «аула» за столом 5–50 человек;
  `white`/`black` остаются для двухместных игр).

### Рассылка `tournament:update` — теперь и при изменении состава
Раньше событие уходило только на старте/турах/результатах, из-за чего список на телефоне не обновлялся
при создании турнира. Теперь `broadcastTournamentUpdate(id)` вызывается также в:
- `POST /api/admin/tournaments` (создание), `PATCH /api/admin/tournaments/:id`;
- `POST/DELETE /api/admin/tournaments/:id/participants[/:userId]`;
- `POST /api/tournaments/:id/join` и `/leave` (телефон).
Событие глобальное (`io.emit`), payload `{ tournament: TournamentDetails }`.

## 2. ТВ (`clients/tv/src/Tournament.tsx`)
- `TournamentBroadcast({ tournament, boards, sideW, playUrl, onSelectRoom, onClose })`.
- Режим показа — `adyge_tv_tournament` в localStorage: `auto` (эфир, когда нет активной комнаты) ·
  `on` (всегда поверх комнаты) · `off`. Кнопка «🏆 Турнир» циклит их; «Обычный экран» ставит `off`.
- Подписка на доски одна на всё приложение (`wantBoardsTournamentId` в `App.tsx`): эфир или шахматный
  обзор — иначе два места по очереди выходили бы из socket-комнаты `tournament:<id>`.
- Главная доска (шахматы): `pickTense()` — шах, затем минимум времени; автопереключение раз в 12 с,
  клик по доске закрепляет на 45 с (`pinnedUntilRef`).
- Заставка «Тур N» показывается при смене тура или если текущий тур начался < 90 с назад (перезагрузка
  ТВ посреди тура её не показывает). Озвучка: пары тура, новые результаты, чемпион (`speak`).
- Для «аула» при одном столе под карточкой выводится `public.log` (последние 6 фраз ведущего).
- Из `Chess.tsx` экспортированы для эфира: `v`, `FONT_DISPLAY`, `FONT_BODY`, `MiniBoard`, `Badge`,
  `HeaderButton`, `scoreTextOf`, `BoardPlayerRow`, `useMeasure`, `formatClock`, `clocksAt`, `useServerNow`.

## 3. Админка
- `components/TournamentWizard.tsx` — конструктор нового турнира; в сервер уходит прежний запрос
  `POST /api/admin/tournaments { name, gameModuleId, roundsPlanned (1..20 всегда), format, settings? }`.
- Тема (`cosmetic_theme`): `previewConfig.board = { light, dark }` (hex). В `itemForms.ts`:
  `BOARD_DEFAULTS`, `BOARD_PRESETS`, `boardOf(cfg)`. Превью (`PhonePreview`) имеет `view: 'home' | 'chess'`.

## 4. Телефон (`clients/play`)
- `buildTheme()` отдаёт `theme.board` и задаёт CSS-переменные `--ch-light` / `--ch-dark` на корневом
  элементе; доска в `Chess.tsx` читает их (`var(--ch-light, #f0d9b5)`), подписи координат — через `color-mix`.
- Живой список: `App.tsx` слушает `tournament:update` основным сокетом → `tournaments` (список),
  `tournamentsUnread` (счётчик новых, пока вкладка турниров закрыта), тост «🏆 Новый турнир …».
  Список грузится один раз после любого входа (`useEffect` по `user`). `HomeTab` показывает плашку
  турнира; `TournamentScreen` получает `liveList`, `refreshKey`, `onSeen` и сам подписывается на
  `tournament:update` всегда (не только при открытой карточке).
- Исправление: в `ChessPhone` хук `useMemo` (пары ходов) стоял после раннего `return` (скелетон) —
  при старте партии экран падал («Rendered more hooks»). Хук перенесён выше.

## 5. Тесты
`scripts/test-tournaments.mts`, секция 14: `/api/tv/tournament`, `boards[].players`, рассылка
`tournament:update` при создании / записи / добавлении / удалении / выходе (228 проверок всего).

## 6. QA-скрипты
- `scripts/chess-qa-driver.mts --tournament` — живой шахматный турнир на вылет (4 игрока).
- `scripts/aul-qa-driver.mts` — живой турнир «Тайна горного аула» (регистрирует игроков, создаёт
  и стартует турнир, подтверждает карты, делает ночные действия) — для скриншотов эфира.
