# Task 5 — Шашки (русские): контракт между частями

Статус: сделано. Шашки повторяют шахматный контракт (`agent-ctx/3-chess-contract.md`) — те же
ключи настроек, часов, ничьей, сдачи, Армагеддона и турнирной интеграции. Отличия перечислены
здесь; всё, чего здесь нет, как в шахматах. Этот файл — единый источник правды по форме данных.

## 1. Модуль игры `games/checkers`

- `id: 'checkers'`, `name: 'Шашки'`, `minPlayers: 2`, `maxPlayers: 2`, `version: '1.0.0'`.
- Файлы: `games/checkers/engine.ts` (чистые правила, без зависимостей и I/O),
  `games/checkers/index.ts` (GameModule: часы, действия, вьюхи, события),
  `scripts/test-checkers.mts` (31 проверка, `pnpm test:checkers`).
- Правила русских шашек: 12 шашек на тёмных полях, белые первыми; простая шашка ходит вперёд,
  бьёт вперёд и назад; дамка «летающая» (ход и взятие на любое расстояние, посадка на любое пустое
  поле за жертвой); взятие обязательно + правило большинства (бить максимум); одну шашку нельзя бить
  дважды за ход; простая шашка, попавшая на последний ряд в середине взятия, продолжает бой как
  простая и становится дамкой только если закончила ход на последнем ряду; победа — у соперника нет
  шашек или ходов; ничья: по соглашению, троекратное повторение (по заявлению), пятикратное
  (автоматически), 15 ходов подряд дамками без взятия и движения простых (автоматически,
  `QUIET_KING_PLIES_DRAW = 30` полуходов); флаг → поражение.

### Settings комнаты/турнира (`room.settings`)
| ключ | тип | по умолчанию | смысл |
|---|---|---|---|
| `baseMinutes` | number | 10 | время на партию, минуты. `0` — без часов |
| `incrementSeconds` | number | 5 | добавка Фишера после каждого хода |
| `whiteUserId` | number \| null | null | кто играет белыми; null — случайно |
| `tiebreak` | boolean | false | Армагеддон: ничья в партии = победа чёрных |
| `armageddon` | `{ whiteMinutes, blackMinutes }` | `{3, 2}` | время в Армагеддоне (без добавки) |
| `tournamentId`, `roundNumber`, `tableNumber` | number | — | ставит менеджер турниров |

Варианта «960» у шашек нет; ключ `variant` в настройках игнорируется. Админка использует ту же
форму (`ChessSettingsFields` с `game="checkers"`) и скрывает выбор расстановки.

### Действия (`game:action`)
| action | data | кто |
|---|---|---|
| `move` | `{ from: 0..63, to: 0..63, path?: number[] }` | игрок, чей ход. `path` обязателен, если у пары from/to несколько маршрутов взятия одинаковой длины — иначе `error` «Уточните путь взятия» |
| `offer_draw` | `{}` | любой из двух, пока партия идёт |
| `accept_draw` / `decline_draw` | `{}` | тот, кому предложили |
| `claim_draw` | `{ type: 'threefold' }` | игрок, чей ход |
| `resign` | `{}` | любой из двух |

Клетки: индекс `rank*8 + file`, `a1 = 0`, `h1 = 7`, `a8 = 56`, `h8 = 63` (как в шахматах).
Игра идёт по тёмным полям `(file + rank) % 2 === 0` (a1 — тёмное).
Шашки: `'w'` — белая простая, `'W'` — белая дамка, `'b'` — чёрная простая, `'B'` — чёрная дамка,
`null` — пусто. **Внимание:** буквы `b`/`B` совпадают с шахматным слоном — игру определяет поле
`game` публичного состояния (`'chess'` | `'checkers'`), а не символ фигуры.

Ошибки хода (событие `error`, только отправителю): `Сейчас не ваш ход`, `Недопустимый ход`,
`Взятие обязательно — побейте шашку соперника`, `Нужно побить больше шашек — выберите взятие
наибольшей длины`, `Уточните путь взятия`.

### `getPublicView(state)` — вся комната (ТВ + оба телефона)
```ts
{
  game: 'checkers',
  variant: 'russian',
  board: ('w' | 'W' | 'b' | 'B' | null)[64],
  turn: 'w' | 'b',
  players: Array<{ userId: number; nickname: string; color: 'w' | 'b' }>,
  white: { userId: number; nickname: string } | null,
  black: { userId: number; nickname: string } | null,
  clocks: { w: number; b: number } | null,   // мс; у стороны, чей ход — на момент turnStartedAt
  turnStartedAt: number | null,             // серверное время, мс
  serverNow: number,
  timeControl: { baseMinutes: number; incrementSeconds: number } | null,
  status: 'playing' | 'finished',
  result: { winner: 'w' | 'b' | 'draw'; reason: string; reasonText: string } | null,
  lastMove: { from: number; to: number; path: number[] } | null,  // path — клетки посадки (включая to)
  mustCapture: boolean,                     // у ходящей стороны все ходы — взятия
  history: Array<{ san: string; from: number; to: number; color: 'w' | 'b';
                   clockAfter: number; timeSpent: number; captured: number; promotion: boolean }>,
  moveNumber: number,
  captured: { w: number; b: number },       // сколько шашек взяли белые / чёрные (числа, не списки!)
  pieces: { w: number; b: number },         // сколько шашек осталось на доске
  drawOffer: { byColor: 'w' | 'b' } | null,
  tiebreak: boolean,
  armageddon: { whiteMinutes: number; blackMinutes: number } | null,
  tournament: { id: number; roundNumber: number; tableNumber: number } | null,
  createdAt: number,
}
```
Запись хода: тихий `c3-d4`, взятие через двоеточие по клеткам посадки `f4:d6:b4`
(у дамки дальняя посадка пишется как есть: `a1:e5`).
Оставшееся время считает клиент так же, как в шахматах:
`remaining = clocks[turn] - (serverNowAtClient - turnStartedAt)`.

