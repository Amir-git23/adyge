import { Router } from 'express';
import { z } from 'zod';
import { db, now, tx, getSetting } from '../db/db.ts';
import { hashPin, verifyPin, generateTempPin } from './pin.ts';
import { consumeRememberToken, createSession, forgetRememberToken, issueRememberToken, revokeSession, resolveSession } from './session.ts';
import {
  isLoginLocked, registerFailedLogin, registerSuccessfulLogin,
  checkDeviceAccountLimit, linkDeviceAccount,
} from './limits.ts';
import { requireAuth } from './middleware.ts';
import { applyAutoUnblock, getActiveBlock } from '../blocks/manager.ts';
import { AppError, HttpStatus } from '../utils/errors.ts';
import { config } from '../config.ts';

export const authRouter = Router();

const NicknameSchema = z.string()
  .trim()
  .min(3, 'Ник: минимум 3 символа')
  .max(16, 'Ник: максимум 16 символов')
  .regex(/^[\p{L}\p{N}_]+$/u, 'Ник: буквы, цифры, _');

const PinSchema4 = z.string().regex(/^\d{4}$/);
const PasswordSchema8 = z.string().min(8).max(72);

function getAuthMode(): 'lan_pin' | 'strict' {
  return getSetting<'lan_pin' | 'strict'>('auth.mode') || 'lan_pin';
}

function validateCredential(mode: 'lan_pin' | 'strict', value: string): boolean {
  if (mode === 'lan_pin') return PinSchema4.safeParse(value).success;
  return PasswordSchema8.safeParse(value).success;
}

function setSessionCookie(res: any, token: string) {
  res.cookie(config.sessionCookie, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    maxAge: 1000 * 60 * 60 * 24 * 365,
    path: '/',
  });
}

function clearSessionCookie(res: any) {
  res.clearCookie(config.sessionCookie, { path: '/' });
}

authRouter.post('/register', async (req, res, next) => {
  try {
    const body = z.object({
      nickname: NicknameSchema,
      pin: z.string().min(4).max(72),
      deviceId: z.string().min(1).max(64),
    }).parse(req.body);

    const mode = getAuthMode();
    if (!validateCredential(mode, body.pin)) {
      throw new AppError('VALIDATION', mode === 'lan_pin'
        ? 'PIN должен быть 4 цифры'
        : 'Пароль должен быть не короче 8 символов', HttpStatus.VALIDATION);
    }

    const exists = db.prepare('SELECT id FROM users WHERE nickname = ?').get(body.nickname);
    if (exists) throw new AppError('CONFLICT', 'Ник уже занят', HttpStatus.CONFLICT);

    const limit = checkDeviceAccountLimit(body.deviceId);
    if (!limit.allowed) {
      throw new AppError('CONFLICT', `На это устройство уже зарегистрировано ${limit.limit} аккаунтов`, HttpStatus.CONFLICT);
    }

    const ts = now();
    const pinHash = await hashPin(body.pin);
    const pinPlain = mode === 'lan_pin' ? body.pin : null;

    const created = tx(() => {
      const info = db.prepare(`
        INSERT INTO users (nickname, status, pin_hash, pin_plain, pin_changed_at, must_change_pin, created_at)
        VALUES (?, 'active', ?, ?, ?, 0, ?)
      `).run(body.nickname, pinHash, pinPlain, ts, ts);
      const userId = Number(info.lastInsertRowid);

      const role = db.prepare("SELECT id FROM roles WHERE code = 'player'").get() as { id: number };
      db.prepare('INSERT INTO user_roles (user_id, role_id, granted_at) VALUES (?, ?, ?)').run(userId, role.id, ts);

      db.prepare('INSERT INTO wallets (user_id, balance, updated_at) VALUES (?, 0, ?)').run(userId, ts);

      db.prepare('INSERT INTO profile_stats (user_id, game_module_id, updated_at) VALUES (?, ?, ?)').run(userId, 'global', ts);

      return userId;
    });

    linkDeviceAccount(body.deviceId, created);
    registerSuccessfulLogin(created, req.ip || null, body.deviceId, req.headers['user-agent'] || null);

    const sess = createSession(created, body.deviceId, req.ip || null, req.headers['user-agent'] || null);
    setSessionCookie(res, sess.token);

    res.json({
      ok: true,
      remember: issueRememberToken(created, body.deviceId),
      user: { userId: created, nickname: body.nickname, roles: ['player'], status: 'active', mustChangePin: false },
    });
  } catch (e) { next(e); }
});

