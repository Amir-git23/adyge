import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
// Шрифты в бандле (интернет на вечеринке не нужен):
// Philosopher — заголовки («старинный» характер, кириллица, отлично читается),
// Golos Text — весь интерфейс (гротеск, созданный для читаемости на экране)
import '@fontsource/philosopher/400.css';
import '@fontsource/philosopher/700.css';
import '@fontsource/golos-text/400.css';
import '@fontsource/golos-text/500.css';
import '@fontsource/golos-text/600.css';
import '@fontsource/golos-text/700.css';

// PWA-режим отключён (для Android есть отдельное приложение — APK). Старый сервис-воркер
// и его кэш снимаем с учёта, чтобы телефоны, открывавшие прежнюю версию, не зависали на ней.
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then(rs => rs.forEach(r => r.unregister())).catch(() => {});
  if ('caches' in window) caches.keys().then(keys => keys.forEach(k => caches.delete(k))).catch(() => {});
}

const root = ReactDOM.createRoot(document.getElementById('root')!);

// Дев-макет шахматной доски (только в режиме разработки): /play/#chess-mock.
// Динамический импорт внутри DEV-условия — в боевую сборку макет не попадает.
async function bootstrap() {
  if ((import.meta as any).env?.DEV) {
    const hash = window.location.hash;
    if (hash === '#tanks-mock') {
      const m = await import('./tanksMock');
      root.render(<React.StrictMode><m.TanksMockHarness /></React.StrictMode>);
      return;
    }
    if (hash === '#chess-mock' || hash === '#tournament-mock' || hash === '#lobby-mock') {
      const m = await import('./chessMock');
      const view = hash === '#chess-mock' ? <m.ChessMockHarness /> : hash === '#tournament-mock' ? <m.TournamentMockHarness /> : <m.LobbyMockHarness />;
      root.render(<React.StrictMode>{view}</React.StrictMode>);
      return;
    }
  }
  root.render(<React.StrictMode><App /></React.StrictMode>);
}

void bootstrap();
