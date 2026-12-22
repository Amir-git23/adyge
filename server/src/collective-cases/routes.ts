import { Router } from 'express';
import { requireAuth } from '../auth/middleware.ts';
import { db } from '../db/db.ts';
import {
  contribute, listCollectingForRoom, getCollectivePublicState, cancelCollectiveCase,
} from './manager.ts';
import { AppError } from '../utils/errors.ts';

export const collectiveCasesRouter = Router();
collectiveCasesRouter.use(requireAuth);

collectiveCasesRouter.get('/by-room/:roomId', (req, res) => {
  const state = listCollectingForRoom(Number(req.params.roomId));
  res.json({ collectiveCase: state });
});

collectiveCasesRouter.get('/:id', (req, res, next) => {
  try {
    const state = getCollectivePublicState(Number(req.params.id));
    if (!state) throw new AppError('NOT_FOUND', 'Не найдено', 404);
    res.json({ collectiveCase: state });
  } catch (e) { next(e); }
});

collectiveCasesRouter.post('/:id/contribute', (req, res, next) => {
  try {
    const r = contribute(req.user!.userId, Number(req.params.id));
    res.json({ ok: true, ...r });
  } catch (e) { next(e); }
});

collectiveCasesRouter.post('/:id/cancel', (req, res, next) => {
  try {
    const row = db.prepare('SELECT * FROM collective_cases WHERE id = ?').get(Number(req.params.id)) as any;
    if (!row) throw new AppError('NOT_FOUND', 'Не найдено', 404);
    // Отменить может только создатель-админ или любой участник комнаты (упрощённо — только creator)
    if (row.created_by !== req.user!.userId) throw new AppError('FORBIDDEN', 'Только создатель может отменить', 403);
    cancelCollectiveCase(Number(req.params.id));
    res.json({ ok: true });
  } catch (e) { next(e); }
});