import { Router } from 'express';
import { requireAuth } from '../auth/middleware.ts';
import { getBetsConfig, resolveBetsConfig, getUserBetForMatch, listBetsDetailed } from './index.ts';
import { getUserActiveRoom, activeMatches } from '../rooms/manager.ts';

export const betsRouter = Router();

// Конфиг ставок (для показа на телефоне). Если у игрока есть активная
// комната — отдаём настройки ЛОББИ (проценты задаёт ведущий в админке).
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
  res.json({
    enabled: cfg.enabled,
    minStake: cfg.minStake,
    maxStake: cfg.maxStake,
    multiplier: cfg.multiplier,
    payoutPct: cfg.payoutPct,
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
