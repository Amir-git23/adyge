# Task 7 — «Танки»: аркада в реальном времени (телефон — джойстик, ТВ — экран) + гараж

## Status: DONE (v5.0 — боты, помощь прицеливания, миномётный обстрел; v4.1 — мгновенное управление; v4.0 — команды из лобби, «Звенья», «Царь горы», «Захват флага», реакции)

## v5.1 (что добавлено)
- **Способность на машину**: `TankDef.ability?: AbilityKind`, `ABILITIES: Record<AbilityKind, AbilityDef>` (все 8),
  `abilityOfTank(def)` (своя, иначе `CLASS_ABILITY[def.class]`). У танка `abilityKind` (из каталога при создании),
  `useAbility` читает `ABILITIES[p.abilityKind]`. Клиенты показывают `abilityOfTank`, не `CLASS_ABILITY`.
- Новые машины (цены/статы в каталоге, индекс силы 55…56): `kometa` (missile), `vulkan` (mortar), `iskra` (jam),
  `val` (fort). Корпуса для новых id берут существующие модели (`MODELS`: kometa→shtorm, vulkan→grom, iskra→veter,
  val→nart) со своими цветами в `TANK_DESIGNS`.
- **Ракета**: `state.missiles: Missile[]` (`MISSILE_SPEED 400`, `MISSILE_TURN 3.2`, life 3,2 с из `ABILITY_PARAMS.missile.duration`,
  урон 48 напрямую / 50 % в радиусе 90). Цель при пуске — враг в секторе ±70° от ствола (`MISSILE_LOCK_CONE`) не дальше 800
  с прямой дорогой и **не в дыму**; в полёте теряет цель в дыму/при гибели и перезахватывает ближайшего врага в 320 ед.
  (тоже не в дыму). Взрыв от машины, препятствия, края или по истечении жизни; ломает укрытия (60). События
  `missile:launch { ownerId, x, y, angle, targetId }`, `missile:hit`. Вьюхи: `missiles[]`, приватная `incoming` (за мной летит).
- **Залп**: `state.mortars: MortarShell[]` — 3 точки на `MORTAR_DISTANCE 460` по курсу, боковые ±`MORTAR_SPREAD 150`,
  падение через 1,1 с (боковые +0,15 с): урон 36 × (1 − броня) в радиусе 80, укрытиям 70. События `mortar:fire`, `mortar:boom`.
  Вьюха: `mortars[] { x, y, in }`.
- **ЭМИ**: враги в радиусе 280 получают `jamUntil = t + 2,2`; `fire()` молчит, пока `jamUntil > t`. Событие `jam { userId, x, y, r }`.
  Вьюха: `players[].jam`, приватная `tank.ability.jam`.
- **Блиндаж**: `fortPlacement()` — стена `sandbag` 170 × 36 перед машиной по ближайшей из четырёх сторон; если место
  занято (укрытие, другая машина, край арены) — способность не тратится. `obstaclesVersion++`, событие `fort { x, y, w, h }`.
- Боты пользуются новыми способностями по обстановке (`p.abilityKind`). Помощь прицеливания на ракеты не действует.
- **Карты** 8 «Порт» (steel, дождь, вода/грязь), 9 «Ледник» (snow, лёд), 10 «Аэродром» (plaza, ночь, вышка в центре).
  `pickHills` теперь собирает симметричные группы целиком (раньше набор мог остаться наполовину зеркальным).
- Тесты: `test:tanks` 465 (+24), карты — 11 в обоих наборах.

## v5.0 (что добавлено)
- **Боты**: `settings.bots` 0…6 (`botsCount`, `botSeeds`, `matchParticipants` — общий список для `validateStart` и
  `createState`). Модуль: `participants(humans, options)` → менеджер проверяет минимум по общему числу машин
  (`GameModule.participants?` в shared). Бот — тот же `Tank` с `bot: BotMind` (`games/tanks/bots.ts`), `userId`
  отрицательный (`BOT_USER_ID_BASE − i`), ник — позывной из `BOT_NAMES`; машину берёт из каталога (не отключённые),
  без улучшений. Вход пишет `botThink()` (10 Гц, из `step()`), случайность — только `nextRandom(state)` (seed).
  В командах боты в конце списка → `resolveTeams` отдаёт их в меньшую команду.
