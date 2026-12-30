# Task 3 — Шахматы + доработка турниров: контракт между частями

Статус: в работе (ветка `feature/chess-tournaments`). Этот файл — единый источник правды
по форме данных. Если меняешь контракт — меняй и этот файл.

## 1. Модуль игры `games/chess`

- `id: 'chess'`, `name: 'Шахматы'`, `minPlayers: 2`, `maxPlayers: 2`.
- Файлы: `games/chess/engine.ts` (чистые правила, без зависимостей, без I/O),
  `games/chess/index.ts` (GameModule: часы, действия, вьюхи, события).
- Правила — по Законам ФИДЕ (ред. 01.01.2023): все ходы фигур, рокировка (в т.ч. правила
  Chess960 — «король берёт свою ладью»), взятие на проходе, превращение (выбор фигуры
  обязателен), шах/мат/пат, ничьи: троекратное повторение (по заявлению), 50 ходов
  (по заявлению), мёртвая позиция, по соглашению; авто-ничья при пятикратном повторении
  и 75 ходах; флаг → поражение, но ничья, если у соперника нет материала для мата (ФИДЕ 6.9).

### Settings комнаты/турнира (`room.settings`)
| ключ | тип | по умолчанию | смысл |
|---|---|---|---|
| `baseMinutes` | number | 10 | время на партию, минуты. `0` — без часов (товарищеская) |
| `incrementSeconds` | number | 5 | добавка после каждого хода (Фишер) |
| `variant` | `'standard' \| '960'` | `'standard'` | Chess960 (ФИДЕ, приложение) |
| `whiteUserId` | number \| null | null | кто играет белым; null — случайно |
| `tiebreak` | boolean | false | Армагеддон-тай-брейк: ничья в партии = победа чёрных |
| `armageddon` | `{ whiteMinutes, blackMinutes }` | `{3, 2}` | время в Армагеддоне (без добавки) |
| `tournamentId`, `roundNumber`, `tableNumber` | number | — | ставит менеджер турниров |

### Действия (`game:action`)
| action | data | кто |
|---|---|---|
| `move` | `{ from: 0..63, to: 0..63, promotion?: 'q'\|'r'\|'b'\|'n' }` | игрок, чей ход |
| `offer_draw` | `{}` | любой из двух, пока партия идёт |
| `accept_draw` / `decline_draw` | `{}` | тот, кому предложили |
| `claim_draw` | `{ type: 'threefold' \| 'fifty' }` | игрок, чей ход (ход не обязан быть сделан) |
| `resign` | `{}` | любой из двух |

Клетки: индекс `rank*8 + file`, `a1 = 0`, `h1 = 7`, `a8 = 56`, `h8 = 63`.
Фигуры: буквы `P N B R Q K` — белые, `p n b r q k` — чёрные, `null` — пусто.
Предложение ничьей действует, пока соперник не сделает ход (ход = отказ).

### `getPublicView(state)` — вся комната (ТВ + оба телефона)
```ts
{
  game: 'chess',
  variant: 'standard' | '960',
  startFen: string | null,            // 960: стартовая позиция FEN; standard — null
  board: (string | null)[64],
  turn: 'w' | 'b',
  players: Array<{ userId: number; nickname: string; color: 'w' | 'b' }>,
  white: { userId: number; nickname: string },
  black: { userId: number; nickname: string },
  clocks: { w: number; b: number } | null,   // мс; у стороны, чей ход — на момент turnStartedAt
  turnStartedAt: number | null,             // мс, серверное время
  serverNow: number,                        // мс, серверное время
  timeControl: { baseMinutes: number; incrementSeconds: number } | null,
  status: 'playing' | 'finished',
  result: { winner: 'w' | 'b' | 'draw'; reason: string; reasonText: string } | null,
  lastMove: { from: number; to: number } | null,
  check: boolean,                           // сторона, которой ходить, под шахом
  checkSquare: number | null,
  history: Array<{ san: string; from: number; to: number; color: 'w' | 'b';
                   clockAfter: number; timeSpent: number }>,  // clockAfter/timeSpent — мс или 0
  moveNumber: number,                       // номер хода, который будет сделан
  captured: { w: string[]; b: string[] },   // что побила белая / чёрная сторона
  material: { w: number; b: number },       // материал в пешках
  drawOffer: { byColor: 'w' | 'b' } | null,
  tiebreak: boolean,
  armageddon: { whiteMinutes: number; blackMinutes: number } | null,
  tournament: { id: number; roundNumber: number; tableNumber: number } | null,
  createdAt: number,
}
```
Оставшееся время считает клиент: `remaining = clocks[turn] - (serverNowAtClient - turnStartedAt)`,
где `serverNowAtClient = Date.now() + (serverNow - Date.now() при получении)`.

