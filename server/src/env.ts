import 'dotenv/config';
import path from 'node:path';

function opt(name: string, def: string): string {
  return process.env[name] ?? def;
}
function optInt(name: string, def: number): number {
  const v = process.env[name];
  if (v == null) return def;
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : def;
}
function optBool(name: string, def: boolean): boolean {
  const v = process.env[name];
  if (v == null) return def;
  return v === '1' || v.toLowerCase() === 'true';
}

const resolve = (v: string) => (path.isAbsolute(v) ? v : path.resolve(process.cwd(), v));

const dataDir = resolve(opt('DATA_DIR', '../data'));
const uploadsDir = resolve(opt('UPLOADS_DIR', path.join(dataDir, 'uploads')));

export const env = {
  nodeEnv: opt('NODE_ENV', 'development'),
  port: optInt('PORT', 3000),
  host: opt('HOST', '0.0.0.0'),

  dataDir,
  dbPath: resolve(opt('DB_PATH', '../data/adyge.db')),
  gamesDir: resolve(opt('GAMES_DIR', '../games')),
  backupsDir: resolve(opt('BACKUPS_DIR', '../backups')),
  uploadsDir,

  corsOrigins: opt(
    'CORS_ORIGINS',
    'http://localhost:5173,http://localhost:5174,http://localhost:5175,http://127.0.0.1:5173,http://127.0.0.1:5174,http://127.0.0.1:5175',
  ).split(',').map(s => s.trim()).filter(Boolean),

  sessionCookie: opt('SESSION_COOKIE', 'adyge_session'),
  adminCookie: opt('ADMIN_COOKIE', 'adyge_admin'),

  adminNickname: opt('ADMIN_NICKNAME', 'admin'),
  adminPin: opt('ADMIN_PIN', '0000'),
  forceAdminPinReset: optBool('FORCE_ADMIN_PIN_RESET', false),

  authDefaultMode: (opt('AUTH_DEFAULT_MODE', 'lan_pin') === 'strict' ? 'strict' : 'lan_pin') as 'lan_pin' | 'strict',
  maxAccountsPerDevice: optInt('MAX_ACCOUNTS_PER_DEVICE', 3),
  maxFailedLogin: optInt('MAX_FAILED_LOGIN', 5),
  lockMinutes: optInt('LOCK_MINUTES', 5),

  // Разрешать CORS-запросы из локальной сети (192.168.x.x / 10.x.x.x / 172.16-31.x.x).
  // Выключай только если платформа открыта в интернет.
  allowLan: optBool('ALLOW_LAN', true),

  // WS debug-лог ([ws] in/out события). WS_DEBUG=0 — выключить.
  wsDebug: optBool('WS_DEBUG', true),

  // Secure-флаг cookies. Платформа работает по http в локальной сети, где браузеры
  // отбрасывают Secure-cookie — из-за этого телефоны «логинятся, но вход не сохраняется».
  // Включай true только если сервер стоит за HTTPS-прокси.
  cookieSecure: optBool('COOKIE_SECURE', false),
};