- `getResults` и `getMatchContext` **исключают ботов** (места — по всем машинам); в `stats` есть `botKills`, `botDamage`
  (`score.botKills/botDamage` пишутся в `applyDamage`); `rewards.ts` платит `kills − botKills`, `damage − botDamage`.
  `handleGameInput` не принимает `userId ≤ 0`. Публичная вьюха: `players[].bot`, `board[].bot`, `barrage[]`.
- **Помощь прицеливания**: `AIM_ASSIST_DEG 5`, `AIM_ASSIST_MAX_DEG 30`, `assistedAngle()` в `fire()` — снаряд летит в
  точку перехвата врага в конусе, если путь не закрыт укрытием; союзники и машины под защитой — не цели. Событие `fire`
  несёт угол выстрела (не угол ствола).
- **Миномётный обстрел**: `settings.artillery: 'off' | 'rare' | 'often'` (`ARTILLERY` 2/32 с и 4/20 с, `ARTILLERY_R 130`,
  `ARTILLERY_WARN_S 2,5`, `ARTILLERY_DAMAGE 38`, первая серия на 14-й секунде боя). `state.barrage: BarrageSpot[]`,
  `nextBarrageAt`; зоны ставятся рядом с машинами (первые 6 попыток), затем где угодно. События `barrage:warn { spots }`,
  `barrage:boom { x, y, r }`; урон — `applyDamage(..., kind: 'barrage')` без атакующего; ломает укрытия (90 урона).
- Клиенты: админка — «🤖 Боты в бою» и «💣 Миномётный обстрел» (по умолчанию в форме новых комнат: 0 ботов, обстрел
  «редко»; в движке по умолчанию обстрел выключен — тесты стабильны), «Старт» разрешён при нехватке игроков, если
  ботов хватает; телефон — боты в ростерах (🤖), чип «💣 обстрел через N — уходите!» и подсказка; ТВ — красные круги
  с отсчётом и сектором, баннер, взрывы, 🤖 у ботов в подписях и таблице, «🤖 Ботов: N» в лобби.
- Тесты: `test:tanks` 414 (+40), `test:tanks-server` 73 (+9: комната одного игрока с ботом, итоги без ботов).

## v4.1 (что изменено)
- **Тик сервера 50 Гц**: `REALTIME_TICK_MS = 20` (manager), `realtime: { tickHz: 50, inputHz: 60 }`, `MAX_INPUT_RATE_HZ = 60`.
  `advance()` шагает по STEP (1/20 с) — тик 20 мс — это полшага, шаги накапливаются до целого (детерминизм сохранён).
- **Вход применяется сразу** в `handleGameInput` (без ожидания тика), поэтому джойстик → сервер → ТВ ≈ 20 мс + сеть.
- **Телефонам меньше данных**: `broadcastMatchUpdate(..., { phones })` — `game:private` каждые 3-й тик (~17 Гц),
  slim `game:public` в `room:` — каждые 25-й тик (2 Гц); ТВ получает полный снимок каждый тик. `activeMatches[].tickNo`.
- **Кэш комнаты**: `roomPlayersCached` / `roomRainCached` (TTL 1 с) — рассылка не делает SELECT по БД на каждом тике.
- **ТВ**: `RENDER_DELAY_MS = 40` (было 70), React уведомляется не чаще 80 мс (`NOTIFY_MS`), свечение (снайпер, огни
  карты, бонусы, мины, снаряды, туман) — готовые спрайты `glowSprite()` вместо `shadowBlur`/`createRadialGradient` на кадр.
- **Телефон**: вход отправляется при изменении (лимит 60/с), напоминание об удерживаемых командах — 10/с (было 25/с);
  джойстик кэширует геометрию на время касания (`rectRef`, `knobRef`); карточки HUD (`TopLeftCard`, `TimerPill`,
  `ScoreCard`) мемоизированы — лента 17 Гц перерисовывает только изменившуюся карточку.
