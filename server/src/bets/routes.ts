import { Router } from 'express';
import { requireAuth } from '../auth/middleware.ts';
import { getBetsConfig, resolveBetsConfig, getUserBetForMatch, listBetsDetailed } from './index.ts';
import { getUserActiveRoom, activeMatches } from '../rooms/manager.ts';
import { betPctByNight, BET_NIGHT_FACTORS } from '../../../shared/src/index.ts';

export const betsRouter = Router();

// Конфиг ставок (для показа на телефоне). Если у игрока есть активная
// комната — отдаём настройки ЛОББИ (проценты задаёт ведущий в админке)
// и текущий процент по ночному алгоритму (чем позже — тем меньше).
betsRouter.get('/config', (req, res) => {
  let roomSettings: Record<string, any> | null = null;
  const authHeader = req.headers.authorization || '';
  if (authHeader) {
    try {
      const room = getUserActiveRoom((req as any).user?.userId);
      if (room) {
        roomSettings = (room as any).settings_json ? JSON.parse((room as any).settings_json) : null;
      }
    } catch { /* не авторизован — отдаём глобальный конфиг */ }
  }
  const cfg = resolveBetsConfig(roomSettings);

  // Ночной алгоритм: считаем по активному матчу комнаты
  const room = getUserActiveRoom((req as any).user?.userId);
  const match = room ? activeMatches.get(room.id) : null;
  const state = match?.state || null;
  const dayNumber = Number(state?.dayNumber) || 1;
  const aliveCount = Array.isArray(state?.players) && Array.isArray(state?.deaths)
    ? state.players.filter((p: any) => !state.deaths.some((d: any) => d.userId === p.userId)).length
    : 10;
  const basePct = cfg.payoutPct !== null
    ? cfg.payoutPct
    : Math.round((cfg.multiplier - 1) * 100);
  const currentPct = betPctByNight(basePct, dayNumber, aliveCount);

  // Расписание процентов по дням (для показа в окне ставки)
  const schedule = BET_NIGHT_FACTORS.map(f => ({
    day: f.day,
    pct: betPctByNight(basePct, f.day, aliveCount),
  }));

  res.json({
    enabled: cfg.enabled,
    minStake: cfg.minStake,
    maxStake: cfg.maxStake,
    multiplier: cfg.multiplier,
    payoutPct: cfg.payoutPct,
    basePct,
    dayNumber,
    aliveCount,
    currentPct,
    schedule,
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

// Все ставки текущего матча (кто на что поставил) — для экрана наблюдателя
betsRouter.get('/list', requireAuth, (req, res) => {
  const userId = req.user?.userId;
  if (!userId) return res.json({ bets: [], matchId: null });
  const room = getUserActiveRoom(userId);
  if (!room) return res.json({ bets: [], matchId: null });
  const match = activeMatches.get(room.id);
  if (!match) return res.json({ bets: [], matchId: null });
  res.json({ bets: listBetsDetailed(match.matchId), matchId: match.matchId });
});
