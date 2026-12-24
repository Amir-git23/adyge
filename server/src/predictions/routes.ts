import { Router } from 'express';
import { requireAuth } from '../auth/middleware.ts';
import { getUserPredictions, listMatchPredictions, PREDICTION_BASE_AMOUNT, MAX_PREDICTIONS_PER_MATCH, predictionMultiplier } from './index.ts';
import { getUserActiveRoom, activeMatches } from '../rooms/manager.ts';

export const predictionsRouter = Router();

// Мои прогнозы в текущем (или последнем) матче комнаты
predictionsRouter.get('/my', requireAuth, (req, res) => {
  const userId = req.user?.userId;
  if (!userId) return res.json({ predictions: [], base: PREDICTION_BASE_AMOUNT, maxPerMatch: MAX_PREDICTIONS_PER_MATCH });
  const room = getUserActiveRoom(userId);
  if (!room) return res.json({ predictions: [], base: PREDICTION_BASE_AMOUNT, maxPerMatch: MAX_PREDICTIONS_PER_MATCH });
  const match = activeMatches.get(room.id);
  if (!match) return res.json({ predictions: [], base: PREDICTION_BASE_AMOUNT, maxPerMatch: MAX_PREDICTIONS_PER_MATCH });
  res.json({
    predictions: getUserPredictions(match.matchId, userId),
    base: PREDICTION_BASE_AMOUNT,
    maxPerMatch: MAX_PREDICTIONS_PER_MATCH,
    matchId: match.matchId,
  });
});

// Все прогнозы матча (для архива/профилей)
predictionsRouter.get('/match/:matchId', requireAuth, (req, res) => {
  const matchId = Number(req.params.matchId);
  if (!Number.isFinite(matchId)) return res.status(422).json({ error: { message: 'Некорректный матч' } });
  res.json({ predictions: listMatchPredictions(matchId) });
});

// Текущий коэффициент (для подсказки в UI)
predictionsRouter.get('/multiplier', requireAuth, (req, res) => {
  const room = getUserActiveRoom(req.user!.userId!);
  const match = room ? activeMatches.get(room.id) : null;
  const dayNumber = Number(match?.state?.dayNumber) || 1;
  const alive = match && Array.isArray(match.state?.players)
    ? match.state.players.filter((p: any) => !match.state.deaths?.some((d: any) => d.userId === p.userId)).length
    : 10;
  res.json({ dayNumber, alive, multiplier: predictionMultiplier(dayNumber, alive), base: PREDICTION_BASE_AMOUNT });
});