- Админка «Комнаты и игры» (v4.1): статистика сверху (Лобби / В бою / На ТВ), карточки комнат по статусу
  (активные → лобби → в бою → архив закрыт), создание комнаты плитками игр, панель «Команды» (🔴/🔵/авто, баланс,
  блокировка старта при перевесе), пауза/продолжение, реванш, диалог подтверждения вместо `confirm`.
  Сервер: `GET /api/admin/rooms` отдаёт `match { timeLeft, countdownLeft, elapsed, paused, gameMode, status }`,
  `POST /rooms/:id/pause { paused }`, `PATCH /rooms/:id/teams { userId, team }` (админ обходит проверку модератора).

## v4.0 (что добавлено)
- `settings.gameMode`: + `squads` | `koth` | `ctf` (`GAME_MODES` — 9). `TEAM_ONLY_MODES` (squads, ctf) принудительно
  дают `mode: 'teams'` в `mergeSettings`. `POINTS_MODES` = control, koth (`isPointsMode`) — места по `score.points`.
- **Команды из лобби**: `settings.teams` комнаты (`{ [userId]: 'red' | 'blue' }`), `parseTeamPrefs`, `resolveTeams(players,
  mode, prefs)` (выбранные — как выбрали, остальные в меньшую команду), `teamsBalanced`. `validateStart` проверяет
  уравновешенность (422 «Команды не уравновешены…»). Сервер: `setRoomTeam` (manager) + ws `room:team { team, userId? }`
  (себе — любой, другим — модератор комнаты); `updateRoomSettings` переносит `teams` из прежних настроек, если форма
  ведущего их не прислала. Телефон: `TanksLobbyCard` — ростеры и кнопки «В красные / В синие / Авто»; ТВ — бейдж 🔴/🔵
  на плитке игрока (`lobbyTeams` в `LobbyScreen`).
- **Звенья** (`squads`): `state.teamRespawns { red, blue }` = машины звена × `SQUAD_RESPAWNS_PER_PLAYER` (4); `canRespawn`
  (respawn тратит запас команды), `isOut(state, p)` (выбыл), выбивание звена → `winReason = 'eliminated'`, `modeWin`.
- **Царь горы** (`koth`): `state.hill` (`HillState`) + `state.hillSpots` (`pickHills(map, seed)` — симметричный набор из 6
  свободных позиций, стартовая зависит от seed). `HILL_ROTATE_S` 30, `HILL_CAPTURE_S` 2,5, `HILL_TARGET` 60,
`HILL_ANNOUNCE_S` 5 (`hill.next` в публичной вьюхе). События `hill:move`, `hill:capture`. Захват зоны пишет
  `score.captures` (оплата `tanks_capture`).
- **Захват флага** (`ctf`): `state.flags: FlagState[]` (`team, x, y, carrierId, home, returnAt`), `FLAG_BASES`
  (100,330)/(1900,330) — свободны на всех картах, `FLAG_R` 22, `FLAG_RETURN_S` 15, `FLAG_CARRIER_SPEED` 0,85,
  `CTF_TARGET` 3. События `flag:take/drop/return/capture`; `score.flagCaptures` (пишет и `captures`), `score.flagReturns`.
  Захват — только когда свой флаг дома и без носителя. Под защитой возрождения флаг не берут.
- `state.winnerSide` ('team:red' | 'p:N') + `state.winReason` ('target' | 'eliminated'); `result.reason` + target, eliminated.
  `teamScore(state, team)` — очки зоны ×10 / флаги / уничтожения. Внезапная смерть в koth решается первым очком,
  в ctf — первым захватом (`killDecides`).
- Публичная вьюха: `hill { x,y,r,holder,capturer,progress,index,total,nextIn,next,target }`, `flags[]`,
  `teamRespawns`, `flagTarget`, `winReason`, `players[].flag/out/fc/fr`. Приватная: то же + `tank.out/carrying/fc`.
  `resultStats` + `flagCaptures`, `flagReturns`.
