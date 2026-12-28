import crypto from 'node:crypto';
import { db, now } from '../db/db.ts';
import { AppError } from '../utils/errors.ts';

function stableStringify(obj: any): string {
  // undefined-ключи пропускаем — как JSON.stringify: клиент присылает payload через JSON,
  // где таких ключей нет, а сервер собирает объект литералом (ключ есть, значение undefined).
  if (obj === undefined) return 'undefined';
  if (obj === null || typeof obj !== 'object') return JSON.stringify(obj);
  if (Array.isArray(obj)) return '[' + obj.map(stableStringify).join(',') + ']';
  const keys = Object.keys(obj).filter(k => obj[k] !== undefined).sort();
  return '{' + keys.map(k => JSON.stringify(k) + ':' + stableStringify(obj[k])).join(',') + '}';
}

export function payloadHash(payload: any): string {
  return crypto.createHash('sha256').update(stableStringify(payload ?? {})).digest('hex');
}

export function requestConfirmation(adminId: number, action: string, payload: any): { code: string; expiresAt: number } {
  const code = String(100000 + crypto.randomInt(0, 900000));
  const ts = now();
  const expiresAt = ts + 60 * 1000;
  db.prepare(`
    INSERT INTO confirmation_codes (code, admin_id, action, payload_hash, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(code, adminId, action, payloadHash(payload), expiresAt, ts);
  return { code, expiresAt };
}

export function consumeConfirmation(
  adminId: number,
  action: string,
  payload: any,
  code: string,
  minAgeMs = 0,
): void {
  if (!code) throw new AppError('CONFIRMATION_REQUIRED', 'Требуется код подтверждения', 428);
  const hash = payloadHash(payload);
  const ts = now();
  const row = db.prepare(`
    SELECT id, expires_at, used_at, created_at FROM confirmation_codes
    WHERE admin_id = ? AND action = ? AND payload_hash = ? AND code = ?
    ORDER BY id DESC LIMIT 1
  `).get(adminId, action, hash, code) as any;
  if (!row) throw new AppError('CONFIRMATION_REQUIRED', 'Неверный код подтверждения', 428);
  if (row.used_at) throw new AppError('CONFIRMATION_EXPIRED', 'Код уже использован', 428);
  if (row.expires_at < ts) throw new AppError('CONFIRMATION_EXPIRED', 'Код истёк', 428);
  if (minAgeMs > 0 && ts - row.created_at < minAgeMs) {
    const wait = Math.ceil((minAgeMs - (ts - row.created_at)) / 1000);
    throw new AppError('CONFIRMATION_REQUIRED', `Подождите ${wait} сек. перед подтверждением`, 428);
  }
  db.prepare('UPDATE confirmation_codes SET used_at = ? WHERE id = ?').run(ts, row.id);
}