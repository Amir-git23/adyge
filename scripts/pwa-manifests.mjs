// Манифесты PWA для трёх клиентов (ТВ, телефон, админка).
// Используется в clients/*/vite.config.ts → VitePWA(pwaOptions('<client>')).
// Пути иконок относительны base клиента (/tv/, /play/, /admin/).
const CLIENTS = {
  tv: {
    name: 'Адыгэ — ТВ',
    short_name: 'Адыгэ ТВ',
    description: 'Общий экран вечеринки: лобби, игровое поле, живое табло',
    theme_color: '#0b0d12',
    background_color: '#0b0d12',
    orientation: 'landscape',
  },
  play: {
    name: 'Адыгэ — Игра',
    short_name: 'Адыгэ',
    description: 'Пульт игрока: роли, ходы, магазин, кейсы и турниры',
    theme_color: '#0b0d12',
    background_color: '#0b0d12',
  },
  admin: {
    name: 'Адыгэ — Панель ведущего',
    short_name: 'Адыгэ Админ',
    description: 'Панель ведущего: комнаты, игроки, магазин, турниры',
    theme_color: '#0b6b3a',
    background_color: '#eef2f8',
  },
};

export function pwaOptions(client) {
  const m = CLIENTS[client];
  if (!m) throw new Error('Неизвестный клиент PWA: ' + client);
  const base = `/${client}/`;
  return {
    base,
    scope: base,
    // Не регистрировать SW в dev — HMR и dev-сервер без кэша надёжнее
    devOptions: { enabled: false },
    // Новая версия приложения подхватывается при следующем открытии
    registerType: 'autoUpdate',
    injectRegister: 'auto',
    includeAssets: ['favicon.svg', 'apple-touch-icon.png', 'pwa-192.png', 'pwa-512.png', 'pwa-maskable-512.png'],
    manifest: {
      id: base,
      name: m.name,
      short_name: m.short_name,
      description: m.description,
      lang: 'ru',
      start_url: base,
      scope: base,
      display: 'standalone',
      display_override: ['window-controls-overlay', 'standalone'],
      orientation: m.orientation || 'any',
      theme_color: m.theme_color,
      background_color: m.background_color,
      categories: ['games', 'entertainment'],
      icons: [
        { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
        { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
        { src: 'pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    },
    workbox: {
      // Кэшируем только сборку клиента: код, стили, шрифты, иконки.
      // API (/api/*) и WebSocket сервис-воркер не трогает — всегда свежие данные.
      globPatterns: ['**/*.{js,css,html,woff,woff2,png,svg,webmanifest}'],
      maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
      navigateFallback: `${base}index.html`,
      navigateFallbackDenylist: [/^\/api\//, /^\/assets\//, /^\/root-ca/],
      cleanupOutdatedCaches: true,
    },
  };
}