- **Реакции**: `clients/play/src/components/Emotes.tsx` (`ReactionButton`) — кнопка 😀 в шапке «Аула», шахмат, шашек и
  рядом с таймером в бою «Танков»; `GameScreen` передаёт `onEmote/emojis` во все четыре экрана. ТВ: `emote:show` →
  `EmotePopup.userId`, слой пузырей zIndex 200, `TanksTvScreen` получает `emotes` и рисует эмодзи над машиной.
- ТВ: `drawHill` (зона + метка «далее»), `drawFlagBase`, `drawFlag` (на базе / на поле с таймером / над носителем),
  командная полоса счёта под таймером, таблица и итоги по режиму, баннеры новых событий. Исправление: кадр ТВ больше
  не падает, когда «комната играет» пришла раньше первого снимка арены (ранний выход при `!g`).

## Gotchas v4
- `pickHills` считает долю свободной площади круга (шаг 20 ед, радиус танка 50); на всех 8 картах набирается
  симметричный набор из 6 позиций. Если добавите карту — тест «шесть зон, симметричный набор» проверит её.
- Флаг может подобрать враг, стоя на лежащем флаге; свой возвращает его прикосновением. В тестах не ставьте
  чужой танк на лежащий флаг, если не хотите его подбора.
- Носитель флага определяется по `flag.carrierId`; при гибели `applyDamage` вызывает `dropFlag` — в тестах
  `frag()` ставит жертву в (600, 562), флаг падает там же.
- `frag()` в командных тестах считается в командный счёт: ожидаемый `score` в итогах — сумма фрагов команды.

## v3.0 (что добавлено)
- `settings.gameMode`: deathmatch | control | lastman | armsrace | blitz | duel (`GAME_MODES`, `validateStart`: duel — ровно 2,
  lastman — только ffa, блиц — durationS принудительно 60). `state.control` (точка: holder/capturer/progress, `CONTROL_R` 110,
  захват 2,5 с, очко за секунду владения, захват точки пишет `score.captures`). `standings` зависит от режима.
- Драма: `score.streak/bestStreak/firstBlood/leaderKills/revenges/ricochetKills/mineKills/ramKills/turretKills/points`,
  `tank.lastKillerId`, `armsLevel`, `camo`. События `streak`(≥3), `firstBlood`, `leaderKill`, `revenge`, `ram`, `finalMinute`,
  `suddenDeath`, `control:capture`, `rankUp`, `modeWin`. Финальная минута (`state.finalMinute`, kills ×2), внезапная смерть
  (`state.suddenDeath`, +30 с, первый фраг завершает; `result.reason = 'sudden_death'`), `result.winnerUserId`.
- Таран: `ram()` в цикле расталкивания — closing speed > `RAM_MIN_SPEED` 110, урон `(v − 80) × 0,15 × min(2,5; масса/масса)`,
  `CLASS_MASS`, перезарядка пары 0,6 с (`state.ramCd`), hit.kind = 'ram' (мины — 'mine'); таран/мина не портят точность.
- `getResults().stats` / `getMatchContext().players[]`: kills, deaths, damage, accuracy, shots, hits, tank, mode, gameMode, team,
  captures, turrets, bestStreak, firstBlood, leaderKills, revenges, ricochetKills, mineKills, ramKills, turretKills, survived,
  points, armsLevel. `tournament: {3/1/0}`.
- Сервер: `rewards.ts` платит за показатели (правила `tanks_*`), `awards` (MVP + 5 наград), `achievements/tanksSeed.ts`,
  `tank_career` (matchId → идемпотентность), `tanks/cosmetics.ts` (камуфляжи, слот `tank_camouflage`, кейс).
- Клиенты: ТВ — баннеры драмы, корона лидера, 🔥 серия, точка «Контроля», таблица/итоги по режиму, `camo` в `drawTankModel`;
  телефон — чипы (серия, ×2, ☠, владение точкой), гараж с камуфляжами; админка — «Режим боя».
