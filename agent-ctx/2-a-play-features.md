# Task 2-a — Play client: tournaments upgrade, chronicle, personal stats, player profile

## Status: DONE

## Files created
- `clients/play/src/screens/ui.tsx` — shared helpers for new screens: `normTs`, `relativeTime`, `fmtDate`, `roleLabel`/`ROLE_META`, `gameLabel`, `RARITY_COLORS`, `PLACE_COLORS`, `cardCss`/`backBtnCss`, `Chip`, `StatTile`, `PlayerLink` (tappable nickname), `SectionTitle`.
- `clients/play/src/screens/ChronicleScreen.tsx` — new 'chronicle' screen (Хроника аула).
- `clients/play/src/screens/PlayerProfileScreen.tsx` — new 'player' screen (public profile).

## Files modified
- `clients/play/src/screens/TournamentScreen.tsx` — full rewrite (see below).
- `clients/play/src/App.tsx` — Screen union extended with 'chronicle'|'player'; `playerProfileId` state + `prevScreenRef` for back navigation; `openChronicle`/`openPlayerProfile` callbacks; chronicle/player rendered as full screens with rootStyle + ToastLayer; TournamentScreen gets `onOpenPlayer` + `myUserId`; ProfileTab gets `onOpenChronicle` and new `PersonalStatsSection` (fed by GET /api/me/stats-detail, game chips «Все игры»/«Горный аул», stat tiles, winrate AreaChart, rating Sparkline, favorite-roles bars, MiniBarChart activity-by-hour).

## Implementation notes
- TournamentScreen: format badge (formatLabel) next to name; «Раунд X из Y»; lives badge; «Мой следующий матч» card with gradient border, big tappable-to-copy join code, players list, LIVE indicator; standings table (rank/points/wins/losses, top-3 gold/silver/bronze accents, dimmed «выбыл · место N»); bracket view (horizontal scroll columns per round, winner highlighted) for single_elim/double_elim, existing rounds/tables layout otherwise; own socket.io connection listening `tournament:update` (kept 4s polling fallback); nicknames everywhere are `PlayerLink` → onOpenPlayer. Join/leave uses myUserId prop (server no longer sends `isMe`).
- ChronicleScreen: quick range chips (Сегодня/7 дней/30 дней/Всё время → from ts), game chips, category chips (Все/Матчи/Достижения/Турниры), debounce 350ms text search, «Только мои» (playerId=myUserId). Server `type` filter accepts only ONE exact type (verified in server/src/chronicle/index.ts), so category is filtered client-side; range/game/q/playerId go server-side. Feed items: 3px colored left border by type, badge tile (МН/МФ/ДСТ/ТРН/ЧЕМП), relative time, expandable payload (winners/topScores/eliminations for match_finished, champions, roundNumber), «Показать ещё» via offset/limit (server caps limit at 200).
- PlayerProfileScreen: avatar (previewConfig url/emoji → letter fallback) with rarityColor ring, title badge colored, «В сети»/«Был(а) X назад» (5 min window), global stats, per-game ratings with «#N в рейтинге», favorite roles bars, recent matches (place badge gold for 1st, «С игрой против:» first 4 nicknames + more), achievements summary.
- Response envelope verified by curl: chronicle returns `{events,total}` directly (routes.ts `res.json(events)`), profile returns `{profile}`, stats-detail flat object.

## Verification
- `npx vite build` — PASS (75 modules, zero errors).
- `npx tsc --noEmit` — only 2 PRE-EXISTING errors in `src/MountainAul.tsx` (untouched, not mine).
- Browser smoke test (agent-browser, mobile viewport 390x844, logged-in probe user): auth → home → tournaments list w/ format badge → detail (badge, Раунд 1 из 5, Жизни: 1, standings w/ выбыл markers, bracket) → tap nickname → player profile (stats/rank/roles/matches) → profile tab (Личная статистика) → Хроника аула (filters, search «турнир» → 1 result, nonexistent → empty state, «Только мои», expand details) → back restores profile. No console/page errors.

## API gotchas for next agents
- `/api/chronicle?type=` is exact-match single type only.
- `/api/tournaments/:id` participants do NOT include `isMe` — compare with own userId.
- Tournament list/detail update events broadcast globally as `tournament:update` `{tournament}`.