### `getPrivateView(state, playerId)`
```ts
{
  game: 'checkers',
  color: 'w' | 'b' | null,
  isMyTurn: boolean,
  legalMoves: Array<{ from: number; to: number; path: number[]; captured: number; capture: boolean; promotes: boolean }>,
  mustCapture: boolean,
  drawOfferFromOpponent: boolean,
  canOfferDraw: boolean,
  canClaimThreefold: boolean,
  repetitionCount: number,
  myClock: number | null, oppClock: number | null,   // мс
  serverNow: number,
  lastError: { message: string; at: number } | null,  // показывать один раз (ключ — at)
}
```

### События (`game:event`, тип + data)
- `move` `{ san, color, from, to, path, captured: number, promotion: boolean, clockAfter: {w,b} | null, moveNumber }`
- `promotion` `{ color, square }` — простая шашка стала дамкой
- `draw_offered` `{ byColor, byUserId }`, `draw_declined` `{ byColor }`
- `draw` `{ reason, reasonText }`
- `resign` `{ byColor, byUserId }`
- `timeout` `{ color, byUserId, draw: false }`
- `finished` `{ result }`
- `error` `{ message }` — неверный ход/действие (показывать только отправителю)

### Результаты матча
- Победа: `{ userId, place: 1, score: 1, stats: { color, result: 'win', reason, reasonText, moves, captured } }`
- Поражение: `{ userId, place: 2, score: 0, stats: { color, result: 'loss', reason, reasonText, moves, captured } }`
- Ничья: обоим `{ userId, place: 1, draw: true, score: 0.5, stats: { color, result: 'draw', reason, reasonText, moves, captured } }`

## 2. Турниры
`tournament: { winPoints: 1, drawPoints: 0.5, lossPoints: 0, tiebreakRematch: true, sides: true }` —
как в шахматах. Серверный менеджер турниров ничего не знает о конкретной игре: цвета, `scoreText`
«1–0», Армагеддон, Бухгольц/Бергер работают через `hasSides(mod)`. Сценарий с настоящим модулем —
`scripts/test-tournaments.mts`, блок 13б.

## 3. Клиенты
- **Телефон** (`clients/play/src/Checkers.tsx`): доска из тёмных клеток, шашки — кружки
  (у дамки корона ♛), цвета клеток — `--ch-light` / `--ch-dark` из темы игрока (как у шахмат).
  Выбор шашки → точки тихих ходов и красные кольца взятий; при `mustCapture` подсвечиваются только
  взятия; `path` из `legalMoves` уходит на сервер при взятии. Баннеры «Дамка!» и «×N!», статус
  «Ваш ход — взятие обязательно», предложение/ответ на ничью, «Заявить ничью», «Сдаться»,
  «Повернуть». Звуки — общие с шахматами (`chessSoundForEvent`). Карточка в лобби — `CheckersLobbyCard`.
- **ТВ** (`clients/tv/src/Chess.tsx`): один экран `ChessTvScreen` для обеих игр; игру определяет
  `isCheckersGame(game, room)`. Шашки рисуются `CheckersDisc` из `clients/tv/src/pieces.tsx`
  (большая доска и `MiniBoard` в обзорах). Панель игрока показывает взятые шашки кружками и «×N»,
  в шапке — плашка «⚡ Взятие обязательно», баннеры «Дамка!» и «Взято N!» (озвучиваются).
  Турнирный эфир (`Tournament.tsx`) работает для всех «дуэльных» модулей (`isDuelModule`).
- **Админка**: `isDuelModule` / `DUEL_GAME_META` в `components/ChessSettings.tsx`; комната
  (`tabs/RoomsTab.tsx`), турнир (`tabs/TournamentsTab.tsx`), конструктор (`components/TournamentWizard.tsx`,
  карточка «◉ Шашки», шаг «Партия» с памяткой правил).
- **Гайды**: `checkers_game` («Шашки на телефоне») и `checkers_rules` («Правила русских шашек (кратко)»)
  в `server/src/guides/index.ts`.

## 4. Проверка
`pnpm test:checkers` (31), `pnpm test:tournaments` (240, блок 13б — реальные шашки в сетке),
`pnpm typecheck`, `pnpm build`; CI — шаг «Сценарные тесты шашек».
