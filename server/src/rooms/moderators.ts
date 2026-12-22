import { db, now } from '../db/db.ts';
import { AppError } from '../utils/errors.ts';

export type ModMode = 'player_mod' | 'observer_mod' | 'host';

export interface RoomModerator {
  userId: number;
  nickname: string;
  mode: ModMode;
  assignedAt: number;
}

export function listModerators(roomId: number): RoomModerator[] {
  const rows = db.prepare(`
    SELECT rm.user_id, rm.mode, rm.assigned_at, u.nickname
    FROM room_moderators rm JOIN users u ON u.id = rm.user_id
    WHERE rm.room_id = ? ORDER BY rm.assigned_at ASC
  `).all(roomId) as any[];
  return rows.map(r => ({
    userId: r.user_id, nickname: r.nickname, mode: r.mode, assignedAt: r.assigned_at,
  }));
}

export function getModerator(roomId: number, userId: number): RoomModerator | null {
  const r = db.prepare(`
    SELECT rm.user_id, rm.mode, rm.assigned_at, u.nickname
    FROM room_moderators rm JOIN users u ON u.id = rm.user_id
    WHERE rm.room_id = ? AND rm.user_id = ?
  `).get(roomId, userId) as any;
  if (!r) return null;
  return { userId: r.user_id, nickname: r.nickname, mode: r.mode, assignedAt: r.assigned_at };
}

export function assignModerator(roomId: number, userId: number, mode: string, assignedBy: number): void {
  if (!['player_mod', 'observer_mod', 'host'].includes(mode)) {
    throw new AppError('VALIDATION', 'Некорректный режим модератора', 422);
  }
  const inRoom = db.prepare('SELECT 1 FROM room_players WHERE room_id = ? AND user_id = ? AND left_at IS NULL')
    .get(roomId, userId);
  if (!inRoom) throw new AppError('VALIDATION', 'Игрок не в комнате', 422);

  db.prepare(`
    INSERT INTO room_moderators (room_id, user_id, mode, assigned_by, assigned_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(room_id, user_id) DO UPDATE SET
      mode = excluded.mode, assigned_by = excluded.assigned_by, assigned_at = excluded.assigned_at
  `).run(roomId, userId, mode, assignedBy, now());
}

export function removeModerator(roomId: number, userId: number): boolean {
  const r = db.prepare('DELETE FROM room_moderators WHERE room_id = ? AND user_id = ?').run(roomId, userId);
  return r.changes > 0;
}