- Публичная вьюха: `gameMode, finalMinute, suddenDeath, result, control, players[].camo/streak/bestStreak/points/armsLevel`.
  Приватная: `gameMode, finalMinute, suddenDeath, control`, `board[].pts/lvl`.
- Тесты: `test:tanks` 296, `test:tanks-server` 50, `test:tanks-rewards` 68, `test:tanks-camo`, `test:tanks-art`.

## Gotchas v3
- Внезапная смерть: `timeLeft` считается от `suddenDeathEndsAt`; в серверных тестах перед «концом по времени» сделайте счёт
  не вничью, иначе бой уйдёт в овертайм.
- В тестах, где танк едет к цели, проверяйте, что по пути нет препятствий (`clearArena`) и что он не доталкивается до союзника
  (сработает таран).

## Что сделано
- `games/tanks/catalog.ts` — 6 машин (роли light/medium/heavy/td), 4 линии улучшений × 5 уровней, `effectiveStats`,
  `upgradeCost`, `powerIndex` (единый бюджет силы ≈ 55 у всех), `normalizeLoadout`. С v2: `CLASS_ABILITY`
  (рывок / адреналин / щит / снайперский выстрел: название, описание, иконка, перезарядка) и `abilityOfClass`.
- `games/tanks/engine.ts` — детерминированная симуляция: `createTanksState`, `setInput`, `advance` (фиксированный шаг
  1/20 с, MAX_DT 0,25), `standings`. Нет DOM/времени системы/случайности без seed. Арена 2000×1125.
  - **Зоны поражения**: `hitZoneOf` (лоб — конус 100°…180° от направления снаряда относительно носа, корма — 60°),
    `ZONE_MULT` 0,8 / 1,15 / 1,4; скользящий удар в лоб (`isGraze`, < 25° от плоскости плиты) — «рикошет», ×0,25.
  - **Рикошеты от стен**: скользящий снаряд отскакивает от стен арены (30°), стали (35°), льда (45°), скалы (22°);
    `MAX_RICOCHETS` 2, урон ×0,65 за отскок; разрушаемые поверхности не отскакивают. Столкновения считаются по
    отрезку за шаг (бисекция точки входа) — быстрые снаряды не проскакивают тонкие стены.
  - **Разрушаемые укрытия**: `OBSTACLE_MATERIAL` (hp > 0 — ломается, hp −1 — вечное), `obstaclesVersion` растёт при
    разрушении (клиенты перерисовывают статичный слой), события `obstacle:hit` / `obstacle:destroy`.
  - **Бонусы** `POWERUP_INFO` (веса в сумме 1): repair, boost, mine, smoke, ap, he, rage; `applyPowerup` экспортирован
    для тестов. Мины (`MINE_*`): ставятся за кормой, взводятся 1 с, 45 урона по площади, цепная реакция, ломают укрытия,
    не трогают владельца/команду. Дым (`SMOKE_*`): 6 с (×1,5 в туман и ночь), `inSmoke` — турели слепнут.
  - **Способности**: `ABILITY_PARAMS` (длительность/величина эффекта), кулдаун — в каталоге; срабатывают на фронт
    нажатия (`tank.edge.ability`), удержание не повторяет. Рывок снимает защиту возрождения.
  - **Турели**: `TURRET_*`; захват — одна сторона в радиусе 95 ед копит прогресс 2,5 с (спор/владелец — прогресс тает);
    стреляет по ближайшему врагу в радиусе с проверкой линии видимости; разрушенная возрождается через 18 с нейтральной;
    свои снаряды пролетают свою турель; убийство турелью — в зачёт владельцу (`kill.byTurret`).
  - **Погода и зоны**: `WEATHER` (clear/rain/fog/night/snow: скорость, инерция «grip», дальность, дым, дальность
    турелей), `ZONE_FX` (water/mud/ice), настройка комнаты `weather: 'auto' | …`.
