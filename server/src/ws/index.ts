import type { Server as HttpServer } from 'node:http';
import { Server, Socket } from 'socket.io';
import { resolveSession } from '../auth/session.ts';
import { db } from '../db/db.ts';
import {
  joinRoom, leaveRoom, setRoomReady, getRoomPublicState, getUserActiveRoom,
  onlineUsers, handleGameAction, handleGameInput, activeMatches, gameModules,
  broadcastMatchUpdate, restartRoom, getUserFinishedRoom, setRoomTeam,
} from '../rooms/manager.ts';
import { performModAction, type ModAction } from '../rooms/moderation.ts';
import { getBalance } from '../economy/wallet.ts';
import { placeBet } from '../bets/index.ts';
import { placePrediction, predictionAnnouncement, getUserPredictions } from '../predictions/index.ts';
import { AppError } from '../utils/errors.ts';
import { isAllowedOrigin } from '../net.ts';
import { env } from '../env.ts';
import { buildTournamentBoards } from '../tournaments/manager.ts';

// ==================== WS DEBUG LOGGING ====================
// Компактные in/out логи одной строкой. Не логируем содержимое payload'ов
// (роли и приватные игровые данные не должны попадать в логи).
// Шумные tick-driven события состояния не логируем вовсе.
const SKIP_OUT_LOG = new Set(['game:public', 'game:private', 'game:event']);

function inSummary(event: string, p: any): string {
  switch (event) {
    case 'room:join': return `code=${p?.code ?? '?'}`;
    case 'room:ready': return `ready=${p?.ready ? 1 : 0}`;
    case 'game:action': return `action=${p?.action ?? '?'}`;
    case 'bet:place': return `prediction=${p?.prediction ?? '?'} stake=${Number(p?.stake) || 0}`;
    case 'prediction:place': return `target=${p?.targetUserId ?? '?'}`;
    case 'emote:send': return `emote=${String(p?.emoteId ?? '?').slice(0, 16)}`;
    case 'room:team': return `team=${String(p?.team ?? 'auto')}${p?.userId ? ` userId=${p.userId}` : ''}`;
    case 'mod:action': return `type=${p?.type ?? '?'}`;
    case 'tv:subscribe': return `roomId=${p?.roomId ?? 'null'}`;
    case 'tv:tournament': return `tournamentId=${p?.tournamentId ?? 'null'}`;
    default: return '';
  }
}

function wsLogIn(wsDebug: boolean, event: string, summary: string, userId: number | null): void {
  if (!wsDebug) return;
  const u = userId != null ? ` userId=${userId}` : ' userId=anon';
  console.log(`[ws] in ${event}${summary ? ` ${summary}` : ''}${u}`);
}

function wsLogOut(wsDebug: boolean, event: string, room: string | null): void {
  if (!wsDebug || SKIP_OUT_LOG.has(event)) return;
  const r = !room ? ''
    : room.startsWith('room:') ? ` room=${room.slice(5)}`
    : ` to=${room}`;
  console.log(`[ws] out ${event}${r}`);
}

interface AuthedSocket extends Socket {
  userId: number | null;
  sessionId: number | null;
}

