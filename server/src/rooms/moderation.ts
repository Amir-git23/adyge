import { db, now } from '../db/db.ts';
import { AppError } from '../utils/errors.ts';
import { getModerator } from './moderators.ts';
import { getRoomById, getRoomPublicState, closeRoom, activeMatches, broadcastGameState } from './manager.ts';

export type ModAction =
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'kick'; userId: number }
  | { type: 'extend_timer'; seconds: number }
  | { type: 'close_room' };

export interface ModActionResult {
  broadcast?: { event: string; data: any };
  kickedUserId?: number;
  roomState?: any;
  roomClosed?: boolean;
}

export function isMatchPaused(roomId: number): boolean {
  const m = activeMatches.get(roomId);
  return !!m && m.paused === true;
}

export function setMatchPaused(roomId: number, paused: boolean): void {
  const m = activeMatches.get(roomId);
  if (m) m.paused = paused;
}

export function performModAction(roomId: number, actorUserId: number, action: ModAction): ModActionResult {
  const room = getRoomById(roomId);
  if (!room) throw new AppError('ROOM_NOT_FOUND', 'Комната не найдена', 404);

  const mod = getModerator(roomId, actorUserId);
  if (!mod) throw new AppError('FORBIDDEN', 'Нет прав модератора комнаты', 403);

  if (action.type === 'pause' || action.type === 'resume') {
    if (room.status !== 'playing') throw new AppError('ROOM_STATUS_INVALID', 'Матч не активен', 409);
    const paused = action.type === 'pause';
    setMatchPaused(roomId, paused);
    return {
      broadcast: {
        event: 'game:event',
        data: { type: paused ? 'paused' : 'resumed', data: { by: mod.nickname } },
      },
    };
  }

  if (action.type === 'kick') {
    if (action.userId === actorUserId) throw new AppError('VALIDATION', 'Нельзя кикнуть себя', 422);
    if (room.status === 'playing') {
      throw new AppError('VALIDATION', 'Кик во время матча не поддерживается', 422);
    }
    const inRoom = db.prepare('SELECT 1 FROM room_players WHERE room_id = ? AND user_id = ? AND left_at IS NULL')
      .get(roomId, action.userId);
    if (!inRoom) throw new AppError('VALIDATION', 'Игрок не в комнате', 422);

    db.prepare('UPDATE room_players SET left_at = ? WHERE room_id = ? AND user_id = ?')
      .run(now(), roomId, action.userId);
    db.prepare('DELETE FROM room_moderators WHERE room_id = ? AND user_id = ?').run(roomId, action.userId);

    return { kickedUserId: action.userId, roomState: getRoomPublicState(roomId) };
  }

  if (action.type === 'extend_timer') {
    if (room.status !== 'playing') throw new AppError('ROOM_STATUS_INVALID', 'Матч не активен', 409);
    // Реально продлеваем фазу: раньше событие было только «для вида», таймер не двигался
    const match = activeMatches.get(roomId);
    if (match && match.state && !match.state.finished) {
      const sec = Math.max(5, Math.min(300, Math.round(Number(action.seconds) || 30)));
      const base = Math.max(Number(match.state.phaseEndsAt) || 0, Date.now());
      match.state.phaseEndsAt = base + sec * 1000;
      broadcastGameState(roomId, (globalThis as any).__io);
      return {
        broadcast: {
          event: 'game:event',
          data: { type: 'timer_extended', data: { seconds: sec, by: mod.nickname } },
        },
      };
    }
    return {
      broadcast: {
        event: 'game:event',
        data: { type: 'timer_extended', data: { seconds: action.seconds, by: mod.nickname } },
      },
    };
  }

  if (action.type === 'close_room') {
    closeRoom(roomId, 'mod_closed');
    return { roomClosed: true };
  }

  throw new AppError('VALIDATION', 'Неизвестное действие', 422);
}