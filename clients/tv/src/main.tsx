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

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
