import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { hasCerts, loadCerts } from '../../scripts/certs.mjs';
import { pwaOptions } from '../../scripts/pwa-manifests.mjs';

// HTTPS в dev-режиме: включается сам, когда есть сертификаты из `pnpm certs`
// (certs/adyge-local.pem + adyge-local-key.pem). HTTPS=false — принудительно http.
// Без HTTPS браузер не даёт установить PWA и ругается на mixed content, если
// сервер работает по https — поэтому сервер и клиенты переключаются вместе.
const https = process.env.HTTPS === 'false' ? false : (hasCerts() ? loadCerts() : false);

export default defineConfig({
  base: '/admin/',
  plugins: [react(), VitePWA(pwaOptions('admin'))],
  server: { port: 5175, host: true, allowedHosts: true, https },
});
