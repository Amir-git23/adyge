import express from 'express';
import http from 'node:http';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import fs from 'node:fs';
import { config } from './config.ts';
import { db, ensureDefaultSettings, ensureRolesAndAdmin } from './db/db.ts';
import { authRouter } from './auth/routes.ts';
import { roomsRouter } from './rooms/routes.ts';
import { adminRouter } from './admin/routes.ts';
import { meRouter } from './me/routes.ts';
import { leaderboardRouter } from './leaderboard/routes.ts';
import { inventoryRouter } from './inventory/routes.ts';
import { shopRouter } from './shop/routes.ts';
import { casesRouter } from './cases/routes.ts';
import { promoRouter } from './promo/routes.ts';
import { bazaarRouter } from './bazaar/routes.ts';
import { tournamentsRouter } from './tournaments/routes.ts';
import { collectiveCasesRouter } from './collective-cases/routes.ts';
import { chronicleRouter } from './chronicle/routes.ts';
import { guidesRouter } from './guides/routes.ts';
import { betsRouter } from './bets/routes.ts';
import { predictionsRouter } from './predictions/routes.ts';
import { usersRouter } from './users/routes.ts';
import { setupWS } from './ws/index.ts';
import { loadGameModules } from './games/loader.ts';
import { ensureDefaultRules } from './economy/rules.ts';
import { ensureAllAchievementsSeed } from './achievements/seed.ts';
import { ensureGuidesSeed } from './guides/index.ts';
import { AppError } from './utils/errors.ts';
import { isAllowedOrigin, getLanIps } from './net.ts';
import { getActiveRoom, getRoomPublicState, activeMatches, gameModules, tickActiveMatches, } from './rooms/manager.ts';
import { buildLiveBoard } from './tv/live-board.ts';
import { appearancePublic } from './admin/appearance-settings.ts';
import { tanksRouter, tanksLoadoutProvider } from './tanks/garage.ts';
import { ensureTankCosmeticsSeed } from './tanks/cosmetics.ts';
import { registerLoadoutProvider, tickRealtimeMatches, REALTIME_TICK_MS } from './rooms/manager.ts';
import { getTournamentForTv } from './tournaments/manager.ts';