- `games/tanks/index.ts` — GameModule (v5.0.0): `realtime {tickHz: 50, inputHz: 60}`, `loadouts: 'tanks'`, `participants`,
  `settingsSchema` (включая `weather`), `getPublicView` (игроки с guard/rage/dash/sniper/ammo/captures, снаряды с
  `kind`/`bounces`, `obstacles`, `obstaclesVersion`, `zones`, `weather`, `turrets`, `mines`, `smokes`),
  `getPrivateView` (`tank.ability`, `tank.ammo`, `mines`, `smokes`, `deployReadyIn`, `board[].c`), `getResults`
  (stats.captures, stats.turrets).
- Контракт `shared/src/index.ts`: `validateStart?`, `realtime?`, `onInput?`, `loadouts?`.
- Сервер: `handleGameInput` (лимит inputHz/с на игрока, без рассылки), `tickRealtimeMatches` (20 мс, пауза замораживает),
  `registerLoadoutProvider('tanks', …)` → `options.__loadouts/__catalog` в `createState`;
  `server/src/tanks/garage.ts` — таблицы `tank_garage`, `tank_upgrades`, `tank_selected`; каталог с правками
  (`system_settings.tanks.catalog`); роуты `/api/tanks/*`, `/api/admin/tanks/*`. Покупки — через `debit`.
- ТВ: `clients/tv/src/Tanks.tsx` (Canvas 60 к/с, интерполяция снимков 50 Гц с задержкой 40 мс, эффекты, HUD, WebAudio), `tanksFeed.ts`,
  `tanksMock.ts` (`/tv/#tanks-mock?n=6&mode=teams&map=5`). С v2: статичный слой перерисовывается по
  `obstaclesVersion`; турели (тумба, ствол, кольцо владельца, дуга захвата, прочность, остов с отсчётом), мины, дым,
  7 иконок бонусов, цвета снарядов по типу, щит/ярость/снайперский оверлеи, ночь (тёмный слой с «фарами» через
  `destination-out`), дождь, туман, тексты зон («Корма −31», «Рикошет!»), баннеры захвата турели.
- Телефон: `clients/play/src/Tanks.tsx` — `TanksPhone` (джойстики, HUD, мини-карта через `drawMapPreview` с живыми
  препятствиями/турелями/минами/дымом, вибрация), панель действий (`ActionButton`: способность, мина, дым, тип снаряда),
  чипы эффектов, `TanksLobbyCard`, `TanksGarageScreen` (способность класса), `ShopTanks`; `tanksMock.tsx` (`/play/#tanks-mock`).
- Админка: `TanksSettings` (режим, длительность, улучшения, бонусы, карта, **погода**), карточки машин со способностью.
- `shared/src/tanks/mapArt.ts` — 8 палитр (добавлены steel/field/marsh), `paintZones` (вода/грязь/лёд),
  `drawObstacle` для crate/sandbag/steel + `drawDamage` (трещины), `drawTurretPad`, `paintArena({ obstacles, night, turrets })`,
  ночные карты затемняются в превью. `mapPreview.ts` — превью с живым состоянием (`obstacles`, `turrets`, `mines`, `smokes`).
- Карты (8): 0 Крепость, 1 Ущелье, 2 Площадь (дождь), 3 Аул, 4 Перевал (снег), 5 Завод (ночь), 6 Степь, 7 Затон (туман,
  вода и грязь). Все симметричны (помощник `sym`), у каждой — `weather`, `zones`, `turrets`.
- Тесты: `scripts/test-tanks.mts` (251), `scripts/test-tanks-server.mts` (49), `scripts/test-tanks-art.mts` (78),
  сквозные `scripts/qa-tanks-e2e.mjs`, `scripts/qa-tanks-visual.mjs`, лист `scripts/qa-tanks-sheet.mjs`.

## Контракт
- Вход игрока: `game:input { input: { move: {x,y}, aim: number|null, fire: boolean, ability?: boolean,
  drop?: 'mine'|'smoke'|null, ammo?: 'std'|'ap'|'he' } }` → `onInput`; без ack, без рассылки. `ability` и `drop`
  срабатывают на фронт (false → true), `ammo` хранится пока приходит во входе.
