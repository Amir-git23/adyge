import { Router } from 'express';
import { z } from 'zod';
import fs from 'node:fs';
import path from 'node:path';
import { requireAdmin } from '../auth/middleware.ts';
import { db, now, tx, ensureDefaultSettings, ensureRolesAndAdmin } from '../db/db.ts';
import { verifyPin } from '../auth/pin.ts';
import { requestConfirmation, consumeConfirmation } from '../confirmation/codes.ts';
import { createBackup } from '../backup/backup.ts';
import { ensureDefaultRules } from '../economy/rules.ts';
import { loadGameModules } from '../games/loader.ts';
import { AppError } from '../utils/errors.ts';
import { config } from '../config.ts';
import { activeMatches, onlineUsers, gameModules } from '../rooms/manager.ts';

export const wipeRouter = Router();
wipeRouter.use(requireAdmin);

const WIPE_PHRASE = 'СТЕРЕТЬ ВСЁ';
const MIN_AGE_MS = 5000;

const attempts = new Map<number, { count: number; until: number }>();

function checkRate(adminId: number) {
  const rec = attempts.get(adminId);
  const ts = now();
  if (rec && rec.until > ts) {
    const wait = Math.ceil((rec.until - ts) / 1000);
    throw new AppError('LOCKED_LOGIN', `Слишком много попыток. Подождите ${wait} сек.`, 429);
  }
}

function registerFail(adminId: number) {
  const rec = attempts.get(adminId) || { count: 0, until: 0 };
  rec.count += 1;
  if (rec.count >= 3) {
    rec.until = now() + 60 * 1000;
    rec.count = 0;
  }
  attempts.set(adminId, rec);
}

function resetRate(adminId: number) {
  attempts.delete(adminId);
}

async function verifyAdminPin(adminId: number, pin: string): Promise<boolean> {
  const row = db.prepare('SELECT pin_hash, pin_plain FROM users WHERE id = ?').get(adminId) as any;
  if (!row) return false;
  if (row.pin_hash) {
    try { return await verifyPin(pin, row.pin_hash); } catch { return false; }
  }
  return row.pin_plain === pin;
}

wipeRouter.post('/prepare', async (req, res, next) => {
  try {
    const body = z.object({
      pin: z.string().min(1),
      phrase: z.string().min(1),
      deleteUploads: z.boolean().optional(),
    }).parse(req.body);

    const adminId = req.adminUser!.userId;
    checkRate(adminId);

    const pinOk = await verifyAdminPin(adminId, body.pin);
    if (!pinOk) {
      registerFail(adminId);
      throw new AppError('UNAUTHORIZED', 'Неверный PIN администратора', 401);
    }

    if (body.phrase.trim().toUpperCase() !== WIPE_PHRASE) {
      registerFail(adminId);
      throw new AppError('VALIDATION', `Фраза должна быть точно: "${WIPE_PHRASE}"`, 422);
    }

    resetRate(adminId);

    const payload = {
      adminId,
      phrase: WIPE_PHRASE,
      deleteUploads: !!body.deleteUploads,
    };

    const conf = requestConfirmation(adminId, 'wipe_all', payload);
    const notBefore = now() + MIN_AGE_MS;

    res.json({
      ok: true,
      code: conf.code,
      expiresAt: conf.expiresAt,
      notBefore,
      phrase: WIPE_PHRASE,
      warning: 'Администратор будет пересоздан с PIN из файла .env',
    });
  } catch (e) { next(e); }
});

wipeRouter.post('/execute', async (req, res, next) => {
  try {
    const body = z.object({
      pin: z.string().min(1),
      phrase: z.string().min(1),
      deleteUploads: z.boolean().optional(),
      confirmationCode: z.string().min(1),
    }).parse(req.body);

    const adminId = req.adminUser!.userId;
    checkRate(adminId);

    const pinOk = await verifyAdminPin(adminId, body.pin);
    if (!pinOk) {
      registerFail(adminId);
      throw new AppError('UNAUTHORIZED', 'Неверный PIN администратора', 401);
    }

    if (body.phrase.trim().toUpperCase() !== WIPE_PHRASE) {
      registerFail(adminId);
      throw new AppError('VALIDATION', `Фраза должна быть точно: "${WIPE_PHRASE}"`, 422);
    }

    const payload = {
      adminId,
      phrase: WIPE_PHRASE,
      deleteUploads: !!body.deleteUploads,
    };

    consumeConfirmation(adminId, 'wipe_all', payload, body.confirmationCode, MIN_AGE_MS);
    resetRate(adminId);

    const backupPath = await createBackup('wipe-all');
    const backupName = path.basename(backupPath);

    const deleted: Record<string, number> = {};

    db.pragma('foreign_keys = OFF');

    const tables = [
      'collective_case_contributions',
      'collective_cases',
      'tournament_table_players',
      'tournament_tables',
      'tournament_rounds',
      'tournament_participants',
      'tournaments',
      'bazaar_listings',
      'confirmation_codes',
      'admin_audit_log',
      'rating_history',
      'profile_stats',
      'match_players',
      'matches',
      'room_moderators',
      'room_players',
      'rooms',
      'game_modules',
      'promo_redemptions',
      'promo_codes',
      'user_achievements',
      'achievement_rewards',
      'achievements',
      'user_case_opens',
      'user_case_limit_overrides',
      'case_limits',
      'user_case_pity',
      'case_openings',
      'case_pity_rules',
      'case_items',
      'case_tiers',
      'case_versions',
      'cases',
      'sales',
      'user_equipped',
      'user_inventory',
      'economy_rules',
      'transactions',
      'wallets',
      'user_blocks',
      'user_roles',
      'roles',
      'system_settings',
      'nickname_requests',
      'login_attempts',
      'admin_sessions',
      'user_sessions',
      'device_accounts',
      'devices',
      'users',
      'items',
      'rarities',
    ];

    try {
      tx(() => {
        for (const t of tables) {
          try {
            const info = db.prepare(`DELETE FROM ${t}`).run();
            deleted[t] = info.changes;
          } catch {
            deleted[t] = 0;
          }
        }
        try { db.prepare('DELETE FROM sqlite_sequence').run(); } catch {}
      });
    } finally {
      db.pragma('foreign_keys = ON');
    }

    let uploadsRemoved = 0;
    if (body.deleteUploads) {
      try {
        if (fs.existsSync(config.uploadsDir)) {
          for (const f of fs.readdirSync(config.uploadsDir)) {
            const full = path.join(config.uploadsDir, f);
            try {
              const st = fs.statSync(full);
              if (st.isFile()) { fs.unlinkSync(full); uploadsRemoved++; }
            } catch {}
          }
        }
      } catch {}
    }

    activeMatches.clear();
    onlineUsers.clear();
    gameModules.clear();

    await ensureRolesAndAdmin();
    ensureDefaultSettings();
    ensureDefaultRules();
    await loadGameModules();

    const io = (globalThis as any).__io;
    if (io) {
      io.emit('session:end-all', { reason: 'wipe_all' });
      io.emit('tv:active-changed', { roomId: null });
      io.emit('room:closed', { reason: 'wipe_all' });
    }

    res.json({
      ok: true,
      backup: backupName,
      deleted,
      uploadsRemoved,
      adminRecreated: true,
      message: 'Все данные удалены. Администратор пересоздан с PIN из .env. Войдите заново.',
    });
  } catch (e) { next(e); }
});