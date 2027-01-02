import { Router } from 'express';
import { z } from 'zod';
import { uploadsRouter } from '../uploads/routes.ts';
import { db, now } from '../db/db.ts';
import { wipeRouter } from './wipe.ts';
import { config } from '../config.ts';
import { verifyPin, generateTempPin, hashPin } from '../auth/pin.ts';
import {
  createAdminSession, revokeAdminSession, resolveAdminSession, revokeAllUserSessions,
} from '../auth/session.ts';
import { requireAdmin } from '../auth/middleware.ts';
import {
  listRooms, createRoom, closeRoom, setActiveRoom, getRoomPublicState,
  startMatch, restartRoom, updateRoomSettings, activeMatches, emitToRoom, setRoomTeam,
} from '../rooms/manager.ts';
import { setMatchPaused } from '../rooms/moderation.ts';
import { getBalance, credit, debit } from '../economy/wallet.ts';
import { AppError } from '../utils/errors.ts';
import { roomModeratorsRouter } from './room-moderators.ts';
import { adminItemsRouter } from './items.ts';
import { adminCasesRouter } from './cases.ts';
import { adminPromosRouter } from './promos.ts';
import { confirmationRouter } from './confirmation.ts';
import { bulkRouter } from './bulk.ts';
import { revertsRouter } from './reverts.ts';
import { authSettingsRouter } from './auth-settings.ts';
import { historyExtraRouter } from './history-extra.ts';
import { blocksRouter } from './blocks.ts';
import { nicknameRequestsRouter } from './nickname-requests.ts';
import { accountsRouter } from './accounts.ts';
import { consumeConfirmation } from '../confirmation/codes.ts';
import { backupsRouter } from './backups.ts';
import { buildAdminOverview } from './overview-rich.ts';
import { adminBazaarRouter } from './bazaar.ts';
import { adminTournamentsRouter } from './tournaments.ts';
import { adminCollectiveCasesRouter } from './collective-cases.ts';
import { adminAchievementsRouter } from './achievements.ts';
import { adminAnalyticsRouter } from '../analytics/routes.ts';
import { adminGuidesRouter } from '../guides/admin.ts';
import { adminAwardsRouter } from '../awards/admin.ts';
import { adminBetsRouter } from '../bets/admin.ts';
import { appearanceSettingsRouter } from './appearance-settings.ts';
import { adminTanksRouter } from '../tanks/garage.ts';
import { queryChronicle } from '../chronicle/index.ts';

export const adminRouter = Router();

adminRouter.use('/items', adminItemsRouter);
adminRouter.use('/room-moderators', roomModeratorsRouter);
adminRouter.use('/backups', backupsRouter);
adminRouter.use('/cases', adminCasesRouter);
adminRouter.use('/promos', adminPromosRouter);
adminRouter.use('/confirmation', confirmationRouter);
adminRouter.use('/bulk', bulkRouter);
adminRouter.use('/bazaar', adminBazaarRouter);
adminRouter.use('/tournaments', adminTournamentsRouter);
adminRouter.use('/collective-cases', adminCollectiveCasesRouter);
adminRouter.use('/achievements', adminAchievementsRouter);
adminRouter.use('/guides', adminGuidesRouter);
adminRouter.use('/awards-config', adminAwardsRouter);
adminRouter.use('/bets-config', adminBetsRouter);
adminRouter.use('/analytics', adminAnalyticsRouter);
adminRouter.use('/reverts', revertsRouter);
adminRouter.use('/settings/auth', authSettingsRouter);
adminRouter.use('/settings/appearance', appearanceSettingsRouter);
adminRouter.use('/tanks', adminTanksRouter);
adminRouter.use('/blocks', blocksRouter);
adminRouter.use('/nickname-requests', nicknameRequestsRouter);
adminRouter.use('/accounts', accountsRouter);
adminRouter.use('/uploads', uploadsRouter);
adminRouter.use('/wipe', wipeRouter);

function setAdminCookie(res: any, token: string) {
  res.cookie(config.adminCookie, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    path: '/',
    maxAge: 1000 * 60 * 60 * 24,
  });
}

