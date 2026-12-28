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

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><App /></React.StrictMode>,
);