authRouter.post('/login', async (req, res, next) => {
  try {
    const body = z.object({
      nickname: z.string().trim().min(1),
      pin: z.string().min(1),
      deviceId: z.string().min(1).max(64),
    }).parse(req.body);

    const user = db.prepare('SELECT id, status, pin_hash, pin_plain, locked_until, failed_login_count FROM users WHERE nickname = ?').get(body.nickname) as
      | { id: number; status: string; pin_hash: string | null; pin_plain: string | null; locked_until: number | null; failed_login_count: number }
      | undefined;

    if (!user) {
      db.prepare(`
        INSERT INTO login_attempts (login_tried, device_id, device_info, ip, success, reason, created_at)
        VALUES (?, ?, ?, ?, 0, 'unknown_user', ?)
      `).run(body.nickname, body.deviceId, req.headers['user-agent'] || null, req.ip || null, now());
      throw new AppError('UNAUTHORIZED', 'Неверный ник или ПИН', 401);
    }

    if (user.status === 'blocked') {
      const unblocked = applyAutoUnblock(user.id);
      if (!unblocked) {
        const ab = getActiveBlock(user.id);
        const untilMsg = ab?.untilAt
          ? `до ${new Date(ab.untilAt).toLocaleString()}`
          : 'бессрочно';
        throw new AppError(
          'BLOCKED_ACCOUNT',
          `Аккаунт заблокирован ${untilMsg}. Причина: ${ab?.reason || 'не указана'}`,
          403,
          { untilAt: ab?.untilAt ?? null, reason: ab?.reason ?? null },
        );
      }
    }
    if (user.status === 'archived') {
      throw new AppError('UNAUTHORIZED', 'Аккаунт архивирован', 401);
    }

    const lock = isLoginLocked(user.id);
    if (lock.locked) {
      throw new AppError('LOCKED_LOGIN', 'Вход временно заблокирован', HttpStatus.LOCKED_LOGIN, { until: lock.until });
    }

    const mode = getAuthMode();
    let ok = false;
    if (user.pin_hash) ok = await verifyPin(body.pin, user.pin_hash);
    else if (mode === 'lan_pin' && user.pin_plain) ok = user.pin_plain === body.pin;

    if (!ok) {
      const r = registerFailedLogin(user.id, req.ip || null, body.deviceId, req.headers['user-agent'] || null, 'bad_pin');
      if (r.locked) {
        throw new AppError('LOCKED_LOGIN', 'Слишком много неудачных попыток', HttpStatus.LOCKED_LOGIN, { until: r.until });
      }
      throw new AppError('UNAUTHORIZED', 'Неверный ник или ПИН', 401);
    }

    registerSuccessfulLogin(user.id, req.ip || null, body.deviceId, req.headers['user-agent'] || null);
    linkDeviceAccount(body.deviceId, user.id);

    const sess = createSession(user.id, body.deviceId, req.ip || null, req.headers['user-agent'] || null);
    setSessionCookie(res, sess.token);

    const userRow = db.prepare('SELECT nickname, must_change_pin FROM users WHERE id = ?').get(user.id) as { nickname: string; must_change_pin: number };
    const roles = (db.prepare(`
      SELECT r.code FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ?
    `).all(user.id) as { code: string }[]).map(r => r.code);

    res.json({
      ok: true,
      remember: issueRememberToken(user.id, body.deviceId),
      user: {
        userId: user.id,
        nickname: userRow.nickname,
        roles,
        status: 'active',
        mustChangePin: userRow.must_change_pin === 1,
      },
    });
  } catch (e) { next(e); }
});