### `getPrivateView(state, playerId)`
```ts
{
  game: 'chess',
  color: 'w' | 'b' | null,
  isMyTurn: boolean,
  legalMoves: Array<{ from: number; to: number; promotions?: Array<'q'|'r'|'b'|'n'>; capture: boolean }>,
  drawOfferFromOpponent: boolean,
  canOfferDraw: boolean,
  canClaimThreefold: boolean,
  canClaimFifty: boolean,
  repetitionCount: number,
  myClock: number | null, oppClock: number | null,   // мс
  serverNow: number,
  lastError: { message: string; at: number } | null,  // показывать один раз (ключ — at)
}
```

### События (`game:event`, тип + data)
- `move` `{ san, color, from, to, piece, captured, promotion, castle, ep, check, clockAfter: {w,b}, moveNumber }`
- `check` `{ color }` — король цвета `color` под шахом
- `draw_offered` `{ byColor, byUserId }`, `draw_declined` `{ byColor }`
- `draw` `{ reason, reasonText }`
- `resign` `{ byColor, byUserId }`
- `timeout` `{ color, byUserId, draw: boolean }`
- `finished` `{ result }`
- `error` `{ message }` — неверный ход/действие (показывать только отправителю)

### Результаты матча
- Победа: `{ userId, place: 1, score: 1, stats: { color, result: 'win', reason, moves } }`
- Поражение: `{ userId, place: 2, score: 0, stats: { color, result: 'loss', reason, moves } }`
- Ничья: обоим `{ userId, place: 1, draw: true, score: 0.5, stats: { color, result: 'draw', reason, moves } }`

## 2. Общие типы (`shared/src/index.ts`)
- `MatchResult.draw?: boolean` — ничья (обоим участникам `place: 1`).
- `GameModule.tournament?: { winPoints: number; drawPoints: number; lossPoints: number;
  tiebreakRematch?: boolean; sides?: boolean }` — очки в турнире и поведение при ничьей.
  Шахматы: `{ winPoints: 1, drawPoints: 0.5, lossPoints: 0, tiebreakRematch: true, sides: true }`.
  Модули без `tournament` работают как раньше (3/2/1/0 по месту).

## 3. Турниры — сервер (`server/src/tournaments`)
- Ничья в двухместном столе: обоим `place = 1`, очки `drawPoints`; `wins`/`losses` без изменений,
  `draws += 1` (новая колонка `tournament_participants.draws`).
- Сетка на вылет (`single_elim`): посев по рейтингу, размер сетки — степень двойки, байи топ-сеяным,
  победители соседних пар встречаются в следующем туре. Структура отдаётся в `getTournamentDetails().bracket`.
- Ничья в сетке при `tiebreakRematch`: тот же стол, новая комната с `tiebreak: true` и сменой цвета
  (Армагеддон), `tournament_tables.rematch_count += 1`. Без `tiebreakRematch` — ничья засчитывается,
  выбывания нет.
- Швейцарка: пары внутри групп по очкам, без повторов, цвет для `sides`-модулей чередуется
  (не три раза подряд, баланс белых/чёрных), бай — нижнему в таблице, у кого его ещё не было.
- Тай-брейки: Бухгольц и Бергер для каждого участника (`tiebreaks: { buchholz, berger }`),
  итоговый порядок: очки → Бухгольц → Бергер → победы.
- Автопересадка: после создания столов игроки сразу попадают в socket-комнату нового матча
  и получают `room:state` + `game:public` + `game:private` (в `startMatch`).
