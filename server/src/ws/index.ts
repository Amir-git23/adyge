import type { Server as HttpServer } from 'node:http';
import { Server, Socket } from 'socket.io';
import { resolveSession } from '../auth/session.ts';
import { db } from '../db/db.ts';
import {
  joinRoom, leaveRoom, setRoomReady, getRoomPublicState, getUserActiveRoom,
  onlineUsers, handleGameAction, activeMatches, gameModules,
} from '../rooms/manager.ts';
import { performModAction, type ModAction } from '../rooms/moderation.ts';
import { getBalance } from '../economy/wallet.ts';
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

        io.to(`room:${room.id}`).emit('game:public', mod.getPublicView(res.state));

        for (const p of db.prepare('SELECT user_id FROM room_players WHERE room_id = ? AND left_at IS NULL').all(room.id) as { user_id: number }[]) {
          io.to(`user:${p.user_id}`).emit('game:private', mod.getPrivateView(res.state, p.user_id));
        }

        for (const ev of res.events) {
          io.to(`room:${room.id}`).emit('game:event', ev);
        }

        if (res.ended) {
          io.to(`room:${room.id}`).emit('game:finished', { results: res.ended.results });

          for (const rw of res.ended.rewards) {
            const balance = getBalance(rw.userId);
            io.to(`user:${rw.userId}`).emit('balance:update', { balance });
            if (rw.currency > 0) {
              io.to(`user:${rw.userId}`).emit('notification', {
                type: 'reward', amount: rw.currency,
                text: `+${rw.currency} жьгъе за матч`, breakdown: rw.breakdown,
              });
            }
          }

          for (const ua of res.ended.achievements) {
            for (const ach of ua.achievements) {
              io.to(`user:${ua.userId}`).emit('notification', {
                type: 'achievement', text: `Достижение: ${ach.name}`, achievement: ach,
              });
            }
          }

          // Анонс выбитого достижения на ТВ и всем в комнате
          for (const ma of res.ended.matchAchievements || []) {
            const nick = (db.prepare('SELECT nickname FROM users WHERE id = ?').get(ma.userId) as any)?.nickname || '?';
            io.to(`room:${room.id}`).emit('achievement:unlocked', {
              userId: ma.userId,
              nickname: nick,
              code: ma.code,
              name: ma.name,
              rarity: ma.rarity,
              rarityName: ma.rarityName,
              rarityColor: ma.rarityColor,
              icon: ma.icon,
              currency: ma.currency,
              matchId: ma.matchId,
            });
          }

          const roomState = getRoomPublicState(room.id);
          if (roomState) io.to(`room:${room.id}`).emit('room:state', roomState);
        }

        ack?.({ ok: true });
      } catch (e) {
        ack?.({ ok: false, error: errPayload(e) });
      }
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