adminRouter.post('/login', async (req, res, next) => {
  try {
    const body = z.object({ nickname: z.string(), pin: z.string() }).parse(req.body);
    const user = db.prepare('SELECT id, pin_hash, pin_plain, status FROM users WHERE nickname = ?').get(body.nickname) as
      | { id: number; pin_hash: string | null; pin_plain: string | null; status: string }
      | undefined;
    if (!user) throw new AppError('UNAUTHORIZED', 'Неверный ник или ПИН', 401);
    if (user.status !== 'active') throw new AppError('FORBIDDEN', 'Аккаунт неактивен', 403);

    const roles = (db.prepare(`
      SELECT r.code FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ?
    `).all(user.id) as { code: string }[]).map(r => r.code);
    if (!roles.includes('admin')) throw new AppError('FORBIDDEN', 'Нет прав администратора', 403);

    let ok = false;
    if (user.pin_hash) ok = await verifyPin(body.pin, user.pin_hash);
    else if (user.pin_plain) ok = user.pin_plain === body.pin;
    if (!ok) throw new AppError('UNAUTHORIZED', 'Неверный ПИН', 401);

    const sess = createAdminSession(user.id, req.ip || null);
    setAdminCookie(res, sess.token);
    res.json({ ok: true, admin: { userId: user.id, nickname: body.nickname } });
  } catch (e) { next(e); }
});

adminRouter.post('/logout', (req, res) => {
  const s = resolveAdminSession(req.headers.cookie);
  if (s) revokeAdminSession(s.sessionId);
  res.clearCookie(config.adminCookie, { path: '/' });
  res.json({ ok: true });
});

adminRouter.get('/me', requireAdmin, (req, res) => {
  res.json({ admin: req.adminUser });
});

adminRouter.get('/overview', requireAdmin, (_req, res) => {
  res.json(buildAdminOverview());
});

adminRouter.get('/users', requireAdmin, (req, res) => {
  const q = String(req.query.q || '').trim();
  const limit = Math.min(Number(req.query.limit || 50), 200);
  let rows;
  if (q) {
    rows = db.prepare(`
      SELECT u.id, u.nickname, u.status, u.created_at, u.last_seen_at,
        (SELECT balance FROM wallets WHERE user_id = u.id) as balance
      FROM users u WHERE u.nickname LIKE ? ORDER BY u.id DESC LIMIT ?
    `).all(`%${q}%`, limit);
  } else {
    rows = db.prepare(`
      SELECT u.id, u.nickname, u.status, u.created_at, u.last_seen_at,
        (SELECT balance FROM wallets WHERE user_id = u.id) as balance
      FROM users u ORDER BY u.id DESC LIMIT ?
    `).all(limit);
  }
  res.json({ users: rows });
});

adminRouter.get('/users/:id', requireAdmin, (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const user = db.prepare(`
      SELECT id, nickname, status, avatar_item_id, created_at, last_seen_at,
        failed_login_count, locked_until, must_change_pin
      FROM users WHERE id = ?
    `).get(id) as any;
    if (!user) throw new AppError('NOT_FOUND', 'Пользователь не найден', 404);

    const roles = (db.prepare(`
      SELECT r.code FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ?
    `).all(id) as { code: string }[]).map(r => r.code);

    const stats = db.prepare(`
      SELECT game_module_id, matches_played, wins, rating, updated_at
      FROM profile_stats WHERE user_id = ?
    `).all(id) as any[];

    res.json({
      user: {
        id: user.id, nickname: user.nickname, status: user.status,
        avatarItemId: user.avatar_item_id, createdAt: user.created_at,
        lastSeenAt: user.last_seen_at,
        failedLoginCount: user.failed_login_count,
        lockedUntil: user.locked_until,
        mustChangePin: user.must_change_pin === 1,
        balance: getBalance(id),
        roles,
      },
      stats: stats.map(s => ({
        gameModuleId: s.game_module_id,
        matchesPlayed: s.matches_played,
        wins: s.wins,
        winrate: s.matches_played > 0 ? s.wins / s.matches_played : 0,
        rating: s.rating,
      })),
    });
  } catch (e) { next(e); }
});

adminRouter.get('/users/:id/transactions', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const limit = Math.min(Number(req.query.limit || 100), 500);
  const rows = db.prepare(`
    SELECT id, amount, balance_after, reason, source_type, source_id, note, created_at
    FROM transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT ?
  `).all(id, limit) as any[];
  res.json({
    transactions: rows.map(r => ({
      id: r.id, amount: r.amount, balanceAfter: r.balance_after,
      reason: r.reason, sourceType: r.source_type, sourceId: r.source_id,
      note: r.note, createdAt: r.created_at,
    })),
  });
});