- `settings.autoAdvance` (default `true`): если `false` — следующий тур только по кнопке
  администратора (`POST /api/admin/tournaments/:id/advance`).
- Судейское решение: `POST /api/admin/tournaments/:id/tables/:tableId/result { winnerUserId?: number, draw?: boolean }`.
- ТВ-обзор турнира: socket `tv:tournament { tournamentId | null }` → событие `tournament:boards`
  `{ tournamentId, roundNumber, boards: Array<{ roomId, tableNumber, status, tiebreak,
  white: {userId, nickname}|null, black: {userId, nickname}|null, public: ChessPublicView|null }> }`
  при каждом обновлении любой доски этого тура.

## 4. Клиенты
- Телефон: `clients/play/src/Chess.tsx`, подключение в `App.tsx` (`room.gameModuleId === 'chess'`).
- ТВ: `clients/tv/src/Chess.tsx`, подключение в `App.tsx`; обзор всех досок турнира.
- Админка: панель настроек шахмат в `RoomsTab.tsx`, настройки/сетка/судейство в `TournamentsTab.tsx`.

## 5. Турниры — дополнения к `getTournamentDetails()` (читают телефон, ТВ, админка)
```ts
participants[] += {
  draws: number, byes: number,
  tiebreaks: { buchholz: number; berger: number },
  whiteCount: number; blackCount: number,   // для sides-модулей (шахматы), иначе 0
}
rounds[].tables[] += {
  tiebreak: boolean,          // текущая партия стола — тай-брейк (Армагеддон)
  rematchCount: number,
  whiteUserId: number | null, // для sides-модулей
  scoreText: string | null,   // '1–0' | '0–1' | '½–½' (двухместные стороны), иначе null
  players[] += { side: 'w' | 'b' | null; draw: boolean }
}
top-level += {
  autoAdvance: boolean,
  bracket: null | {
    size: number,
    seeds: Array<{ userId: number; seed: number }>,
    matches: Array<{ roundNumber: number; tableNumber: number; tableId: number;
                     players: [number | null, number | null]; winnerUserId: number | null;
                     scoreText: string | null }>,
  },
}
myMatch += { tiebreak: boolean; whiteUserId: number | null }
```
Формат чисел: очки могут быть дробными (`0.5`, `1.5`) — показывать без хвоста (1, 1.5, 2).

## 6. Заметки по реализации модуля `games/chess` (дополнение к контракту)
- Рокировка в обоих вариантах: `from` — клетка короля, `to` — клетка, куда встаёт король (g1/c1/g8/c8);
  в событии `move` и в `legalMoves` есть `castle: 'K' | 'Q'` (у `legalMoves` — необязательное поле). В Chess960 `to`
  может совпадать с клеткой своей ладьи («король берёт ладью») и даже с `from` (король уже на c/g — ходит только ладья).
  Модуль также принимает запись «король берёт ладью» (`to` = клетка ладьи) — в событиях всегда каноническая запись.
- Дополнительно к контракту есть событие `checkmate { color }` (после `check`, перед `finished`); `draw_declined.byColor` —
  цвет отказавшегося (сходившего или нажавшего «отклонить»).
- Армагеддон: события `draw` не бывает; `timeout.draw = false` даже если у соперника нет материала (итог — победа чёрных,
  `reason: 'armageddon'`); `timeControl.baseMinutes` = `armageddon.whiteMinutes`.
- Без часов (`baseMinutes = 0`): `clockAfter` в событии `move` равно `null`, в `history` — `0`. `stats.moves` — число полных
  ходов (пар белые+чёрные), `moveNumber` — номер хода, который будет сделан.
- `lastError` хранит только последнюю ошибку, `at` уникален для каждой ошибки. Сервер сейчас рассылает `error` всей комнате —
  показывать текст следует по `game:private.lastError` (видит только провинившийся).
- `createState(…, { startFen })` — служебная опция для тестов. `startPosition960()` без аргумента использует `Math.random`;
  модуль передаёт `crypto.randomInt(960)`; нумерация Шарнагля, 518 — классическая расстановка.
