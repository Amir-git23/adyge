import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { hasCerts, loadCerts } from '../../scripts/certs.mjs';

// HTTPS в dev-режиме: включается сам, когда есть сертификаты из `pnpm certs`
// (certs/adyge-local.pem + adyge-local-key.pem). HTTPS=false — принудительно http.
// Сервер и клиенты переключаются вместе — иначе браузер блокирует mixed content.
const https = process.env.HTTPS === 'false' ? false : (hasCerts() ? loadCerts() : false);

export default defineConfig({
  base: '/admin/',
  plugins: [react()],
  server: { port: 5175, host: true, allowedHosts: true, https },
});