adminRouter.post('/users/:id/currency', requireAdmin, (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const body = z.object({
      amount: z.number().int(),
      reason: z.string().min(1).max(200),
      note: z.string().max(500).optional(),
      allowNegative: z.boolean().optional(),
    }).parse(req.body);

    const user = db.prepare('SELECT id FROM users WHERE id = ?').get(id);
    if (!user) throw new AppError('NOT_FOUND', 'Пользователь не найден', 404);

    const before = getBalance(id);
    let tx: any;
    const note = body.note ? `${body.reason}: ${body.note}` : body.reason;

    if (body.amount > 0) {
      tx = credit(id, body.amount, {
        reason: 'admin', sourceType: 'admin',
        adminId: req.adminUser!.userId, note,
      });
    } else if (body.amount < 0) {
      tx = debit(id, Math.abs(body.amount), {
        reason: 'admin', sourceType: 'admin',
        adminId: req.adminUser!.userId, note,
        allowNegative: body.allowNegative,
      });
    } else {
      throw new AppError('VALIDATION', 'Сумма не может быть 0', 422);
    }

    db.prepare(`
      INSERT INTO admin_audit_log (admin_id, action, target_type, target_id, before_json, after_json, reason, created_at)
      VALUES (?, 'currency_adjust', 'user', ?, ?, ?, ?, ?)
    `).run(
      req.adminUser!.userId, id,
      JSON.stringify({ balance: before }),
      JSON.stringify({ balance: tx.balanceAfter }),
      note, now(),
    );

    const io = (globalThis as any).__io;
    if (io) {
      io.to(`user:${id}`).emit('balance:update', { balance: tx.balanceAfter });
      io.to(`user:${id}`).emit('notification', {
        type: 'admin_currency',
        amount: tx.amount,
        text: tx.amount > 0
          ? `+${tx.amount} жьгъе от администратора`
          : `${tx.amount} жьгъе администратором`,
      });
    }

    res.json({ ok: true, balance: tx.balanceAfter, transaction: tx });
  } catch (e) { next(e); }
});

adminRouter.post('/users/:id/pin/reset', requireAdmin, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const user = db.prepare('SELECT id FROM users WHERE id = ?').get(id);
    if (!user) throw new AppError('NOT_FOUND', 'Пользователь не найден', 404);

    if (id === req.adminUser!.userId) {
      throw new AppError('FORBIDDEN', 'Нельзя сбросить ПИН самому себе из админки', 403);
    }

    const reason = String(req.body?.reason || '');
    const code = String(req.body?.confirmationCode || '');
    consumeConfirmation(req.adminUser!.userId, 'reset_pin', { userId: id, reason }, code);

    const tempPin = generateTempPin(4);
    const hash = await hashPin(tempPin);
    const ts = now();
    db.prepare('UPDATE users SET pin_hash = ?, pin_plain = NULL, must_change_pin = 1, pin_changed_at = ? WHERE id = ?')
      .run(hash, ts, id);
    revokeAllUserSessions(id);
    db.prepare(`
      INSERT INTO admin_audit_log (admin_id, action, target_type, target_id, reason, created_at)
      VALUES (?, 'reset_pin', 'user', ?, ?, ?)
    `).run(req.adminUser!.userId, id, reason, ts);

    res.json({ ok: true, tempPin });
  } catch (e) { next(e); }
});

adminRouter.post('/users/:id/case-limits', requireAdmin, (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const body = z.object({
      caseId: z.number().int(),
      dailyLimit: z.number().int().nullable(),
    }).parse(req.body);

    if (body.dailyLimit === null) {
      db.prepare('DELETE FROM user_case_limit_overrides WHERE user_id = ? AND case_id = ?')
        .run(id, body.caseId);
    } else {
      db.prepare(`
        INSERT INTO user_case_limit_overrides (user_id, case_id, daily_limit)
        VALUES (?, ?, ?)
        ON CONFLICT(user_id, case_id) DO UPDATE SET daily_limit = excluded.daily_limit
      `).run(id, body.caseId, body.dailyLimit);
    }
    res.json({ ok: true });
  } catch (e) { next(e); }
});

adminRouter.get('/rooms', requireAdmin, (_req, res) => {
  const rooms = listRooms();
  res.json({
    rooms: rooms.map((r: any) => {
      const st = getRoomPublicState(r.id);
      if (!st) return null;
      // ход боя для карточки комнаты: время, отсчёт, пауза и режим (только лёгкие поля)
      const m = activeMatches.get(r.id);
      if (m?.state && typeof m.state.timeLeft === 'number') {
        (st as any).match = {
          timeLeft: Math.round(m.state.timeLeft), countdownLeft: Math.round(m.state.countdownLeft || 0), elapsed: Math.round(m.state.elapsed || 0),
          paused: !!m.paused, gameMode: m.state.gameMode ?? null, status: m.state.status ?? 'playing',
        };
      }
      return st;
    }).filter(Boolean),
  });
});

