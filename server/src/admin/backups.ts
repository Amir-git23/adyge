import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import Database from 'better-sqlite3';
import { requireAdmin } from '../auth/middleware.ts';
import { env } from '../env.ts';
import { config } from '../config.ts';
import { createBackup } from '../backup/backup.ts';
import { db, now, ensureDefaultSettings } from '../db/db.ts';
import { consumeConfirmation } from '../confirmation/codes.ts';
import { ensureDefaultRules } from '../economy/rules.ts';
import { loadGameModules } from '../games/loader.ts';
import { activeMatches, onlineUsers, gameModules } from '../rooms/manager.ts';
import { AppError } from '../utils/errors.ts';

export const backupsRouter = Router();
backupsRouter.use(requireAdmin);

const ALL_TABLES = [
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

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 },
});

backupsRouter.get('/', (_req, res) => {
  fs.mkdirSync(env.backupsDir, { recursive: true });
  const files = fs.readdirSync(env.backupsDir)
    .filter(f => f.endsWith('.db'))
    .map(f => {
      const st = fs.statSync(path.join(env.backupsDir, f));
      return { name: f, size: st.size, createdAt: st.mtimeMs };
    })
    .sort((a, b) => b.createdAt - a.createdAt);
  res.json({ backups: files });
});

backupsRouter.post('/', async (req, res, next) => {
  try {
    const tag = String(req.body?.tag || 'manual');
    const dest = await createBackup(tag);
    const name = path.basename(dest);
    db.prepare(`
      INSERT INTO admin_audit_log (admin_id, action, target_type, reason, created_at)
      VALUES (?, 'manual_backup', 'system', ?, ?)
    `).run(req.adminUser!.userId, name, now());
    res.json({ ok: true, backup: name });
  } catch (e) { next(e); }
});

backupsRouter.post('/restore', upload.single('file'), async (req, res, next) => {
  let tmpPath: string | null = null;
  let backupDb: any = null;
  try {
    const file = req.file;
    const reason = String(req.body?.reason || '').trim();
    const confirmationCode = String(req.body?.confirmationCode || '').trim();

    if (!file) throw new AppError('VALIDATION', 'Файл бэкапа не передан', 422);
    if (!reason) throw new AppError('VALIDATION', 'Нужна причина восстановления', 422);

    const magic = file.buffer.subarray(0, 16).toString('utf8');
    if (magic !== 'SQLite format 3\u0000') {
      throw new AppError('VALIDATION', 'Файл не является SQLite-бэкапом', 422);
    }

    consumeConfirmation(
      req.adminUser!.userId,
      'restore_backup',
      { reason },
      confirmationCode,
    );

    const tmpDir = path.join(config.dataDir, 'tmp');
    fs.mkdirSync(tmpDir, { recursive: true });
    tmpPath = path.join(tmpDir, `restore-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
    fs.writeFileSync(tmpPath, file.buffer);

    backupDb = new Database(tmpPath, { readonly: true });

    const hasUsers = backupDb.prepare(
      "SELECT 1 FROM sqlite_master WHERE type='table' AND name='users'",
    ).get();
    if (!hasUsers) {
      throw new AppError('VALIDATION', 'В файле нет таблицы users — это не бэкап «Адыгэ»', 422);
    }

    const backupTables = new Set(
      (backupDb.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as any[]).map(r => r.name),
    );

    const safety = await createBackup('pre-restore');
    const safetyName = path.basename(safety);

    const restored: Record<string, number> = {};

    db.pragma('foreign_keys = OFF');
    try {
      const doCopy = db.transaction(() => {
        for (const table of ALL_TABLES) {
          if (!backupTables.has(table)) continue;

          const liveCols = (db.prepare(`PRAGMA table_info("${table}")`).all() as any[]).map(c => c.name);
          if (!liveCols.length) continue;

          const backupCols = (backupDb.prepare(`PRAGMA table_info("${table}")`).all() as any[]).map(c => c.name);
          const cols = liveCols.filter(c => backupCols.includes(c));
          if (!cols.length) continue;

          db.prepare(`DELETE FROM "${table}"`).run();

          const colsList = cols.map(c => `"${c}"`).join(', ');
          const selectSql = `SELECT ${colsList} FROM "${table}"`;
          const insertSql = `INSERT INTO "${table}" (${colsList}) VALUES (${cols.map(() => '?').join(', ')})`;

          const sel = backupDb.prepare(selectSql);
          const ins = db.prepare(insertSql);

          let count = 0;
          for (const row of sel.iterate() as Iterable<any>) {
            ins.run(...cols.map(c => row[c]));
            count++;
          }
          restored[table] = count;
        }
      });
      doCopy();
    } finally {
      db.pragma('foreign_keys = ON');
    }

    backupDb.close();
    backupDb = null;
    try { fs.unlinkSync(tmpPath); } catch {}
    tmpPath = null;

    activeMatches.clear();
    onlineUsers.clear();
    gameModules.clear();

    try { await loadGameModules(); } catch (e) { console.error('[restore] loadGameModules', e); }
    try { ensureDefaultSettings(); } catch (e) { console.error('[restore] ensureDefaultSettings', e); }
    try { ensureDefaultRules(); } catch (e) { console.error('[restore] ensureDefaultRules', e); }

    try {
      db.prepare(`
        INSERT INTO admin_audit_log (admin_id, action, target_type, reason, created_at)
        VALUES (?, 'restore_backup', 'system', ?, ?)
      `).run(req.adminUser!.userId, `${reason} (safety: ${safetyName})`, now());
    } catch {}

    const io = (globalThis as any).__io;
    if (io) {
      io.emit('session:end-all', { reason: 'restore_backup' });
      io.emit('tv:active-changed', { roomId: null });
      io.emit('room:closed', { reason: 'restore_backup' });
    }

    res.json({
      ok: true,
      safetyBackup: safetyName,
      restored,
      message: 'Бэкап восстановлен. Текущая БД сохранена как safety-копия в backups/.',
    });
  } catch (e) {
    next(e);
  } finally {
    if (backupDb) { try { backupDb.close(); } catch {} }
    if (tmpPath) { try { fs.unlinkSync(tmpPath); } catch {} }
  }
});