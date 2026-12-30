import { db, now, getSetting } from '../db/db.ts';
import { generateToken, sha256 } from './pin.ts';
import { config } from '../config.ts';
import { getCookie } from '../utils/cookie.ts';

export interface SessionInfo {
  sessionId: number;
  userId: number;
  expiresAt: number | null;
}

export function createSession(userId: number, deviceId: string | null, ip: string | null, deviceInfo: string | null): { token: string; sessionId: number } {
  const token = generateToken(32);
  const hash = sha256(token);
  const ts = now();
  const ttlHours = getSetting<number | null>('auth.session_ttl_hours');
  const expiresAt = ttlHours ? ts + ttlHours * 3600 * 1000 : null;
  const info = db.prepare(`
    INSERT INTO user_sessions (user_id, token_hash, device_id, device_info, ip, created_at, last_seen_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(userId, hash, deviceId, deviceInfo, ip, ts, ts, expiresAt);
  return { token, sessionId: Number(info.lastInsertRowid) };
}

export function resolveSession(cookieHeader: string | undefined): SessionInfo | null {
  const token = (() => {
    const cookies = (() => {
      const out: Record<string, string> = {};
      if (!cookieHeader) return out;
      for (const part of cookieHeader.split(';')) {
        const eq = part.indexOf('=');
        if (eq === -1) continue;
        out[part.slice(0, eq).trim()] = decodeURIComponent(part.slice(eq + 1).trim());
      }
      return out;
    })();
    return cookies[config.sessionCookie];
  })();
  if (!token) return null;
  const hash = sha256(token);
  const row = db.prepare(`
    SELECT id, user_id, expires_at FROM user_sessions
    WHERE token_hash = ? AND revoked_at IS NULL
  `).get(hash) as { id: number; user_id: number; expires_at: number | null } | undefined;
  if (!row) return null;
  const ts = now();
  if (row.expires_at !== null && row.expires_at < ts) return null;
  // Обновляем last_seen_at не чаще раза в 30 сек
  db.prepare(`
    UPDATE user_sessions SET last_seen_at = ?
    WHERE id = ? AND (? - last_seen_at) > 30000
  `).run(ts, row.id, ts);
  return { sessionId: row.id, userId: row.user_id, expiresAt: row.expires_at };
}

export function revokeSession(sessionId: number): void {
  db.prepare('UPDATE user_sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').run(now(), sessionId);
}

export function revokeAllUserSessions(userId: number): number {
  const info = db.prepare('UPDATE user_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(now(), userId);
  return info.changes;
}

// ---- Запоминание устройства: приложение входит без ника и ПИНа ----

export function issueRememberToken(userId: number, deviceId: string): string {
  const token = generateToken(32);
  db.prepare(`
    INSERT INTO user_remember (device_id, user_id, token_hash, created_at) VALUES (?,?,?,?)
    ON CONFLICT(device_id, user_id) DO UPDATE SET token_hash = excluded.token_hash, created_at = excluded.created_at
  `).run(deviceId, userId, sha256(token), now());
  return token;
}

export function consumeRememberToken(token: string): number | null {
  const row = db.prepare(`
    SELECT ur.user_id, u.status FROM user_remember ur JOIN users u ON u.id = ur.user_id
    WHERE ur.token_hash = ?
  `).get(sha256(token)) as { user_id: number; status: string } | undefined;
  if (!row || row.status !== 'active') return null;
  return row.user_id;
}

export function forgetRememberToken(userId: number, deviceId: string | null): void {
  if (!deviceId) return;
  db.prepare('DELETE FROM user_remember WHERE user_id = ? AND device_id = ?').run(userId, deviceId);
}

// ---- Admin sessions ----

export function createAdminSession(userId: number, ip: string | null): { token: string; sessionId: number } {
  const token = generateToken(32);
  const hash = sha256(token);
  const ts = now();
  const ttlMin = getSetting<number>('admin.session_ttl_minutes') || 240;
  const expiresAt = ts + ttlMin * 60 * 1000;
  const info = db.prepare(`
    INSERT INTO admin_sessions (user_id, token_hash, ip, created_at, last_seen_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(userId, hash, ip, ts, ts, expiresAt);
  return { token, sessionId: Number(info.lastInsertRowid) };
}

export function resolveAdminSession(cookieHeader: string | undefined): { sessionId: number; userId: number } | null {
  const token = getCookie({ headers: { cookie: cookieHeader } }, config.adminCookie);
  if (!token) return null;
  const hash = sha256(token);
  const row = db.prepare(`
    SELECT id, user_id, expires_at FROM admin_sessions
    WHERE token_hash = ? AND revoked_at IS NULL
  `).get(hash) as { id: number; user_id: number; expires_at: number | null } | undefined;
  if (!row) return null;
  const ts = now();
  if (row.expires_at !== null && row.expires_at < ts) return null;
  db.prepare('UPDATE admin_sessions SET last_seen_at = ? WHERE id = ?').run(ts, row.id);
  return { sessionId: row.id, userId: row.user_id };
}

export function revokeAdminSession(sessionId: number): void {
  db.prepare('UPDATE admin_sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').run(now(), sessionId);
}