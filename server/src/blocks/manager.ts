import { db, now } from '../db/db.ts';

export interface ActiveBlock {
  id: number;
  untilAt: number | null;
  reason: string;
}

export function getActiveBlock(userId: number): ActiveBlock | null {
  const row = db.prepare(`
    SELECT id, until_at, reason FROM user_blocks
    WHERE user_id = ? AND revoked_at IS NULL
    ORDER BY id DESC LIMIT 1
  `).get(userId) as { id: number; until_at: number | null; reason: string } | undefined;
  return row ? { id: row.id, untilAt: row.until_at, reason: row.reason } : null;
}

export function applyAutoUnblock(userId: number): boolean {
  const ts = now();
  const blocks = db.prepare(`
    SELECT id, until_at FROM user_blocks
    WHERE user_id = ? AND revoked_at IS NULL
  `).all(userId) as { id: number; until_at: number | null }[];

  // Несогласованное состояние: статус blocked, но записей блокировки нет
  if (blocks.length === 0) {
    const res = db.prepare("UPDATE users SET status = 'active' WHERE id = ? AND status = 'blocked'").run(userId);
    return res.changes > 0;
  }

  let unblocked = false;
  for (const b of blocks) {
    if (b.until_at !== null && b.until_at <= ts) {
      db.prepare('UPDATE user_blocks SET revoked_at = ? WHERE id = ?').run(ts, b.id);
      unblocked = true;
    }
  }

  if (unblocked) {
    const remaining = db.prepare(
      'SELECT 1 FROM user_blocks WHERE user_id = ? AND revoked_at IS NULL LIMIT 1',
    ).get(userId);
    if (!remaining) {
      db.prepare("UPDATE users SET status = 'active' WHERE id = ?").run(userId);
    }
  }
  return unblocked;
}

export function blockUser(userId: number, reason: string, untilAt: number | null, adminId: number): void {
  const ts = now();
  db.prepare("UPDATE users SET status = 'blocked' WHERE id = ?").run(userId);
  db.prepare(`
    INSERT INTO user_blocks (user_id, reason, until_at, created_by, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(userId, reason, untilAt, adminId, ts);

  // Кикнуть из всех активных комнат
  const rooms = db.prepare(
    'SELECT room_id FROM room_players WHERE user_id = ? AND left_at IS NULL',
  ).all(userId) as { room_id: number }[];
  for (const r of rooms) {
    db.prepare('UPDATE room_players SET left_at = ? WHERE room_id = ? AND user_id = ?')
      .run(ts, r.room_id, userId);
  }
}

export function unblockUser(userId: number, adminId: number): number {
  const ts = now();
  const res = db.prepare(`
    UPDATE user_blocks SET revoked_at = ?, revoked_by = ?
    WHERE user_id = ? AND revoked_at IS NULL
  `).run(ts, adminId, userId);
  db.prepare("UPDATE users SET status = 'active' WHERE id = ?").run(userId);
  return res.changes;
}