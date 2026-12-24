import type { Server as HttpServer } from 'node:http';
import { Server, Socket } from 'socket.io';
import { resolveSession } from '../auth/session.ts';
import { db } from '../db/db.ts';
import {
  joinRoom, leaveRoom, setRoomReady, getRoomPublicState, getUserActiveRoom,
  onlineUsers, handleGameAction, activeMatches, gameModules,
  broadcastMatchUpdate, emitToRoom,
} from '../rooms/manager.ts';
import { performModAction, type ModAction } from '../rooms/moderation.ts';
import { getBalance } from '../economy/wallet.ts';
import { placeBet } from '../bets/index.ts';
import { placePrediction, predictionAnnouncement, getUserPredictions } from '../predictions/index.ts';
import { castMvpVote, mvpSessions, mvpView, type MvpSession } from '../awards/index.ts';
import { AppError } from '../utils/errors.ts';
import { isAllowedOrigin } from '../net.ts';

interface AuthedSocket extends Socket {
  userId: number | null;
  sessionId: number | null;
}

export function setupWS(httpServer: HttpServer) {
  const io = new Server(httpServer, {
    cors: {
      origin: (origin, cb) => cb(null, isAllowedOrigin(origin)),
      credentials: true,
    },
  });

  io.use((socket, next) => {
    const s = socket as AuthedSocket;
    const sess = resolveSession(socket.handshake.headers.cookie);
    if (!sess) {
      s.userId = null;
      s.sessionId = null;
      return next();
    }
    const user = db.prepare('SELECT nickname, status FROM users WHERE id = ?').get(sess.userId) as
      | { nickname: string; status: string } | undefined;
    if (!user || user.status !== 'active') return next(new Error('UNAUTHORIZED'));
    s.userId = sess.userId;
    s.sessionId = sess.sessionId;
    next();
  });

  io.on('connection', (socket) => {
    const s = socket as AuthedSocket;
    const userId = s.userId;

    if (userId) {
      if (!onlineUsers.has(userId)) onlineUsers.set(userId, new Set());
      onlineUsers.get(userId)!.add(socket.id);
      socket.join(`user:${userId}`);

      const room = getUserActiveRoom(userId);
      if (room) {
        socket.join(`room:${room.id}`);
        socket.emit('room:state', getRoomPublicState(room.id));
        const match = activeMatches.get(room.id);
        if (match) {
          const mod = gameModules.get(match.moduleId);
          if (mod) {
            socket.emit('game:public', mod.getPublicView(match.state));
            socket.emit('game:private', mod.getPrivateView(match.state, userId));
          }
        }
      }
    }

    socket.on('room:join', (payload: { code: string; ready?: boolean }, ack?: (r: any) => void) => {
      if (!userId) return ack?.({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Требуется вход' } });
      try {
        const room = joinRoom(userId, String(payload?.code || ''), !!payload?.ready);
        socket.join(`room:${room.id}`);
        const state = getRoomPublicState(room.id);
        io.to(`room:${room.id}`).emit('room:state', state);
        ack?.({ ok: true, room: state });
      } catch (e) {
        ack?.({ ok: false, error: errPayload(e) });
      }
    });

    socket.on('room:leave', (_p: any, ack?: (r: any) => void) => {
      if (!userId) return ack?.({ ok: true });
      const roomId = leaveRoom(userId);
      if (roomId) {
        socket.leave(`room:${roomId}`);
        const state = getRoomPublicState(roomId);
        if (state) io.to(`room:${roomId}`).emit('room:state', state);
      }
      ack?.({ ok: true });
    });

    socket.on('room:ready', (payload: { ready: boolean }, ack?: (r: any) => void) => {
      if (!userId) return ack?.({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Требуется вход' } });
      const room = getUserActiveRoom(userId);
      if (!room) return ack?.({ ok: false, error: { code: 'ROOM_NOT_FOUND', message: 'Нет активной комнаты' } });
      setRoomReady(room.id, userId, !!payload?.ready);
      const state = getRoomPublicState(room.id);
      io.to(`room:${room.id}`).emit('room:state', state);
      ack?.({ ok: true });
    });

    socket.on('game:action', (payload: { action: string; data: any }, ack?: (r: any) => void) => {
      if (!userId) return ack?.({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Требуется вход' } });
      const room = getUserActiveRoom(userId);
      if (!room) return ack?.({ ok: false, error: { code: 'ROOM_NOT_FOUND', message: 'Нет активной комнаты' } });
      if (room.status !== 'playing') return ack?.({ ok: false, error: { code: 'ROOM_STATUS_INVALID', message: 'Матч не активен' } });

      try {
        const res = handleGameAction(room.id, userId, payload.action, payload.data);
        const mod = gameModules.get(room.game_module_id)!;

        // Единая рассылка состояния, событий и итогов (награды, ставки, MVP)
        broadcastMatchUpdate(room.id, room.game_module_id, res.state, res.events, res.ended);

        ack?.({ ok: true });
      } catch (e) {
        ack?.({ ok: false, error: errPayload(e) });
      }
    });

    // ==================== СТАВКИ НАБЛЮДАТЕЛЕЙ ====================
    socket.on('bet:place', (payload: { prediction: string; stake: number }, ack?: (r: any) => void) => {
      if (!userId) return ack?.({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Требуется вход' } });
      const room = getUserActiveRoom(userId);
      if (!room || room.status !== 'playing') {
        return ack?.({ ok: false, error: { code: 'ROOM_STATUS_INVALID', message: 'Матч не активен' } });
      }
      const match = activeMatches.get(room.id);
      if (!match) return ack?.({ ok: false, error: { code: 'ROOM_STATUS_INVALID', message: 'Матч не активен' } });

      try {
        const prediction = payload?.prediction === 'mafia' ? 'mafia' : 'town';
        // Ставки настраиваются в лобби: проценты/минимум/максимум из settings_json комнаты
        const roomSettings = room.settings_json ? JSON.parse(room.settings_json) : null;
        const bet = placeBet(room.id, userId, prediction, Number(payload?.stake) || 0, match, roomSettings);
        const balance = getBalance(userId);
        io.to(`user:${userId}`).emit('balance:update', { balance });
        const nick = (db.prepare('SELECT nickname FROM users WHERE id = ?').get(userId) as any)?.nickname || '?';
        io.to(`room:${room.id}`).emit('bet:placed', {
          roomId: room.id,
          matchId: match.matchId,
          userId,
          nickname: nick,
          prediction: bet.prediction,
          stake: bet.stake,
        });
        ack?.({ ok: true, bet });
      } catch (e) {
        ack?.({ ok: false, error: errPayload(e) });
      }
    });

    // ==================== ПРОГНОЗЫ РОЛЕЙ («Амир — мафия») ====================
    socket.on('prediction:place', (payload: { targetUserId: number; guessedRole: string }, ack?: (r: any) => void) => {
      if (!userId) return ack?.({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Требуется вход' } });
      const room = getUserActiveRoom(userId);
      if (!room || room.status !== 'playing') {
        return ack?.({ ok: false, error: { code: 'ROOM_STATUS_INVALID', message: 'Матч не активен' } });
      }
      const match = activeMatches.get(room.id);
      if (!match) return ack?.({ ok: false, error: { code: 'ROOM_STATUS_INVALID', message: 'Матч не активен' } });

      try {
        const pred = placePrediction(
          room.id, userId,
          Number(payload?.targetUserId) || 0,
          String(payload?.guessedRole || ''),
          match,
        );
        const ann = predictionAnnouncement(pred);
        // Прогноз публичный — вся комната видит обвинение (драма дня на ТВ)
        if (ann) io.to(`room:${room.id}`).emit('prediction:made', ann);
        const balance = getBalance(userId);
        io.to(`user:${userId}`).emit('balance:update', { balance });
        ack?.({ ok: true, prediction: pred });
      } catch (e) {
        ack?.({ ok: false, error: errPayload(e) });
      }
    });

    socket.on('prediction:my', (_payload: any, ack?: (r: any) => void) => {
      if (!userId) return ack?.({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Требуется вход' } });
      const room = getUserActiveRoom(userId);
      if (!room) return ack?.({ ok: true, predictions: [] });
      const match = activeMatches.get(room.id);
      if (!match) return ack?.({ ok: true, predictions: [] });
      ack?.({ ok: true, predictions: getUserPredictions(match.matchId, userId) });
    });

    // ==================== ГОЛОСОВАНИЕ ЗА MVP ====================
    socket.on('awards:vote', (payload: { targetUserId: number }, ack?: (r: any) => void) => {
      if (!userId) return ack?.({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Требуется вход' } });
      // Комната не важна — сессия MVP ищется по участникам (матч уже завершён)
      let session: MvpSession | null = null;
      for (const s of mvpSessions.values()) {
        if (s.candidates.some(c => c.userId === userId)) { session = s; break; }
      }
      if (!session) return ack?.({ ok: false, error: { code: 'NOT_FOUND', message: 'Голосование за MVP не активно' } });

      const res = castMvpVote(session.roomId, userId, Number(payload?.targetUserId));
      if (!res.ok) return ack?.({ ok: false, error: { code: 'VALIDATION', message: res.error } });

      emitToRoom(session.roomId, 'match:awards:update', mvpView(session));
      ack?.({ ok: true });
    });

    socket.on('emote:send', (payload: { emoteId: string }, ack?: (r: any) => void) => {
      if (!userId) return ack?.({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Требуется вход' } });
      const room = getUserActiveRoom(userId);
      if (!room) return ack?.({ ok: false, error: { code: 'ROOM_NOT_FOUND', message: 'Нет активной комнаты' } });

      const hasEmote = db.prepare(`
        SELECT 1 FROM user_inventory ui JOIN items i ON i.id = ui.item_id
        WHERE ui.user_id = ? AND i.category = 'cosmetic_emote' LIMIT 1
      `).get(userId);
      if (!hasEmote) {
        return ack?.({ ok: false, error: { code: 'FORBIDDEN', message: 'Нет набора эмоций в инвентаре' } });
      }

      const nick = (db.prepare('SELECT nickname FROM users WHERE id = ?').get(userId) as any)?.nickname;
      const emoteId = String(payload?.emoteId || '😀').slice(0, 16);
      io.to(`room:${room.id}`).emit('emote:show', { userId, nickname: nick, emoteId });
      ack?.({ ok: true });
    });

    socket.on('mod:action', (payload: { type: string; data?: any }, ack?: (r: any) => void) => {
      if (!userId) return ack?.({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Требуется вход' } });
      const room = getUserActiveRoom(userId);
      if (!room) return ack?.({ ok: false, error: { code: 'ROOM_NOT_FOUND', message: 'Нет активной комнаты' } });

      try {
        const action = { ...(payload?.data || {}), type: payload.type } as ModAction;
        const res = performModAction(room.id, userId, action);

        if (res.broadcast) io.to(`room:${room.id}`).emit(res.broadcast.event, res.broadcast.data);
        if (res.kickedUserId) {
          io.to(`user:${res.kickedUserId}`).emit('player:kicked', { reason: 'mod_kick' });
          if (res.roomState) io.to(`room:${room.id}`).emit('room:state', res.roomState);
        }
        if (res.roomClosed) io.to(`room:${room.id}`).emit('room:closed', { reason: 'mod_closed' });
        ack?.({ ok: true });
      } catch (e) {
        ack?.({ ok: false, error: errPayload(e) });
      }
    });

    socket.on('tv:subscribe', (payload: { roomId?: number | null }, ack?: (r: any) => void) => {
      for (const r of socket.rooms) {
        if (r.startsWith('room:')) socket.leave(r);
      }
      if (payload?.roomId) {
        const state = getRoomPublicState(payload.roomId);
        if (state) {
          socket.join(`room:${payload.roomId}`);
          socket.emit('room:state', state);
          const match = activeMatches.get(payload.roomId);
          if (match) {
            const mod = gameModules.get(match.moduleId);
            if (mod) socket.emit('game:public', mod.getPublicView(match.state));
          }
        }
      }
      ack?.({ ok: true });
    });

    socket.on('disconnect', () => {
      if (!userId) return;
      const set = onlineUsers.get(userId);
      if (set) {
        set.delete(socket.id);
        if (set.size === 0) onlineUsers.delete(userId);
      }
      const room = getUserActiveRoom(userId);
      if (room) {
        const state = getRoomPublicState(room.id);
        if (state) io.to(`room:${room.id}`).emit('room:state', state);
      }
    });
  });

  return io;
}

function errPayload(e: any) {
  if (e instanceof AppError) return { code: e.code, message: e.message, details: e.details };
  return { code: 'INTERNAL', message: e?.message || 'Ошибка' };
}