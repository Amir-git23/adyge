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

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><App /></React.StrictMode>,
);