// Бесплатные базовые реакции: доступны всем игрокам без покупки набора эмоций
// (список синхронизирован с DEFAULT_EMOTES в clients/play)
const FREE_EMOTES = ['😀', '😂', '😢', '🔥', '👍', '❤️', '😱', '👏'];
// Анти-спам реакций: последний момент отправки на пользователя
const lastEmoteAt = new Map<number, number>();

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
    const wsDebug = env.wsDebug;

    // in-лог: оборачиваем регистрацию обработчиков (логгирование не влияет на логику)
    const origOn = socket.on.bind(socket);
    (socket as any).on = (event: string, handler: (...args: any[]) => void) => {
      origOn(event, (...args: any[]) => {
        try { wsLogIn(wsDebug, event, inSummary(event, args[0]), userId); } catch { /* лог не должен ломать игру */ }
        return handler(...args);
      });
    };
    wsLogIn(wsDebug, 'connect', '', userId);

    // out-лог: emit через обёртку (event + room id, без payload)
    const emitOut = (room: string | null, event: string, data?: any) => {
      try { wsLogOut(wsDebug, event, room); } catch { /* лог не должен ломать игру */ }
      if (room) io.to(room).emit(event as any, data);
      else socket.emit(event as any, data);
    };

    if (userId) {
      if (!onlineUsers.has(userId)) onlineUsers.set(userId, new Set());
      onlineUsers.get(userId)!.add(socket.id);
      socket.join(`user:${userId}`);

      const room = getUserActiveRoom(userId) || getUserFinishedRoom(userId);
      if (room) {
        socket.join(`room:${room.id}`);
        emitOut(null, 'room:state', getRoomPublicState(room.id));
        const match = activeMatches.get(room.id);
        if (match) {
          const mod = gameModules.get(match.moduleId);
          if (mod) {
            emitOut(null, 'game:public', mod.getPublicView(match.state));
            emitOut(null, 'game:private', mod.getPrivateView(match.state, userId));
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
        emitOut(`room:${room.id}`, 'room:state', state);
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
        if (state) emitOut(`room:${roomId}`, 'room:state', state);
      }
      ack?.({ ok: true });
    });

    // Выбор команды в лобби («Танки» и другие командные игры): себе — любой игрок, другим — модератор комнаты
    socket.on('room:team', (payload: { team?: 'red' | 'blue' | null; userId?: number }, ack?: (r: any) => void) => {
      if (!userId) return ack?.({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Требуется вход' } });
      const room = getUserActiveRoom(userId);
      if (!room) return ack?.({ ok: false, error: { code: 'ROOM_NOT_FOUND', message: 'Нет активной комнаты' } });
      const team = payload?.team === 'red' || payload?.team === 'blue' ? payload.team : null;
      const target = Number.isInteger(payload?.userId) && payload!.userId! > 0 ? payload!.userId! : userId;
      try {
        const state = setRoomTeam(room.id, userId, target, team);
        emitOut(`room:${room.id}`, 'room:state', state);
        ack?.({ ok: true, room: state });
      } catch (e) {
        ack?.({ ok: false, error: errPayload(e) });
      }
    });

    socket.on('room:ready', (payload: { ready: boolean }, ack?: (r: any) => void) => {
      if (!userId) return ack?.({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Требуется вход' } });
      const room = getUserActiveRoom(userId);
      if (!room) return ack?.({ ok: false, error: { code: 'ROOM_NOT_FOUND', message: 'Нет активной комнаты' } });
      setRoomReady(room.id, userId, !!payload?.ready);
      const state = getRoomPublicState(room.id);
      emitOut(`room:${room.id}`, 'room:state', state);
      ack?.({ ok: true });
    });

    // Джойстик («Танки»): быстрый вход без подтверждения; состояние придёт тиком (50 Гц)
    socket.on('game:input', (payload: { input: any } = { input: null }) => {
      if (!userId) return;
      const room = getUserActiveRoom(userId);
      if (!room || room.status !== 'playing') return;
      try { handleGameInput(room.id, userId, payload?.input); } catch (e) { console.error('[game:input]', e); }
    });

    socket.on('game:action', (payload: { action: string; data: any }, ack?: (r: any) => void) => {
      if (!userId) return ack?.({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Требуется вход' } });
      const room = getUserActiveRoom(userId);
      if (!room) return ack?.({ ok: false, error: { code: 'ROOM_NOT_FOUND', message: 'Нет активной комнаты' } });
      if (room.status !== 'playing') return ack?.({ ok: false, error: { code: 'ROOM_STATUS_INVALID', message: 'Матч не активен' } });

      try {
        const res = handleGameAction(room.id, userId, payload.action, payload.data);
        const mod = gameModules.get(room.game_module_id)!;

        // Единая рассылка состояния, событий и итогов (награды, ставки, MVP);
        // ошибки действия уходят только самому игроку
        broadcastMatchUpdate(room.id, room.game_module_id, res.state, res.events, res.ended, userId);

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
        emitOut(`user:${userId}`, 'balance:update', { balance });
        const nick = (db.prepare('SELECT nickname FROM users WHERE id = ?').get(userId) as any)?.nickname || '?';
        emitOut(`room:${room.id}`, 'bet:placed', {
          roomId: room.id,
          matchId: match.matchId,
          userId,
          nickname: nick,
          prediction: bet.prediction,
          stake: bet.stake,
          payoutPct: bet.payoutPct,
          dayNumber: bet.dayNumber,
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
        if (ann) emitOut(`room:${room.id}`, 'prediction:made', ann);
        const balance = getBalance(userId);
        emitOut(`user:${userId}`, 'balance:update', { balance });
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

    // ==================== РЕВАНШ (вернуться в лобби и сыграть ещё раз) ====================
    // Комната уже завершена — любой её участник может предложить реванш:
    // все возвращаются в лобби, готовятся заново и ведущий стартует матч.
    socket.on('room:rematch', (_payload: any, ack?: (r: any) => void) => {
      if (!userId) return ack?.({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Требуется вход' } });
      // Комната завершена — она уже не «активная», ищем её среди завершённых
      const room = getUserFinishedRoom(userId);
      if (!room) return ack?.({ ok: false, error: { code: 'ROOM_NOT_FOUND', message: 'Нет завершённой комнаты' } });
      try {
        restartRoom(room.id);
        socket.join(`room:${room.id}`);
        const state = getRoomPublicState(room.id);
        emitOut(`room:${room.id}`, 'room:state', state);
        emitOut(`room:${room.id}`, 'room:rematch', { roomId: room.id, byUserId: userId });
        ack?.({ ok: true, room: state });
      } catch (e) {
        ack?.({ ok: false, error: errPayload(e) });
      }
    });

    socket.on('emote:send', (payload: { emoteId: string }, ack?: (r: any) => void) => {
      if (!userId) return ack?.({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Требуется вход' } });
      const room = getUserActiveRoom(userId);
      if (!room) return ack?.({ ok: false, error: { code: 'ROOM_NOT_FOUND', message: 'Нет активной комнаты' } });

      // Анти-спам: не чаще одного раз в 1.2 секунды на игрока
      const last = lastEmoteAt.get(userId) || 0;
      if (Date.now() - last < 1200) return ack?.({ ok: true, throttled: true });
      lastEmoteAt.set(userId, Date.now());

      const nick = (db.prepare('SELECT nickname FROM users WHERE id = ?').get(userId) as any)?.nickname;
      const emoteId = String(payload?.emoteId || '😀').slice(0, 16);
      // Базовый набор — бесплатный у каждого; платный «набор эмоций» расширяет палитру
      if (!FREE_EMOTES.includes(emoteId)) {
        const hasEmote = db.prepare(`
          SELECT 1 FROM user_inventory ui JOIN items i ON i.id = ui.item_id
          WHERE ui.user_id = ? AND i.category = 'cosmetic_emote' LIMIT 1
        `).get(userId);
        if (!hasEmote) {
          return ack?.({ ok: false, error: { code: 'FORBIDDEN', message: 'Нет набора эмоций в инвентаре' } });
        }
      }
      emitOut(`room:${room.id}`, 'emote:show', { userId, nickname: nick, emoteId });
      ack?.({ ok: true });
    });

    socket.on('mod:action', (payload: { type: string; data?: any }, ack?: (r: any) => void) => {
      if (!userId) return ack?.({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Требуется вход' } });
      const room = getUserActiveRoom(userId);
      if (!room) return ack?.({ ok: false, error: { code: 'ROOM_NOT_FOUND', message: 'Нет активной комнаты' } });

      try {
        const action = { ...(payload?.data || {}), type: payload.type } as ModAction;
        const res = performModAction(room.id, userId, action);

        if (res.broadcast) emitOut(`room:${room.id}`, res.broadcast.event, res.broadcast.data);
        if (res.kickedUserId) {
          emitOut(`user:${res.kickedUserId}`, 'player:kicked', { reason: 'mod_kick' });
          if (res.roomState) emitOut(`room:${room.id}`, 'room:state', res.roomState);
        }
        if (res.roomClosed) emitOut(`room:${room.id}`, 'room:closed', { reason: 'mod_closed' });
        ack?.({ ok: true });
      } catch (e) {
        ack?.({ ok: false, error: errPayload(e) });
      }
    });

    // Подписки независимы: комната стола (room:*) и обзор турнира (tournament:*) живут рядом —
    // экран партии с открытым обзором «Доски турнира» должен получать и ходы комнаты, и сводку досок.
    socket.on('tv:subscribe', (payload: { roomId?: number | null }, ack?: (r: any) => void) => {
      for (const r of socket.rooms) {
        if (r.startsWith('room:') || r.startsWith('tv:')) socket.leave(r);
      }
      if (payload?.roomId) {
        const state = getRoomPublicState(payload.roomId);
        if (state) {
          socket.join(`room:${payload.roomId}`);
          // отдельная комната ТВ: тяжёлые снимки реального времени («Танки») уходят только сюда
          socket.join(`tv:${payload.roomId}`);
          emitOut(null, 'room:state', state);
          const match = activeMatches.get(payload.roomId);
          if (match) {
            const mod = gameModules.get(match.moduleId);
            if (mod) emitOut(null, 'game:public', mod.getPublicView(match.state));
          }
        }
      }
      ack?.({ ok: true });
    });

    // ==================== ТВ-ОБЗОР ТУРНИРА (все доски текущего тура) ====================
    // tournamentId: null — отключиться от обзора. Дальше доски обновляются сами:
    // событие tournament:boards приходит при каждом обновлении любой доски тура.
    // Выход из эфира (tournamentId: null) НЕ отписывает от комнаты: иначе экран стола,
    // открытый кнопкой «Открыть стол на ТВ», замирал на снимке момента подписки
    socket.on('tv:tournament', (payload: { tournamentId?: number | null }, ack?: (r: any) => void) => {
      for (const r of socket.rooms) {
        if (r.startsWith('tournament:')) socket.leave(r);
      }
      const tournamentId = Number(payload?.tournamentId);
      let boards: any = null;
      if (payload?.tournamentId != null && Number.isFinite(tournamentId) && tournamentId > 0) {
        socket.join(`tournament:${tournamentId}`);
        boards = buildTournamentBoards(tournamentId);
        if (boards) emitOut(null, 'tournament:boards', boards);
      }
      ack?.({ ok: true, boards });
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
        if (state) emitOut(`room:${room.id}`, 'room:state', state);
      }
    });
  });

  return io;
}

function errPayload(e: any) {
  if (e instanceof AppError) return { code: e.code, message: e.message, details: e.details };
  return { code: 'INTERNAL', message: e?.message || 'Ошибка' };
}