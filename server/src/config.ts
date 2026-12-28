import { env } from './env.ts';

export const config = {
  port: env.port,
  host: env.host,
  dataDir: env.dataDir,
  dbPath: env.dbPath,
  gamesDir: env.gamesDir,
  backupsDir: env.backupsDir,
  uploadsDir: env.uploadsDir,
  isProd: env.nodeEnv === 'production',
  sessionCookie: env.sessionCookie,
  adminCookie: env.adminCookie,
  allowLan: env.allowLan,
  cookieSecure: env.cookieSecure,
  https: env.https,

  defaults: {
    'auth.mode': env.authDefaultMode,
    'auth.pin_length': 4,
    'auth.password_min': 8,
    'auth.session_ttl_hours': null,
    'auth.max_failed': env.maxFailedLogin,
    'auth.lock_minutes': env.lockMinutes,
    'auth.max_accounts_per_device': env.maxAccountsPerDevice,
    'auth.require_pin_change': true,
    'admin.session_ttl_minutes': 240,
    'server.timezone': 'local',
  } as Record<string, any>,
};

export const corsOrigins = env.corsOrigins;