authRouter.post('/logout', (req, res) => {
  const sess = resolveSession(req.headers.cookie);
  if (sess) revokeSession(sess.sessionId);
  const deviceId = typeof req.body?.deviceId === 'string' ? req.body.deviceId.slice(0, 64) : null;
  if (sess) forgetRememberToken(sess.userId, deviceId);
  clearSessionCookie(res);
  res.json({ ok: true });
});

/** Автовход по токену запомненного устройства: приложение открывается сразу, без ника и ПИНа */
authRouter.post('/remember', async (req, res, next) => {
  try {
    const body = z.object({
      token: z.string().min(16).max(128),
      deviceId: z.string().min(1).max(64),
    }).parse(req.body);

    const userId = consumeRememberToken(body.token);
    if (!userId) throw new AppError('UNAUTHORIZED', 'Запомненный вход недействителен', 401);

    registerSuccessfulLogin(userId, req.ip || null, body.deviceId, req.headers['user-agent'] || null);
    linkDeviceAccount(body.deviceId, userId);
    const sess = createSession(userId, body.deviceId, req.ip || null, req.headers['user-agent'] || null);
    setSessionCookie(res, sess.token);

    const row = db.prepare('SELECT nickname, must_change_pin FROM users WHERE id = ?').get(userId) as { nickname: string; must_change_pin: number };
    const roles = (db.prepare(`
      SELECT r.code FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ?
    `).all(userId) as { code: string }[]).map(r => r.code);
    res.json({
      ok: true,
      user: { userId, nickname: row.nickname, roles, status: 'active', mustChangePin: !!row.must_change_pin },
    });
  } catch (e) { next(e); }
});

authRouter.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

authRouter.post('/me/pin', requireAuth, async (req, res, next) => {
  try {
    const body = z.object({
      oldPin: z.string().min(1),
      newPin: z.string().min(4).max(72),
    }).parse(req.body);

    const user = db.prepare('SELECT pin_hash, pin_plain FROM users WHERE id = ?').get(req.user!.userId) as
      | { pin_hash: string | null; pin_plain: string | null }
      | undefined;
    if (!user) throw new AppError('NOT_FOUND', 'Пользователь не найден', 404);

    const mode = getAuthMode();
    if (!validateCredential(mode, body.newPin)) {
      throw new AppError('VALIDATION', mode === 'lan_pin' ? 'PIN должен быть 4 цифры' : 'Пароль должен быть не короче 8 символов', HttpStatus.VALIDATION);
    }

    let ok = false;
    if (user.pin_hash) ok = await verifyPin(body.oldPin, user.pin_hash);
    else if (user.pin_plain) ok = user.pin_plain === body.oldPin;
    if (!ok) throw new AppError('UNAUTHORIZED', 'Неверный старый ПИН', 401);

    const ts = now();
    const newHash = await hashPin(body.newPin);
    const newPlain = mode === 'lan_pin' ? body.newPin : null;
    db.prepare('UPDATE users SET pin_hash = ?, pin_plain = ?, pin_changed_at = ?, must_change_pin = 0 WHERE id = ?')
      .run(newHash, newPlain, ts, req.user!.userId);

    res.json({ ok: true });
  } catch (e) { next(e); }
});

authRouter.get('/me/sessions', requireAuth, (req, res) => {
  const rows = db.prepare(`
    SELECT id, device_id, device_info, ip, created_at, last_seen_at, expires_at
    FROM user_sessions WHERE user_id = ? AND revoked_at IS NULL
    ORDER BY last_seen_at DESC
  `).all(req.user!.userId) as any[];
  res.json({ sessions: rows });
});

authRouter.delete('/me/sessions/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) throw new AppError('VALIDATION', 'Некорректный id', 422);
  db.prepare('UPDATE user_sessions SET revoked_at = ? WHERE id = ? AND user_id = ?')
    .run(now(), id, req.user!.userId);
  res.json({ ok: true });
});