- Perft: FEN позиции 6 в задании содержал перепутанные цвета слонов на g4/g5; каноническая запись
  (`…2b1p1B1/2B1P1b1…`) даёт 3 894 594, запись из задания — 3 812 850 (подтверждено chess.js); в тесте есть обе.

## Phone chess notes (телефон, `clients/play`)
Статус: сделано (ветка `feature/chess-tournaments`).

- **Экран партии** — `clients/play/src/Chess.tsx`, компонент `ChessPhone`.
  Подключён в `App.tsx` → `GameScreen` при `room.gameModuleId === 'chess'`.
- **Доска приходит из публичного состояния.** В `game:private` нет ни доски, ни истории, ни часов —
  они в `game:public`. Телефон раньше слушал только `game:private`; теперь `App.tsx` слушает и
  `game:public` (state `gamePublic`) и передаёт его в `ChessPhone` дополнительным пропом `pub`.
  Итоговые пропы: `{ room, priv, myUserId, onAction, lastEvent, pub }` — единственное отклонение от ТЗ.
- **`lastEvent`** — объект события `game:event` с добавленным полем `_seq` (счётчик в `App.tsx`),
  чтобы два одинаковых подряд события (например, два `check`) различались. События копируются
  (`{ ...ev, _seq }`), поэтому сравнивать их по ссылке с исходным сокетным объектом нельзя.
- **Звуки** — синтез Web Audio в `Chess.tsx` (`chessSoundForEvent`). Контекст создаётся только после
  первого касания экрана (требование браузеров), поэтому самый первый ход соперника может пройти
  беззвучно. `App.tsx` вызывает `chessSoundForEvent` прямо в обработчике `game:event` — вслед за
  последним событием приходит `game:finished`, и экран шахмат закрывается раньше, чем успевает
  отреагировать (финальный аккорд иначе терялся бы). Функция идемпотентна для одного объекта события,
  поэтому двойного звучания нет.
- **Ошибки**: тост показывается по событию `error` и по `priv.lastError` (один раз по ключу `at`);
  повторы одного текста в пределах 1,5 с подавляются, чтобы не показывать три тоста подряд
  (ответ на действие + событие + lastError). Тост видят оба игрока — как и оговорено, это безвредно.
- **Часы**: `remaining = clocks[turn] − (serverNowAtClient − turnStartedAt)`, пересинхронизация на
  каждом новом `serverNow`, тик 200 мс. `clocks === null` → «Без часов». Под 20 с — десятые (`0:05.4`)
  и красная пульсация. При `status === 'finished'` время не вычитается.
- **Ориентация доски**: мой цвет внизу; у наблюдателя (`priv.color === null`) — белые внизу.
  «Повернуть» — принудительно, сбрасывается при смене цвета.
- **Анимация хода**: скольжение фигуры с клетки `from` (CSS `transform`, 180 мс, смещение в процентах
  от клетки — без замеров). При рокировке анимируется и ладья (определяется по королю, сместившемуся
  на два поля по горизонтали).
- **Экран итогов** (`FinishedScreen`): при `draw` у результата (или совпадении первого места у двух
  игроков) — заголовок «Ничья», вместо `#1` — «Ничья»; для шахмат показывается `stats.reasonText`
  и цвет фигур игрока. «Реванш» сохранён.
- **Лобби**: `ChessLobbyCard` (`Chess.tsx`) — «Шахматы», контроль времени (`baseMinutes+incrementSeconds`
  или «Без часов»), вариант, игроки; если `settings.whiteUserId` задан — цвета сразу, иначе
  «Белые / чёрные определятся при старте».
- **Формат очков**: `fmtPoints` / `fmtPointsLabel` в `screens/ui.tsx` — `2` → «2», `1.5` → «1½»,
  `0.5` → «½» (без хвоста нулей). Применён в таблице турниров, карточке «после матча», хронике и профиле.
  `GAME_LABELS` дополнен `chess: 'Шахматы'`.
