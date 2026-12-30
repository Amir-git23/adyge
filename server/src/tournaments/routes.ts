import { Router } from 'express';
import { requireAuth } from '../auth/middleware.ts';
import { db } from '../db/db.ts';
import {
  listActiveOrUpcoming, getTournamentDetails, addParticipant, removeParticipant, broadcastTournamentUpdate,
} from './manager.ts';
import { AppError } from '../utils/errors.ts';

export const tournamentsRouter = Router();

tournamentsRouter.get('/', requireAuth, (_req, res) => {
  res.json({ tournaments: listActiveOrUpcoming() });
});

tournamentsRouter.get('/:id', requireAuth, (req, res, next) => {
  try {
    const d = getTournamentDetails(Number(req.params.id), req.user!.userId);
    if (!d) throw new AppError('NOT_FOUND', 'Турнир не найден', 404);
    res.json({ tournament: d });
  } catch (e) { next(e); }
});

tournamentsRouter.post('/:id/join', requireAuth, (req, res, next) => {
  try {
    addParticipant(Number(req.params.id), req.user!.userId);
    broadcastTournamentUpdate(Number(req.params.id));
    res.json({ ok: true });
  } catch (e) { next(e); }
});

tournamentsRouter.post('/:id/leave', requireAuth, (req, res, next) => {
  try {
    removeParticipant(Number(req.params.id), req.user!.userId);
    broadcastTournamentUpdate(Number(req.params.id));
    res.json({ ok: true });
  } catch (e) { next(e); }
});