import { Router } from 'express';
import { requireAdmin } from '../auth/middleware.ts';
import { db } from '../db/db.ts';

export const adminAnalyticsRouter = Router();
adminAnalyticsRouter.use(requireAdmin);

const WEEKDAYS = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];

adminAnalyticsRouter.get('/', (_req, res) => {
  const nowTs = Date.now();
  const d30 = nowTs - 30 * 24 * 3600 * 1000;
  const d84 = nowTs - 84 * 24 * 3600 * 1000;

  // --- Тепловая карта активности: день недели x час (за 30 дней) ---
  const heatRows = db.prepare(`
    SELECT started_at FROM matches
    WHERE started_at >= ? AND finished_at IS NOT NULL
  `).all(d30) as Array<{ started_at: number }>;
  const heatmap: number[][] = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0));
  for (const r of heatRows) {
    const d = new Date(r.started_at);
    heatmap[d.getDay()][d.getHours()]++;
  }
  const hourTotals = Array.from({ length: 24 }, (_, h) => heatmap.reduce((s, row) => s + row[h], 0));

  // --- Популярные игры ---
  const gameRows = db.prepare(`
    SELECT m.game_module_id, gm.name as game_name,
           COUNT(*) as matches,
           AVG(CASE WHEN m.finished_at IS NOT NULL THEN m.finished_at - m.started_at END) as avg_duration_ms,
           AVG(m.player_count) as avg_players
    FROM matches m
    LEFT JOIN game_modules gm ON gm.id = m.game_module_id
    WHERE m.started_at >= ?
    GROUP BY m.game_module_id
    ORDER BY matches DESC
  `).all(d30) as any[];

  const popularGames = gameRows.map(g => ({
    gameModuleId: g.game_module_id,
    gameName: g.game_name || g.game_module_id,
    matches: g.matches,
    avgDurationMin: g.avg_duration_ms ? Math.round(g.avg_duration_ms / 60000) : null,
    avgPlayers: g.avg_players ? Math.round(g.avg_players * 10) / 10 : null,
  }));

  // --- Матчи по дням (30 дней) ---
  const dayRows = db.prepare(`
    SELECT started_at FROM matches WHERE started_at >= ? AND finished_at IS NOT NULL
  `).all(d30) as Array<{ started_at: number }>;
  const dayMap = new Map<string, number>();
  for (let i = 29; i >= 0; i--) {
    const d = new Date(nowTs - i * 24 * 3600 * 1000);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    dayMap.set(key, 0);
  }
  for (const r of dayRows) {
    const d = new Date(r.started_at);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (dayMap.has(key)) dayMap.set(key, (dayMap.get(key) || 0) + 1);
  }
  const matchesPerDay = [...dayMap.entries()].map(([day, count]) => ({ day, count }));

  // --- Средняя длительность партии (общая, по завершённым матчам за 30 дней) ---
  const durRow = db.prepare(`
    SELECT AVG(finished_at - started_at) as avg_ms, COUNT(*) as c
    FROM matches WHERE started_at >= ? AND finished_at IS NOT NULL
  `).get(d30) as any;

  // --- Новые игроки по неделям (12 недель) ---
  const newUsers = db.prepare(`
    SELECT created_at FROM users WHERE created_at >= ?
  `).all(d84) as Array<{ created_at: number }>;
  const weeks: Array<{ week: string; count: number }> = [];
  for (let w = 11; w >= 0; w--) {
    const start = nowTs - (w + 1) * 7 * 24 * 3600 * 1000;
    const end = nowTs - w * 7 * 24 * 3600 * 1000;
    weeks.push({
      week: new Date(end).toISOString().slice(0, 10),
      count: newUsers.filter(u => u.created_at >= start && u.created_at < end).length,
    });
  }

  // --- Активные игроки за 7 дней ---
  const activePlayers = (db.prepare(`
    SELECT COUNT(DISTINCT user_id) as c
    FROM match_players mp JOIN matches m ON m.id = mp.match_id
    WHERE m.started_at >= ?
  `).get(nowTs - 7 * 24 * 3600 * 1000) as any).c;

  // --- Пиковые часы ---
  const peakHours = hourTotals
    .map((count, hour) => ({ hour, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  // --- Любимые вечера (дни недели по сумме матчей) ---
  const weekdayTotals = heatmap.map((row, idx) => ({
    weekday: WEEKDAYS[idx], count: row.reduce((s, c) => s + c, 0),
  })).sort((a, b) => b.count - a.count);

  res.json({
    heatmap,
    weekdayLabels: WEEKDAYS,
    hourTotals,
    peakHours,
    weekdayTotals,
    popularGames,
    matchesPerDay,
    newUsersPerWeek: weeks,
    totals: {
      matches30d: heatRows.length,
      avgDurationMin: durRow?.avg_ms ? Math.round(durRow.avg_ms / 60000) : null,
      finished30d: durRow?.c ?? 0,
      activePlayers7d: activePlayers,
    },
  });
});
