import React from 'react';
import ReactDOM from 'react-dom/client';
// Шрифты ТВ-экрана: Philosopher — заголовки и имена (тематический, но читаемый),
// Golos Text — весь основной текст и цифры таймера
import '@fontsource/philosopher/400.css';
import '@fontsource/philosopher/700.css';
import '@fontsource/golos-text/400.css';
import '@fontsource/golos-text/500.css';
import '@fontsource/golos-text/700.css';
import App from './App';

// PWA-режим отключён (для Android есть отдельное приложение — APK). Старый сервис-воркер
// и его кэш снимаем с учёта, чтобы телефоны, открывавшие прежнюю версию, не зависали на ней.
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then(rs => rs.forEach(r => r.unregister())).catch(() => {});
  if ('caches' in window) caches.keys().then(keys => keys.forEach(k => caches.delete(k))).catch(() => {});
}

// Демо «Танков» без сервера (только в разработке): /tv/#tanks-mock — арена с ботами
async function bootstrap() {
  if ((import.meta as any).env?.DEV && window.location.hash.startsWith('#tanks-mock')) {
    const m = await import('./tanksMock');
    m.startTanksMock();
    const { TanksTvScreen } = await import('./Tanks');
    ReactDOM.createRoot(document.getElementById('root')!).render(<TanksTvScreen room={{ name: 'Демо' }} sfxMuted />);
    return;
  }
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}
void bootstrap();
