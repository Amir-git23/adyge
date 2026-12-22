import { db, now, getSetting } from '../db/db.ts';

export function isLoginLocked(userId: number): { locked: boolean; until: number | null; attempts: number } {
  const row = db.prepare('SELECT failed_login_count, locked_until FROM users WHERE id = ?').get(userId) as
    | { failed_login_count: number; locked_until: number | null }
    | undefined;
  if (!row) return { locked: false, until: null, attempts: 0 };
  const ts = now();
  const locked = row.locked_until !== null && row.locked_until > ts;
  return { locked, until: row.locked_until, attempts: row.failed_login_count };
}

export function registerFailedLogin(
  userId: number,
  ip: string | null,
  deviceId: string | null,
  deviceInfo: string | null,
  reason: string,
): { locked: boolean; until: number | null } {
  const ts = now();
  const maxFailed = getSetting<number>('auth.max_failed') || 5;
  const lockMin = getSetting<number>('auth.lock_minutes') || 5;
  const row = db.prepare('SELECT failed_login_count FROM users WHERE id = ?').get(userId) as { failed_login_count: number } | undefined;
  const newCount = (row?.failed_login_count || 0) + 1;
  let lockedUntil: number | null = null;
  if (newCount >= maxFailed) {
    lockedUntil = ts + lockMin * 60 * 1000;
    db.prepare('UPDATE users SET failed_login_count = ?, locked_until = ? WHERE id = ?').run(0, lockedUntil, userId);
  } else {
    db.prepare('UPDATE users SET failed_login_count = ? WHERE id = ?').run(newCount, userId);
  }
  db.prepare(`
    INSERT INTO login_attempts (user_id, device_id, device_info, ip, success, reason, created_at)
    VALUES (?, ?, ?, ?, 0, ?, ?)
  `).run(userId, deviceId, deviceInfo, ip, reason, ts);
  return { locked: lockedUntil !== null, until: lockedUntil };
}

export function registerSuccessfulLogin(
  userId: number,
  ip: string | null,
  deviceId: string | null,
  deviceInfo: string | null,
): void {
  const ts = now();
  db.prepare('UPDATE users SET failed_login_count = 0, locked_until = NULL, last_seen_at = ? WHERE id = ?').run(ts, userId);
  db.prepare(`
    INSERT INTO login_attempts (user_id, device_id, device_info, ip, success, reason, created_at)
    VALUES (?, ?, ?, ?, 1, 'ok', ?)
  `).run(userId, deviceId, deviceInfo, ip, ts);
}

export function checkDeviceAccountLimit(deviceId: string): { count: number; limit: number; allowed: boolean } {
  const limit = getSetting<number>('auth.max_accounts_per_device') || 3;
  const row = db.prepare('SELECT COUNT(*) as c FROM device_accounts WHERE device_id = ?').get(deviceId) as { c: number };
  return { count: row.c, limit, allowed: row.c < limit };
}

export function linkDeviceAccount(deviceId: string, userId: number): void {
  const ts = now();
  db.prepare(`
    INSERT OR IGNORE INTO devices (id, first_seen_at, last_seen_at) VALUES (?, ?, ?)
  `).run(deviceId, ts, ts);
  db.prepare('UPDATE devices SET last_seen_at = ? WHERE id = ?').run(ts, deviceId);
  db.prepare(`
    INSERT OR IGNORE INTO device_accounts (device_id, user_id, first_login_at) VALUES (?, ?, ?)
  `).run(deviceId, userId, ts);
}