import { Router } from 'express';
import { requireAuth } from '../auth/middleware.ts';
import { getBetsConfig, resolveBetsConfig, getUserBetForMatch, betPayoutPctFor } from './index.ts';
import { getUserActiveRoom, activeMatches } from '../rooms/manager.ts';

export const betsRouter = Router();

// Конфиг ставок (для показа на телефоне). Если у игрока есть активная
// комната — отдаём настройки ЛОББИ (проценты задаёт ведущий в админке).
betsRouter.get('/config', (req, res) => {
  let roomSettings: Record<string, any> | null = null;
  let dayNumber: number | null = null;
  const authHeader = req.headers.authorization || '';
  if (authHeader) {
    try {
      const room = getUserActiveRoom((req as any).user?.userId);
      if (room) {
        roomSettings = (room as any).settings_json ? JSON.parse((room as any).settings_json) : null;
        const match = activeMatches.get(room.id);
        if (match) dayNumber = Math.max(1, Math.round(Number(match.state?.dayNumber) || 1));
      }
    } catch { /* не авторизован — отдаём глобальный конфиг */ }
  }
  const cfg = resolveBetsConfig(roomSettings);
  const basePct = cfg.payoutPct !== null ? cfg.payoutPct : Math.round((cfg.multiplier - 1) * 100);
  res.json({
    enabled: cfg.enabled,
    minStake: cfg.minStake,
    maxStake: cfg.maxStake,
    multiplier: cfg.multiplier,
    payoutPct: cfg.payoutPct,
    // Алгоритм убывающих ночей: текущий % и расписание
    dayNumber,
    payoutPctNow: dayNumber !== null ? betPayoutPctFor(basePct, dayNumber) : null,
    schedule: [1, 2, 3, 4, 5].map(n => ({ day: n, pct: betPayoutPctFor(basePct, n) })),
  });
});

// Моя ставка в текущем матче (если есть)
betsRouter.get('/my', requireAuth, (req, res) => {
  const userId = req.user?.userId;
  if (!userId) return res.json({ bet: null, matchId: null });
  const room = getUserActiveRoom(userId);
  if (!room) return res.json({ bet: null, matchId: null });
  const match = activeMatches.get(room.id);
  if (!match) return res.json({ bet: null, matchId: null });
  const bet = getUserBetForMatch(match.matchId, userId);
  res.json({ bet, matchId: match.matchId });
});