- **Экран турниров** (`screens/TournamentScreen.tsx`): таблица с колонками О / Н / П (Н — если у
  участников есть поле `draws`), «Бхц»/«Брг» при наличии `tiebreaks` (до двух знаков: `4,25`),
  счётчики цветов ⬜/⬛ при `whiteCount + blackCount > 0`, «бай» при `byes > 0`; сортировка
  очки → Бухгольц → Бергер → победы. Столы: `scoreText`, «⚔ Тай-брейк», «повтор N», цвета игроков
  (`players[].side` или `whiteUserId`). Сетка: при `tournament.bracket` — посев по `roundNumber`
  (сеяные номера, победитель подсвечен, бай — «Бай», неопределившийся соперник — «Ожидает соперника»);
  иначе прежняя раскладка. «Мой следующий матч»: «Тай-брейк», «Вы играете белыми/чёрными»,
  кнопка «За доску →» → `room:join` с кодом стола **через основной сокет приложения** (проп
  `onJoinRoom`; локальный сокет экрана не годится — `game:public` приходит только в socket-комнату).
  Новый проп `initialSelected` — открыть турнир сразу. `tournament:update` сохранён.
- **Дев-макеты** (только `import.meta.env.DEV`, в сборку не попадают — проверено):
  `clients/play/src/chessMock.tsx` — `#chess-mock` (доска, 8 сценариев; кнопка «Реальный модуль» показывает снимок настоящего `games/chess` из `window.__chessReal`), `#tournament-mock` и `#lobby-mock`
  (турнир с заглушкой `/api/tournaments`). URL: `http://localhost:5174/play/#chess-mock`.
- **Контрактные вопросы**: (1) в приватном виде нет `lastMove`/хода соперника — телефон берёт их из
  `game:public`, это работает, но требует, чтобы сервер слал `game:public` обоим телефонам (сейчас шлёт
  в `room:<id>` — ок). (2) Событие `error` рассылается всей комнате — телефон показывает его всем.

## TV/Admin chess notes (ТВ `clients/tv`, админка `clients/admin`)

- **ТВ-экран**: `clients/tv/src/Chess.tsx` (`ChessTvScreen`), подключение в `App.tsx`:
  `room.gameModuleId === 'chess'`. Экран показывается и после конца партии: условие в `App.tsx`
  дополнено `room.gameModuleId === 'chess' && gamePublic.status === 'finished'` (у шахмат нет `winner`,
  а комната сразу получает статус `finished`). Финальный оверлей снимается только сменой комнаты
  (`room:state` с `lobby` → `gamePublic = null`) или `room:closed`.
- **События**: ТВ хранит последнее `game:event` как `{ type, data, seq }` (seq — счётчик: одинаковые
  события подряд срабатывают оба) и передаёт его в `lastEvent`. `game:public` приходит раньше
  `game:event`, поэтому слайд-анимация фигуры (250 мс) считается по разнице досок до/после в одном
  снимке (`board`, `lastMove`, длина `history`), а события дают звуки и баннеры: `move` → щелчок
  (`captured` → удар), `check` / `move.check` → «Шах!» (дедупликация 0.9 с), `checkmate` → «Мат!»,
  `draw_offered` / `resign` / `timeout` → баннер. Финал (оверлей, конфетти, звук, голос) — по переходу
  `game.status === 'finished'` (сработает и при пропущенном событии). Мат: `result.reason` =
  `checkmate` или `mate`.
- **Часы**: `remaining = clocks[turn] − (serverNowAtClient − turnStartedAt)`; смещение запоминается при
  каждом новом `game` (`serverNow − performance.now()`), тик 200 мс. `clocks: null` → «Без часов».
  Меньше 20 с → десятые и красная пульсация. В завершённой партии часы не тикают.
- **Голос и звук**: «Шах», «Мат», «Ничья» озвучиваются через `speak()` только при
  `room.settings.voiceEnabled !== false` (в публичном виде шахмат нет `settings.voiceEnabled`).
  Синтезированные звуки Web Audio отключаются тем же флагом, что и «Звуки заставки» на ТВ
  (`adyge_tv_sfx_muted`). Браузер разрешает `AudioContext` только после первого клика/нажатия на
  странице — до этого звук молчит.