/** Пауза/продолжение боя из панели ведущего */
adminRouter.post('/rooms/:id/pause', requireAdmin, (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const paused = req.body?.paused !== false;
    if (!activeMatches.has(id)) throw new AppError('ROOM_STATUS_INVALID', 'Матч не активен', 409);
    setMatchPaused(id, paused);
    emitToRoom(id, 'game:event', { type: paused ? 'paused' : 'resumed', data: { by: 'Ведущий' } });
    res.json({ ok: true, paused });
  } catch (e) { next(e); }
});

/** Расстановка игроков по командам из панели ведущего (лобби командных игр) */
adminRouter.patch('/rooms/:id/teams', requireAdmin, (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const body = z.object({ userId: z.number().int(), team: z.enum(['red', 'blue']).nullable() }).parse(req.body);
    const state = setRoomTeam(id, req.adminUser!.userId, body.userId, body.team, { admin: true });
    emitToRoom(id, 'room:state', state);
    res.json({ ok: true, room: state });
  } catch (e) { next(e); }
});

adminRouter.post('/rooms', requireAdmin, (req, res, next) => {
  try {
    const body = z.object({
      gameModuleId: z.string(),
      settings: z.record(z.any()).optional(),
    }).parse(req.body);
    const room = createRoom(body.gameModuleId, body.settings || {}, req.adminUser!.userId);
    res.json({ ok: true, room: getRoomPublicState(room.id) });
  } catch (e) { next(e); }
});

adminRouter.post('/rooms/:id/start', requireAdmin, (req, res, next) => {
  try {
    const id = Number(req.params.id);
    // Первое состояние партии (room:state + game:public + game:private) рассылает сам startMatch
    startMatch(id);
    res.json({ ok: true, room: getRoomPublicState(id) });
  } catch (e) { next(e); }
});

adminRouter.post('/rooms/:id/close', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  closeRoom(id, 'admin_closed');
  const io = (globalThis as any).__io;
  if (io) io.to(`room:${id}`).emit('room:closed', { reason: 'admin_closed' });
  res.json({ ok: true });
});

adminRouter.post('/rooms/:id/active', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  setActiveRoom(id);
  const io = (globalThis as any).__io;
  if (io) io.emit('tv:active-changed', { roomId: id });
  res.json({ ok: true });
});

adminRouter.post('/rooms/active/none', requireAdmin, (_req, res) => {
  setActiveRoom(null);
  const io = (globalThis as any).__io;
  if (io) io.emit('tv:active-changed', { roomId: null });
  res.json({ ok: true });
});

adminRouter.get('/modules', requireAdmin, (_req, res) => {
  const mods = db.prepare('SELECT * FROM game_modules ORDER BY name').all();
  res.json({ modules: mods });
});

adminRouter.get('/economy-rules', requireAdmin, (_req, res) => {
  const rules = db.prepare(`
    SELECT er.*, u.nickname as user_nick
    FROM economy_rules er
    LEFT JOIN users u ON u.id = er.user_id
    ORDER BY er.scope, er.event, er.id DESC
  `).all();
  res.json({ rules });
});

adminRouter.post('/economy-rules', requireAdmin, (req, res, next) => {
  try {
    const body = z.object({
      scope: z.enum(['global', 'game', 'user']),
      gameModuleId: z.string().nullable().optional(),
      userId: z.number().int().nullable().optional(),
      event: z.string().min(1).max(64),
      amount: z.number().int(),
    }).parse(req.body);

    if (body.scope === 'game' && !body.gameModuleId)
      throw new AppError('VALIDATION', 'Нужен gameModuleId', 422);
    if (body.scope === 'user' && !body.userId)
      throw new AppError('VALIDATION', 'Нужен userId', 422);

    const info = db.prepare(`
      INSERT INTO economy_rules (scope, game_module_id, user_id, event, amount, active, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, 1, ?, ?)
    `).run(
      body.scope, body.gameModuleId || null, body.userId || null,
      body.event, body.amount, req.adminUser!.userId, now(),
    );
    res.json({ ok: true, id: Number(info.lastInsertRowid) });
  } catch (e) { next(e); }
});

