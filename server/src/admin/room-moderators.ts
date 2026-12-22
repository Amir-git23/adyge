import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin } from '../auth/middleware.ts';
import { listModerators, assignModerator, removeModerator } from '../rooms/moderators.ts';
import { getRoomById, getRoomPublicState } from '../rooms/manager.ts';
import { AppError } from '../utils/errors.ts';

export const roomModeratorsRouter = Router();
roomModeratorsRouter.use(requireAdmin);

roomModeratorsRouter.get('/:roomId', (req, res) => {
  const roomId = Number(req.params.roomId);
  res.json({ moderators: listModerators(roomId) });
});

roomModeratorsRouter.post('/:roomId', (req, res, next) => {
  try {
    const roomId = Number(req.params.roomId);
    const body = z.object({
      userId: z.number().int(),
      mode: z.enum(['player_mod', 'observer_mod', 'host']),
    }).parse(req.body);
    if (!getRoomById(roomId)) throw new AppError('NOT_FOUND', 'Комната не найдена', 404);
    assignModerator(roomId, body.userId, body.mode, req.adminUser!.userId);
    const io = (globalThis as any).__io;
    if (io) io.to(`room:${roomId}`).emit('room:state', getRoomPublicState(roomId));
    res.json({ ok: true, moderators: listModerators(roomId) });
  } catch (e) { next(e); }
});

roomModeratorsRouter.delete('/:roomId/:userId', (req, res) => {
  const roomId = Number(req.params.roomId);
  const userId = Number(req.params.userId);
  const removed = removeModerator(roomId, userId);
  const io = (globalThis as any).__io;
  if (io) io.to(`room:${roomId}`).emit('room:state', getRoomPublicState(roomId));
  res.json({ ok: true, removed });
});