// Общий помощник для TLS-сертификатов локальной разработки (mkcert).
// Используется: server/src/index.ts (через getTlsOptions в env.ts),
// clients/*/vite.config.ts (HTTPS в dev-режиме) и scripts/mkcert.mjs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '..');
export const CERTS_DIR = path.join(ROOT, 'certs');
export const CERT_FILE = path.join(CERTS_DIR, 'adyge-local.pem');
export const KEY_FILE = path.join(CERTS_DIR, 'adyge-local-key.pem');
export const ROOT_CA_FILE = path.join(CERTS_DIR, 'rootCA.pem');
const HOSTS_FILE = path.join(CERTS_DIR, '.hosts');

/** Список имён/IP, для которых выпускается сертификат. */
export function collectHosts(extra = []) {
  const hosts = new Set(['localhost', '127.0.0.1', '::1']);
  const hostname = os.hostname();
  if (hostname) {
    hosts.add(hostname);
    if (hostname.includes('.')) hosts.add(hostname.split('.')[0]);
  }
  for (const list of Object.values(os.networkInterfaces())) {
    for (const ni of list || []) {
      // link-local IPv6 (fe80::…) у каждого интерфейса свой и телефоны его не используют
      if (ni.internal || ni.address.startsWith('fe80:')) continue;
      hosts.add(ni.address);
    }
  }
  for (const h of extra) {
    const s = String(h || '').trim();
    if (s) hosts.add(s);
  }
  return Array.from(hosts);
}

/** Есть ли на диске и сертификат, и ключ. */
export function hasCerts(certFile = CERT_FILE, keyFile = KEY_FILE) {
  return fs.existsSync(certFile) && fs.existsSync(keyFile);
}

/** Загруженные key/cert для https.createServer / server.https. */
export function loadCerts(certFile = CERT_FILE, keyFile = KEY_FILE) {
  if (!hasCerts(certFile, keyFile)) return null;
  return { key: fs.readFileSync(keyFile), cert: fs.readFileSync(certFile) };
}

/**
 * Решение «включать ли HTTPS» по значению переменной HTTPS:
 *   auto (по умолчанию) — HTTPS, если сертификаты на месте;
 *   true / 1        — только HTTPS (если сертификатов нет — ошибка);
 *   false / 0       — только HTTP.
 */
export function resolveHttpsMode(value, certsExist) {
  const v = String(value ?? 'auto').trim().toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(v)) {
    if (!certsExist) throw new Error('HTTPS=true, но сертификаты не найдены. Выпусти их: pnpm certs');
    return true;
  }
  if (['false', '0', 'no', 'off'].includes(v)) return false;
  return certsExist; // auto
}

export function readStoredHosts() {
  try { return fs.readFileSync(HOSTS_FILE, 'utf8').split('\n').map(s => s.trim()).filter(Boolean); }
  catch { return []; }
}

export function writeStoredHosts(hosts) {
  fs.mkdirSync(CERTS_DIR, { recursive: true });
  fs.writeFileSync(HOSTS_FILE, hosts.join('\n') + '\n');
}

/** Читает /api/network-подобный список LAN IP без сервера. */
export function lanIps() {
  const ips = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const ni of list || []) {
      if (ni.family === 'IPv4' && !ni.internal) ips.push(ni.address);
    }
  }
  return Array.from(new Set(ips));
}