- **Обзор турнира**: кнопка «Доски турнира» видна при `room.settings.tournamentId`. Открытие/закрытие
  эмитит `tv:tournament { tournamentId | null }`; клик по доске эмитит `tv:subscribe { roomId }` (сервер
  сам присылает `room:state` + `game:public`) и закрывает обзор. Обзор также закрывается (с
  `tv:tournament { tournamentId: null }`) при смене комнаты или уходе с шахматного экрана. Слушатель
  `tournament:boards` добавлен в `App.tsx`. **Поля `scoreText` в `boards[]` контракта нет** — ТВ
  выводит счёт из `public.result.winner` (`1–0` / `0–1` / `½–½`); если сервер добавит
  `boards[].scoreText` или `public.scoreText`, ТВ возьмёт их. Статусы доски: `playing` /
  `finished` / прочее = «ожидание»; `public: null` → заглушка «Партия не начата».
- **Фигуры**: обе стороны рисуются залитыми глифами Unicode (`♚♛♜♝♞♟`, у пешки `U+FE0E` против
  эмодзи-шрифта), цвет и контур задаёт ТВ — контурные `♔♕♖` на тёмном экране не читаются с дивана.
- **Админка, комната** (`RoomsTab.tsx`): при выборе модуля `chess` — карточка настроек при создании
  (`settings: { baseMinutes, incrementSeconds, variant, whiteUserId, tiebreak, armageddon }`) и
  отдельная форма в лобби вместо формы «аула»; в списке комнат — «10+5 · 960 · тай-брейк».
  Сервер заменяет `settings` целиком (`updateRoomSettings`), поэтому форма сохраняет
  `{ ...room.settings, ...форма }` и не трогает прочие ключи. Дополнительно сохраняется
  `voiceEnabled` (переключатель «Озвучка на ТВ») — по нему ТВ включает голос.
- **Админка, турниры** (`TournamentsTab.tsx`): создание для `chess` шлёт
  `settings: { …контроль, variant, armageddon, tiebreak, autoAdvance }`; «Армагеддон при ничьей в
  сетке» блокируется вне `single_elim`/`double_elim` (в таблице и швейцарке ничья даёт ½ очка).
  Детали: таблица с И, О/Н/П, очками (1.5 без хвоста), Бхц/Брг (если есть `tiebreaks`), ⬜/⬛ (для
  шахмат), байями (если есть); при `bracket` — сетка по турам (посев, байи, победители), иначе раунды
  со столами (`scoreText`, «Тай-брейк ×N», `rematchCount`, цвета). «Следующий тур» активна при
  `status === 'active' && (!autoAdvance || тур завершён)`; отсутствующий `autoAdvance` = `true`.
  «Судейское решение» на столах со статусом `playing`/`active` → модальное окно →
  `POST /api/admin/tournaments/:id/tables/:tableId/result` с `{ winnerUserId }` (цвет — по
  `whiteUserId`, запасной вариант `players[].side`) или `{ draw: true }`. Для `mountain_aul` всё
  работает как раньше (новые поля опциональны).
- **Дев-макеты** (только при `mock` в хэше страницы, без сервера; обычный путь их не использует).
  ТВ: `clients/tv/src/chessMock.ts`, `http://localhost:5173/tv/#chess-mock` (середина партии с шахом),
  `-play` / `-play-fast` (сценарий по ходам), `-mate`, `-whitewin`, `-draw`, `-lowtime`, `-tiebreak`,
  `-960`, `-overview`. Админка: `clients/admin/src/chessMock.ts`,
  `http://localhost:5175/admin/#tournaments-mock` (турнир 12 — сетка с тай-брейком, 11 — швейцарка
  с ничьими и баем, 10 — черновик «аула», 9 — завершённый), `#rooms-mock` (шахматная комната в лобби).
  В мок-режимах ТВ пропускает заставку, админка — экран входа.

## API gotchas for next agents (сервер турниров — как реализовано фактически)

