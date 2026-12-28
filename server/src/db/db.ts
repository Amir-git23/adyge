import Database from 'better-sqlite3';
import fs from 'node:fs';
import { config } from '../config.ts';
import { env } from '../env.ts';
import { hashPin } from '../auth/pin.ts';
import { SCHEMA_SQL, ensureAlterMigrations } from './migrations.ts';

// Убедиться, что директория под БД существует
fs.mkdirSync(config.dataDir, { recursive: true });

export const db = new Database(config.dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Миграция идемпотентна: все CREATE IF NOT EXISTS
db.exec(SCHEMA_SQL);
ensureAlterMigrations(db);
seedDefaultRarities();

/**
 * Стандартный набор редкостей — заливается ОДИН раз, только если таблица пуста.
 * Нужно, чтобы админке было «четко и понятно»: сразу есть готовые редкости с цветами,
 * их можно править/отключать в панели «Предметы и редкости → Редкости».
 */
function seedDefaultRarities(): void {
  const count = (db.prepare('SELECT COUNT(*) as c FROM rarities').get() as any).c;
  if (count > 0) return;
  const defaults = [
    { code: 'common',    name: 'Обычная',      color: '#94a3b8', sortOrder: 10 },
    { code: 'rare',      name: 'Редкая',       color: '#3b82f6', sortOrder: 20 },
    { code: 'epic',      name: 'Эпическая',    color: '#a855f7', sortOrder: 30 },
    { code: 'legendary', name: 'Легендарная',  color: '#f59e0b', sortOrder: 40 },
    { code: 'mythic',    name: 'Мифическая',   color: '#ef4444', sortOrder: 50 },
  ];
  const insert = db.prepare('INSERT INTO rarities (code, name, color, sort_order, active) VALUES (?, ?, ?, ?, 1)');
  db.transaction(() => {
    for (const r of defaults) insert.run(r.code, r.name, r.color, r.sortOrder);
  })();
  console.log('[rarities] Залит стандартный набор редкостей: Обычная → Мифическая (можно править в админке)');
}

// ==================== HELPERS ====================

export function now(): number {
  return Date.now();
}

export function tx<T>(fn: () => T): T {
  return db.transaction(fn)();
}

// ==================== SYSTEM_SETTINGS ====================

export function getSetting<T = any>(key: string): T {
  const row = db.prepare('SELECT value_json FROM system_settings WHERE key = ?').get(key) as
    | { value_json: string }
    | undefined;
  if (row) {
    try {
      return JSON.parse(row.value_json) as T;
    } catch {
      return config.defaults[key] as T;
    }
  }
  return config.defaults[key] as T;
}

export function setSetting(key: string, value: any, updatedBy: number | null = null): void {
  const ts = now();
  db.prepare(`
    INSERT INTO system_settings (key, value_json, updated_by, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET
      value_json = excluded.value_json,
      updated_by = excluded.updated_by,
      updated_at = excluded.updated_at
  `).run(key, JSON.stringify(value), updatedBy, ts);
}

export function ensureDefaultSettings(): void {
  for (const [key, value] of Object.entries(config.defaults)) {
    const row = db.prepare('SELECT key FROM system_settings WHERE key = ?').get(key);
    if (!row) setSetting(key, value);
  }
}

// ==================== ROLES + ADMIN FROM .ENV ====================

export async function ensureRolesAndAdmin(): Promise<void> {
  const roles = [
    { code: 'player', name: 'Игрок' },
    { code: 'moderator', name: 'Модератор' },
    { code: 'admin', name: 'Админ' },
  ];
  for (const r of roles) {
    db.prepare('INSERT OR IGNORE INTO roles (code, name) VALUES (?, ?)').run(r.code, r.name);
  }

  const adminRole = db.prepare("SELECT id FROM roles WHERE code = 'admin'").get() as { id: number };
  const ts = now();

  const nickname = env.adminNickname;
  const pin = env.adminPin;

  const existing = db.prepare('SELECT id, status FROM users WHERE nickname = ?').get(nickname) as
    | { id: number; status: string }
    | undefined;

  // --- Нет такого пользователя — создаём ---
  if (!existing) {
    const pinHash = await hashPin(pin);
    const info = db.prepare(`
      INSERT INTO users (nickname, status, pin_hash, pin_plain, pin_changed_at, must_change_pin, created_at)
      VALUES (?, 'active', ?, NULL, ?, 0, ?)
    `).run(nickname, pinHash, ts, ts);
    const userId = Number(info.lastInsertRowid);

    db.prepare('INSERT OR IGNORE INTO user_roles (user_id, role_id, granted_at) VALUES (?, ?, ?)')
      .run(userId, adminRole.id, ts);
    db.prepare('INSERT OR IGNORE INTO wallets (user_id, balance, updated_at) VALUES (?, 0, ?)')
      .run(userId, ts);
    db.prepare('INSERT OR IGNORE INTO profile_stats (user_id, game_module_id, updated_at) VALUES (?, ?, ?)')
      .run(userId, 'global', ts);

    console.log('\n=== Создан администратор из .env ===');
    console.log(`  Ник: ${nickname}`);
    console.log(`  PIN: ${pin}`);
    console.log('  (смените ПИН при первом входе)\n');
    return;
  }

  // --- Пользователь уже есть: гарантируем роль admin, кошелёк, профиль ---
  const hasAdminRole = db.prepare(
    'SELECT 1 FROM user_roles WHERE user_id = ? AND role_id = ?',
  ).get(existing.id, adminRole.id);

  if (!hasAdminRole) {
    db.prepare('INSERT OR IGNORE INTO user_roles (user_id, role_id, granted_at) VALUES (?, ?, ?)')
      .run(existing.id, adminRole.id, ts);
    console.log(`[admin] Пользователю "${nickname}" выдана роль admin (в БД её не было)`);
  }

  db.prepare('INSERT OR IGNORE INTO wallets (user_id, balance, updated_at) VALUES (?, 0, ?)')
    .run(existing.id, ts);
  db.prepare('INSERT OR IGNORE INTO profile_stats (user_id, game_module_id, updated_at) VALUES (?, ?, ?)')
    .run(existing.id, 'global', ts);

  // --- Аварийный сброс ПИНа по флагу из .env ---
  if (env.forceAdminPinReset) {
    const pinHash = await hashPin(pin);
    db.prepare(`
      UPDATE users
      SET pin_hash = ?,
          pin_plain = NULL,
          must_change_pin = 0,
          failed_login_count = 0,
          locked_until = NULL,
          status = 'active',
          pin_changed_at = ?
      WHERE id = ?
    `).run(pinHash, ts, existing.id);

    console.log(`\n=== ПИН администратора "${nickname}" сброшен из .env (FORCE_ADMIN_PIN_RESET=true) ===`);
    console.log(`  Новый PIN: ${pin}\n`);
  }
}