async function main() {
  ensureDefaultSettings();
  ensureDefaultRules();
  ensureAllAchievementsSeed();
  ensureGuidesSeed();
  ensureTankCosmeticsSeed();
  await ensureRolesAndAdmin();
  await loadGameModules();

  // Убедиться, что папка uploads существует
  fs.mkdirSync(config.uploadsDir, { recursive: true });

  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use(cors({
    origin: (origin, cb) => cb(null, isAllowedOrigin(origin)),
    credentials: true,
  }));

  app.get('/api/health', (_req, res) => res.json({ ok: true, ts: Date.now() }));
  // Приложение для Android (download/adyge.apk) — собирается командой pnpm apk:build
  const apkPath = path.resolve(process.cwd(), '../download/adyge.apk');
  const apkAvailable = fs.existsSync(apkPath);
  app.get('/api/network', (_req, res) => res.json({ ips: getLanIps(), port: config.port }));
  app.get('/download/adyge.apk', (_req, res) => {
    if (!apkAvailable) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'APK не собран: pnpm apk:build' } });
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Disposition', 'attachment; filename="adyge.apk"');
    res.sendFile(apkPath);
  });

  // Локальные загруженные файлы (картинки для тем/аватаров)
  app.use('/assets/uploads', express.static(config.uploadsDir, {
    maxAge: '7d',
    fallthrough: true,
  }));

  app.use('/api/auth', authRouter);
  app.use('/api/rooms', roomsRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/me', meRouter);
  app.use('/api/leaderboard', leaderboardRouter);
  app.use('/api/inventory', inventoryRouter);
  app.use('/api/shop', shopRouter);
  app.use('/api/cases', casesRouter);
  app.use('/api/promo', promoRouter);
  app.use('/api/bazaar', bazaarRouter);
  app.use('/api/tournaments', tournamentsRouter);
  app.use('/api/collective-cases', collectiveCasesRouter);
  app.use('/api/chronicle', chronicleRouter);
  app.use('/api/guides', guidesRouter);
  app.use('/api/bets', betsRouter);
  app.use('/api/predictions', predictionsRouter);
  app.use('/api/users', usersRouter);
  app.use('/api/tanks', tanksRouter);

  app.get('/api/tv/active', (_req, res) => {
    const room = getActiveRoom();
    if (!room) return res.json({ room: null, gamePublic: null });
    const roomState = getRoomPublicState(room.id);
    const match = activeMatches.get(room.id);
    let gamePublic: any = null;
    if (match) {
      const mod = gameModules.get(match.moduleId);
      if (mod) gamePublic = mod.getPublicView(match.state);
    }
    res.json({ room: roomState, gamePublic });
  });

  app.get('/api/tv/live-board', (_req, res) => res.json(buildLiveBoard()));

  // Оформление (жидкое стекло) — публично: телефон, ТВ и админка читают одни профили
  app.get('/api/settings/appearance', (_req, res) => res.json(appearancePublic()));

  // Турнирный эфир: текущий турнир (полные данные) и сводка столов тура — без авторизации,
  // как и остальные /api/tv/*. Доски дальше обновляются по сокету (tournament:boards).
  app.get('/api/tv/tournament', (_req, res) => {
    const cur = getTournamentForTv();
    if (!cur) return res.json({ tournament: null, boards: null });
    res.json({ tournament: cur.tournament, boards: cur.boards });
  });

  const clientsDir = path.resolve(process.cwd(), '../clients');
  // Корень сайта ведёт на страницу игры: адрес, введённый без пути, открывает «Адыгэ»,
  // а не ошибку «Cannot GET /»
  app.get('/', (_req, res) => res.redirect(302, '/play/'));
  for (const [prefix, dir] of [
    ['/tv', path.join(clientsDir, 'tv', 'dist')],
    ['/play', path.join(clientsDir, 'play', 'dist')],
    ['/admin', path.join(clientsDir, 'admin', 'dist')],
  ] as const) {
    if (fs.existsSync(dir)) {
      app.use(prefix, express.static(dir));
      app.get(`${prefix}/*`, (_req, res) => res.sendFile(path.join(dir, 'index.html')));
    }
  }

  app.use((err: any, _req: any, res: any, _next: any) => {
    if (err instanceof AppError) {
      return res.status(err.status).json({
        error: { code: err.code, message: err.message, details: err.details || {} },
      });
    }
    if (err?.name === 'ZodError') {
      return res.status(422).json({
        error: { code: 'VALIDATION', message: 'Некорректные данные', details: err.issues },
      });
    }
    if (err?.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({
        error: { code: 'VALIDATION', message: 'Файл больше 5 МБ' },
      });
    }
    // Битый JSON в теле запроса — ошибка клиента (400), а не сервера (500)
    if (err?.type === 'entity.parse.failed' || (err instanceof SyntaxError && (err as any).status === 400)) {
      return res.status(400).json({
        error: { code: 'VALIDATION', message: 'Некорректный JSON в теле запроса' },
      });
    }
    console.error('[error]', err);
    res.status(500).json({ error: { code: 'INTERNAL', message: 'Внутренняя ошибка сервера' } });
  });

  const server = http.createServer(app);
  registerLoadoutProvider('tanks', tanksLoadoutProvider);
  const io = setupWS(server);
  (globalThis as any).__io = io;

  server.listen(config.port, config.host, () => {
    const ips = getLanIps();
    const base = `http://localhost:${config.port}`;
    console.log(`\n▶ Adyge server: ${base}`);
    console.log(`  DB: ${config.dbPath}`);
    console.log(`  Games dir: ${config.gamesDir}`);
    console.log(`  Uploads dir: ${config.uploadsDir}`);
    if (ips.length > 0) {
      console.log('  ---- Подключение с телефонов (та же Wi-Fi сеть) ----');
      for (const ip of ips) {
        console.log(`  Игроки:  ${base.replace('localhost', ip)}/play`);
        console.log(`  ТВ:      ${base.replace('localhost', ip)}/tv`);
        console.log(`  Админка: ${base.replace('localhost', ip)}/admin`);
      }
      console.log('  -----------------------------------------------------');
      console.log('  Если телефон не открывает адрес:');
      console.log('   1) телефон и ноутбук должны быть в ОДНОЙ Wi-Fi сети (не гостевой);');
      console.log('   2) проверь, что Wi-Fi роутер не включает «изоляцию клиентов» (AP isolation);');
      console.log('   3) разреши Node.js во входящих подключениях брандмауэра (Windows Firewall).');
    } else {
      console.log('  LAN IPs: не найдено — проверь сетевые подключения');
    }
    if (apkAvailable && ips.length) {
      console.log(`  📱 Приложение Android: ${base.replace('localhost', ips[0])}/download/adyge.apk`);
    }
    console.log('');
  });
    setInterval(() => {
    try { tickActiveMatches(); } catch (e) { console.error('[tick]', e); }
  }, 1000);
  // Модули реального времени («Танки»): 20 раз в секунду
  setInterval(() => {
    try { tickRealtimeMatches(); } catch (e) { console.error('[tick-rt]', e); }
  }, REALTIME_TICK_MS);

  process.on('SIGINT', () => {
    console.log('\n[server] Остановка...');
    server.close(() => { db.close(); process.exit(0); });
  });
}

main().catch(e => { console.error(e); process.exit(1); });