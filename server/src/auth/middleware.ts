import type { Request, Response, NextFunction } from 'express';
import { resolveSession, resolveAdminSession, type SessionInfo } from './session.ts';
import { db } from '../db/db.ts';
import { AppError, HttpStatus } from '../utils/errors.ts';
import type { SessionUser } from '../../../shared/src/index.ts';

declare global {
  namespace Express {
    interface Request {
      user?: SessionUser;
      sessionId?: number;
      adminUser?: SessionUser;
      adminSessionId?: number;
    }
  }
}

function loadSessionUser(userId: number): SessionUser | null {
  const row = db.prepare('SELECT id, nickname, status, must_change_pin FROM users WHERE id = ?').get(userId) as
    | { id: number; nickname: string; status: string; must_change_pin: number }
    | undefined;
  if (!row) return null;
  const roles = (db.prepare(`
    SELECT r.code FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ?
  `).all(userId) as { code: string }[]).map(r => r.code);
  return {
    userId: row.id,
    nickname: row.nickname,
    roles,
    status: row.status as any,
    mustChangePin: row.must_change_pin === 1,
  };
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const sess = resolveSession(req.headers.cookie);
  if (!sess) return next(new AppError('UNAUTHORIZED', 'Требуется вход', 401));
  const user = loadSessionUser(sess.userId);
  if (!user) return next(new AppError('UNAUTHORIZED', 'Сессия недействительна', 401));
  if (user.status === 'blocked') return next(new AppError('BLOCKED_ACCOUNT', 'Аккаунт заблокирован', 403));
  if (user.status === 'archived') return next(new AppError('UNAUTHORIZED', 'Аккаунт архивирован', 401));
  req.user = user;
  req.sessionId = sess.sessionId;
  next();
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction) {
  const sess = resolveAdminSession(req.headers.cookie);
  if (!sess) return next(new AppError('UNAUTHORIZED', 'Требуется вход в админку', 401));
  const user = loadSessionUser(sess.userId);
  if (!user || !user.roles.includes('admin')) return next(new AppError('FORBIDDEN', 'Нет прав администратора', 403));
  req.adminUser = user;
  req.adminSessionId = sess.sessionId;
  req.user = user;
  next();
}