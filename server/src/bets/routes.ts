import { Router } from 'express';
import { requireAuth } from '../auth/middleware.ts';
import { getBetsConfig, getUserBetForMatch } from './index.ts';
import { getUserActiveRoom, activeMatches } from '../rooms/manager.ts';

export const betsRouter = Router();

// Конфиг ставок (для показа на телефоне)
betsRouter.get('/config', (_req, res) => {
  const cfg = getBetsConfig();
  res.json({ enabled: cfg.enabled, minStake: cfg.minStake, maxStake: cfg.maxStake, multiplier: cfg.multiplier });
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
