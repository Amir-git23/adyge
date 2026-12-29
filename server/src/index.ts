import express from 'express';
import http from 'node:http';
import https from 'node:https';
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
import { ensureAchievementsSeed } from './achievements/seed.ts';
import { ensureGuidesSeed } from './guides/index.ts';
import { AppError } from './utils/errors.ts';
import { isAllowedOrigin, getLanIps } from './net.ts';
import { getActiveRoom, getRoomPublicState, activeMatches, gameModules, tickActiveMatches, } from './rooms/manager.ts';
import { buildLiveBoard } from './tv/live-board.ts';

async function main() {
  if (config.https.forced && !config.https.certsExist) {
    console.error(`[server] HTTPS=true, но сертификаты не найдены:\n  ${config.https.certFile}\n  ${config.https.keyFile}\nВыпусти их командой:  pnpm certs`);
    process.exit(1);
  }

  ensureDefaultSettings();
  ensureDefaultRules();
  ensureAchievementsSeed();
  ensureGuidesSeed();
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
  app.get('/api/network', (_req, res) => res.json({ ips: getLanIps(), port: config.port, apk: apkAvailable }));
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

  // Корневой сертификат mkcert для телефонов — по нему браузер телефона доверяет https
  // с LAN-адреса. Страница с подсказкой + сам файл.
  if (config.https.enabled && fs.existsSync(config.https.rootCaFile)) {
    const ca = fs.readFileSync(config.https.rootCaFile);
    app.get(['/root-ca', '/root-ca/', '/root-ca/adyge-rootCA.crt'], (_req, res) => {
      const isFile = _req.path.endsWith('.crt');
      if (isFile) {
        res.setHeader('Content-Type', 'application/x-x509-ca-cert');
        res.setHeader('Content-Disposition', 'attachment; filename="adyge-rootCA.crt"');
        return res.send(ca);
      }
      res.type('html').send(`<!doctype html><html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Адыгэ — сертификат</title>
<style>body{font-family:system-ui,-apple-system,'Segoe UI',sans-serif;margin:0;padding:24px;background:#0b0d12;color:#e8e6e1;line-height:1.5}
h1{font-size:22px;margin:0 0 12px}a.btn{display:block;text-align:center;padding:16px;border-radius:14px;background:#0B6B3A;color:#fff;text-decoration:none;font-weight:600;font-size:17px;margin:16px 0}
.box{background:#141926;border:1px solid #263048;border-radius:14px;padding:14px 16px;margin:12px 0}.box b{color:#F2C437}ol{padding-left:20px;margin:6px 0}li{margin:4px 0}</style></head>
<body><h1>🔐 Сертификат «Адыгэ» для этого телефона</h1>
<p>Один раз установите корневой сертификат — тогда браузер доверяет адресу <b>https://</b> ноутбука, и приложение можно поставить на главный экран.</p>
<a class="btn" href="/root-ca/adyge-rootCA.crt">⬇ Скачать сертификат</a>
<div class="box"><b>Android</b><ol><li>Нажмите кнопку выше — файл скачается.</li>
<li>Настройки → Безопасность → Шифрование и учётные данные → «Установка сертификата» → «Сертификат ЦС» → выберите <b>adyge-rootCA.crt</b>.</li>
<li>Подтвердите установку. Готово — откройте <a href="/play">/play</a>.</li></ol>
(На некоторых прошивках пункт называется «Установка сертификата» или находится в Поиске настроек.)</div>
<div class="box"><b>iPhone / iPad</b><ol><li>Нажмите кнопку выше → «Разрешить» → скачан профиль.</li>
<li>Настройки → Основные → VPN и управление устройством → профиль «mkcert» → «Установить».</li>
<li>Настройки → Основные → Об этом устройстве → Доверие корневым сертификатам → включите <b>mkcert</b>.</li></ol></div>
<p style="color:#8b93a7;font-size:13px">Сертификат создан утилитой mkcert на ноутбуке ведущего и работает только в вашей локальной сети.</p>
</body></html>`);
    });
  }

  const clientsDir = path.resolve(process.cwd(), '../clients');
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

  const tls = config.https.enabled
    ? { key: fs.readFileSync(config.https.keyFile), cert: fs.readFileSync(config.https.certFile) }
    : null;
  const server = tls
    ? https.createServer({ ...tls, minVersion: 'TLSv1.2' }, app)
    : http.createServer(app);
  const io = setupWS(server);
  (globalThis as any).__io = io;

  server.listen(config.port, config.host, () => {
    const ips = getLanIps();
    const scheme = tls ? 'https' : 'http';
    const base = `${scheme}://localhost:${config.port}`;
    console.log(`\n▶ Adyge server: ${base}  (${scheme.toUpperCase()}${tls ? ', сертификат mkcert' : ''})`);
    console.log(`  DB: ${config.dbPath}`);
    console.log(`  Games dir: ${config.gamesDir}`);
    console.log(`  Uploads dir: ${config.uploadsDir}`);
    if (ips.length > 0) {
      console.log('  ---- Подключение с телефонов (та же Wi-Fi сеть) ----');
      for (const ip of ips) {
        console.log(`  Игроки:  ${scheme}://${ip}:${config.port}/play`);
        console.log(`  ТВ:      ${scheme}://${ip}:${config.port}/tv`);
        console.log(`  Админка: ${scheme}://${ip}:${config.port}/admin`);
        if (tls && fs.existsSync(config.https.rootCaFile)) {
          console.log(`  📱 Сертификат для телефона (1 раз): ${scheme}://${ip}:${config.port}/root-ca`);
        }
      }
      console.log('  -----------------------------------------------------');
      if (tls) {
        // Сертификат выпускается под конкретные IP — если ноутбук сменил сеть,
        // телефоны получат предупреждение. Подсказываем перегенерировать.
        let stored: string[] = [];
        try { stored = fs.readFileSync(path.join(path.dirname(config.https.certFile), '.hosts'), 'utf8').split('\n'); } catch { /* нет файла */ }
        const missing = ips.filter(ip => !stored.includes(ip));
        if (stored.length && missing.length) {
          console.log(`  ⚠ В сертификате нет текущего IP (${missing.join(', ')}) — ноутбуки сменили сеть?`);
          console.log('    Выполни:  pnpm certs   и перезапусти сервер и клиенты.');
        }
      }
      console.log('  Если телефон не открывает адрес:');
      console.log('   1) телефон и ноутбук должны быть в ОДНОЙ Wi-Fi сети (не гостевой);');
      console.log('   2) проверь, что Wi-Fi роутер не включает «изоляцию клиентов» (AP isolation);');
      console.log('   3) разреши Node.js во входящих подключениях брандмауэра (Windows Firewall).');
    } else {
      console.log('  LAN IPs: не найдено — проверь сетевые подключения');
    }
    if (apkAvailable && ips.length) {
      console.log(`  📱 Приложение Android: ${scheme}://${ips[0]}:${config.port}/download/adyge.apk`);
    }
    if (!tls) {
      console.log('  ℹ HTTPS выключен (нет certs/adyge-local.pem). Включить: pnpm certs — см. README, раздел «HTTPS (mkcert)».');
    }
    console.log('');
  });
    setInterval(() => {
    try { tickActiveMatches(); } catch (e) { console.error('[tick]', e); }
  }, 1000);

  process.on('SIGINT', () => {
    console.log('\n[server] Остановка...');
    server.close(() => { db.close(); process.exit(0); });
  });
}

main().catch(e => { console.error(e); process.exit(1); });