- Сервер → клиенты 50 Гц: `game:public` и `game:private` (см. вьюхи выше; телефонам — `game:private` каждые 3-й тик, выжимка `game:public` — каждые 25-й). Для модулей `realtime` полный
  `game:public` уходит только в комнату `tv:${roomId}` (ТВ подключаются к ней в `tv:subscribe`), а телефонам в
  `room:${roomId}` — выжимка (`game, status, elapsed, timeLeft, countdownLeft, map, weather, settings, rain`);
  телефон в бою пользуется только `game:private` (там есть `elapsed`, `weather`, `map`, `mode`). Лента телефона
  (`clients/play/src/tanksFeed.ts`) уведомляет подписчиков не чаще ~10 Гц. События: countdown, start, fire (`kind`),
  hit (`zone`, `ricochet`, `kind`, `splash?`), kill (`byTurret?`), shellLost (`kind`), ricochet, obstacle:hit,
  obstacle:destroy, respawn, powerup:spawn, powerup:pick, ability, mine:place, mine:explode, smoke, turret:hit,
  turret:destroy, turret:respawn, turret:capture, turret:fire, finish. Во всех событиях `ownerId` — **userId** игрока
  (раньше в `hit` был id танка — исправлено).
- `validateStart` вызывается в `startMatch` до `createState`; текст ошибки → 422.
- Модуль с `loadouts` получает в `options.__loadouts` (userId → Loadout) и `options.__catalog` (TankDef[]) от провайдера.
- `createState` удаляет служебные поля перед mergeSettings.

## Gotchas
- `advance()` ограничивает один вызов 0,25 с — в тестах гнать шагами по STEP.
- Вход «стареет» через 1 с (INPUT_STALE_S) — танк останавливается, если телефон молчит.
- Shell спавнится на кончике ствола; стрельба снимает щит возрождения. Рывок — тоже.
- Зоны: угол считается между **направлением движения снаряда** и носом корпуса: 180° — в лоб. Для «лобового» теста
  цель должна смотреть на стрелявшего (`angle = π`), иначе попадание идёт в корму (×1,4).
- Скользящий удар в стену: снаряд должен идти почти вдоль поверхности (для вертикальной стены — почти вертикально).
- Турель с `alive = false` и `respawnAt = 0` возрождается на следующем шаге — в тестах ставить `respawnAt` в будущее.
- Инерция (дождь/снег/лёд) реализована через `tank.vx/vy`: цель скорости — джойстик, сглаживание `1 − e^(−h/grip)`.
- Столкновения снарядов считаются по отрезку за шаг (segCircle / slab-тест + бисекция), а не по точке.
- FFA-спавны и командные спавны — константы `SPAWN_POINTS` / `TEAM_SPAWNS`; тест проверяет свободу каждой точки
  от препятствий (R = 54) и BFS-проходимость («центр» — 12 клеток по 20 ед).
- В e2e боты должны использовать `transports: ['polling','websocket']` с cookie в extraHeaders.
- `#tanks-mock` работает только под vite dev; у телефона хэш должен быть ровно `#tanks-mock` (параметры — у ТВ).
- Canvas на ТВ: в `ctx.font` нельзя использовать css-переменные (`var(--tv-font-body)`) — строка шрифта становится
  невалидной и подписи падают до 10 px. Для canvas — `CANVAS_FONT`, для DOM — `FONT`.
- Экран боя на телефоне намеренно без класса `lg` (backdrop-filterblur на телефоне дорог) — стиль `HUD`.
- Ник для QA-игроков — не длиннее 16 символов.

## Verification
- `pnpm typecheck`, `pnpm build` — все пакеты; `pnpm test` — все наборы, 0 провалов (танки: 251 + 49 + 78).
- Визуально (dev-сервер, `/tv/#tanks-mock`): завод ночью (свет вокруг танков, горны), затон в тумане (озеро, дамба,
  грязь), площадь под дождём (дым, тексты зон), панель действий телефона.
- `node scripts/qa-tanks-e2e.mjs` / `node scripts/qa-tanks-visual.mjs` — сквозные прогоны с настоящим сервером.