adminRouter.patch('/economy-rules/:id', requireAdmin, (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const body = z.object({
      amount: z.number().int().optional(),
      active: z.boolean().optional(),
    }).parse(req.body);

    const rule = db.prepare('SELECT * FROM economy_rules WHERE id = ?').get(id);
    if (!rule) throw new AppError('NOT_FOUND', 'Правило не найдено', 404);

    const sets: string[] = [];
    const vals: any[] = [];
    if (body.amount !== undefined) { sets.push('amount = ?'); vals.push(body.amount); }
    if (body.active !== undefined) { sets.push('active = ?'); vals.push(body.active ? 1 : 0); }
    if (!sets.length) { res.json({ ok: true }); return; }

    sets.push('updated_at = ?'); vals.push(now());
    vals.push(id);
    db.prepare(`UPDATE economy_rules SET ${sets.join(', ')} WHERE id = ?`).run(...vals);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

adminRouter.delete('/economy-rules/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM economy_rules WHERE id = ?').run(id);
  res.json({ ok: true });
});

adminRouter.get('/history/transactions', requireAdmin, (req, res) => {
  const limit = Math.min(Number(req.query.limit || 100), 500);
  const userId = req.query.userId ? Number(req.query.userId) : null;
  const reason = req.query.reason ? String(req.query.reason) : null;
  const from = req.query.from ? Number(req.query.from) : null;
  const to = req.query.to ? Number(req.query.to) : null;

  const where: string[] = [];
  const params: any[] = [];
  if (userId) { where.push('t.user_id = ?'); params.push(userId); }
  if (reason) { where.push('t.reason = ?'); params.push(reason); }
  if (from) { where.push('t.created_at >= ?'); params.push(from); }
  if (to) { where.push('t.created_at <= ?'); params.push(to); }

  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const rows = db.prepare(`
    SELECT t.*, u.nickname as user_nick, a.nickname as admin_nick
    FROM transactions t
    JOIN users u ON u.id = t.user_id
    LEFT JOIN users a ON a.id = t.admin_id
    ${whereSql}
    ORDER BY t.created_at DESC LIMIT ?
  `).all(...params, limit) as any[];

  res.json({
    transactions: rows.map(r => ({
      id: r.id, userId: r.user_id, userNick: r.user_nick,
      amount: r.amount, balanceAfter: r.balance_after,
      reason: r.reason, sourceType: r.source_type, sourceId: r.source_id,
      adminId: r.admin_id, adminNick: r.admin_nick,
      note: r.note, createdAt: r.created_at,
    })),
  });
});

adminRouter.get('/history/chronicle', requireAdmin, (req, res) => {
  const playerId = req.query.playerId ? Number(req.query.playerId) : null;
  res.json(queryChronicle({
    from: req.query.from ? Number(req.query.from) : null,
    to: req.query.to ? Number(req.query.to) : null,
    game: req.query.game ? String(req.query.game) : null,
    type: req.query.type ? String(req.query.type) : null,
    playerId,
    q: req.query.q ? String(req.query.q) : null,
    limit: Number(req.query.limit || 60),
    offset: Number(req.query.offset || 0),
  }));
});

adminRouter.use('/history', historyExtraRouter);

adminRouter.post('/session/end-all', requireAdmin, (req, res, next) => {
  try {
    const body = z.object({
      reason: z.string().min(3),
      confirmationCode: z.string(),
    }).parse(req.body);

    consumeConfirmation(
      req.adminUser!.userId,
      'end_all_sessions',
      { reason: body.reason },
      body.confirmationCode,
    );

    const ts = now();
    db.prepare('UPDATE user_sessions SET revoked_at = ? WHERE revoked_at IS NULL').run(ts);

    const activeRooms = db.prepare(
      "SELECT id FROM rooms WHERE status IN ('lobby','playing')"
    ).all() as { id: number }[];
    for (const r of activeRooms) closeRoom(r.id, 'session_ended');

    db.prepare(`
      INSERT INTO admin_audit_log (admin_id, action, target_type, reason, created_at)
      VALUES (?, 'end_all_sessions', 'system', ?, ?)
    `).run(req.adminUser!.userId, body.reason, ts);

    const io = (globalThis as any).__io;
    if (io) io.emit('session:end-all', { reason: body.reason });

    res.json({ ok: true, closedRooms: activeRooms.length });
  } catch (e) { next(e); }
});
adminRouter.post('/rooms/:id/restart', requireAdmin, (req, res, next) => {
  try {
    restartRoom(Number(req.params.id));
    res.json({ ok: true });
  } catch (e) { next(e); }
});

adminRouter.patch('/rooms/:id/settings', requireAdmin, (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const settings = req.body?.settings ?? req.body ?? {};
    updateRoomSettings(id, settings);
    res.json({ ok: true, room: getRoomPublicState(id) });
  } catch (e) { next(e); }
});