- `getTournamentDetails().bracket` не `null` только для `single_elim` с модулем на 2 игроков. В `bracket.matches`
  входят и ещё не созданные матчи будущих туров — у них `tableId: null` (игроки могут быть уже известны);
  для существующих столов фильтруйте `tableId != null`. Матч `k` тура `r` питают матчи `2k−1` и `2k` тура `r−1`
  (`players[0]` — из `2k−1`); в `bracket.matches[].players` порядок слотов, а в `rounds[].tables[].players`
  для модулей со сторонами — «белые, чёрные».
- `scoreText` — с точки зрения ПЕРВОГО игрока `tables[].players` (у шахмат это белые): `'1–0'`, `'0–1'`, `'½–½'`
  (en dash); `'бай'` у стола-бая (один игрок, `roomId: null`, `status: 'finished'`); `null` у многоместных
  и ещё не доигранных столов.
- `tables[].tiebreak` = у ТЕКУЩЕЙ комнаты стола стоит `tiebreak: true` (Армагеддон); `rematchCount` считает все
  переигровки. У модуля без `tiebreakRematch` переигровка в сетке даёт `tiebreak: false, rematchCount: 1`.
- `settings.tiebreak` (так отправляет админка) — флаг УРОВНЯ ТУРНИРА: в обычные комнаты туров он не попадает.
  Менеджер сам ставит `tiebreak: true` в комнате тай-брейка, если у модуля есть `tournament.tiebreakRematch`
  и `settings.tiebreak !== false`. `settings.autoAdvance` в комнаты тоже не передаётся.
- Ничья в `single_elim` всегда даёт переигровку на том же столе (Армагеддон либо обычная), в том числе при
  судейском вердикте `draw: true` — стол сетки не может завершиться ничьёй. В `double_elim` без
  `tiebreakRematch` ничья лишь записывает очки (жизнь не теряет никто).
- Итоговый порядок для `rounds`/`swiss`: очки → победы → Бухгольц → Бергер (победы раньше Бухгольца —
  как в задаче; в п. 3 выше победы указаны последними). Бухгольц суммирует очки каждого соперника один раз,
  бай ничего не добавляет.
- `POST /api/admin/tournaments/:id/advance` отвечает 409, пока в текущем туре сетки 1-на-1 есть незавершённые
  столы (используйте судейское решение); для остальных формул принудительный переход работает как раньше.
  Сетка игнорирует `roundsPlanned` — играется до финала.
- Судейское решение: 422, если передано не ровно одно из `winnerUserId` / `draw`; 409 для завершённого стола;
  закрывает идущую комнату (`room:closed`, reason `tournament_adjudication`), закрывает недоигранный матч
  в истории, рейтинг и награды НЕ начисляет.
- Сокеты: `tv:tournament { tournamentId | null }` → ack `{ ok, boards }` и событие `tournament:boards`;
  то же событие уходит при каждом обновлении доски тура и при каждом `tournament:update`.
  `boards[].public === null`, если партия стола не активна. `tv:tournament` и `tv:subscribe` взаимоисключающие.
- Хроника: `tournament_game` (каждая доигранная партия двухместного стола, «Турнир «X», тур N, стол M: А 1–0 Б»),
  `tournament_tiebreak` («…: ничья — тай-брейк (Армагеддон)» / «… — переигровка»), `tournament_adjudication`
  («Судейское решение: …»), а также прежние `tournament_round` / `tournament_champion`.
- `startMatch` сам рассылает `room:state` + `game:public` + `game:private`; роут `/api/admin/rooms/:id/start`
  больше не дублирует рассылку. `room:rematch` для комнат турнирных столов отклоняется (409 CONFLICT).
- Новые колонки (идемпотентные ALTER): `tournament_participants.draws/byes`, `tournament_table_players.side/draw`,
  `tournament_tables.rematch_count/white_user_id/sides_json`, `tournaments.bracket_json`; правило экономики
  `match_draw` (25). Ничья не начисляет `match_win`; Elo для обоих ничейных — счёт 0.5.
- Тесты: `pnpm test:tournaments` поднимает сервер в том же процессе (:3217, `.test-tmp/tournaments`) и
  регистрирует тестовые модули `duel` / `duel_plain` / `duel_replay` прямо в `gameModules`.
