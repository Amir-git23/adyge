import { Router } from 'express';
import { requireAuth } from '../auth/middleware.ts';
import {
  joinRoom, leaveRoom, getUserActiveRoom, getRoomPublicState,
  setRoomReady,
} from './manager.ts';
import { AppError } from '../utils/errors.ts';
import { db } from '../db/db.ts';

export const roomsRouter = Router();

roomsRouter.post('/join', requireAuth, (req, res, next) => {
  try {
    const { code } = req.body || {};
    if (!code || typeof code !== 'string') throw new AppError('VALIDATION', 'Нужен код комнаты', 422);
    const room = joinRoom(req.user!.userId, code.trim());
    res.json({ ok: true, room: getRoomPublicState(room.id) });
  } catch (e) { next(e); }
});

roomsRouter.post('/leave', requireAuth, (req, res) => {
  const roomId = leaveRoom(req.user!.userId);
  res.json({ ok: true, leftRoomId: roomId });
});

roomsRouter.get('/me', requireAuth, (req, res) => {
  const room = getUserActiveRoom(req.user!.userId);
  if (!room) return res.json({ room: null });
  res.json({ room: getRoomPublicState(room.id) });
});

// Публичная информация о комнате по коду (для TV/лобби-экрана)
roomsRouter.get('/by-code/:code', (req, res) => {
  const row = db.prepare('SELECT id FROM rooms WHERE join_code = ?').get(req.params.code) as { id: number } | undefined;
  if (!row) throw new AppError('ROOM_NOT_FOUND', 'Комната не найдена', 404);
  res.json({ room: getRoomPublicState(row.id) });
});