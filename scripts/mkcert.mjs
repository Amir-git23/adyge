#!/usr/bin/env node
// Локальный центр сертификации и TLS-сертификат для «Адыгэ» через mkcert.
//
//   pnpm certs                  — выпустить/перевыпустить сертификат
//   EXTRA_HOSTS=192.168.1.50 pnpm certs   — добавить ещё адреса (через запятую)
//
// Что делает:
//   1) проверяет, что mkcert установлен (иначе печатает, как поставить);
//   2) один раз создаёт локальный центр сертификации и доверяет ему в системе
//      (mkcert -install) — браузеры ноутбука перестают ругаться на сертификат;
//   3) выпускает сертификат для localhost, 127.0.0.1, ::1, имени ПК и всех
//      LAN-IP ноутбука (телефоны в Wi-Fi сети);
//   4) складывает файлы в certs/ (папка в .gitignore — ключ не попадает в git);
//   5) копирует корневой сертификат в certs/rootCA.pem — его нужно один раз
//      поставить на телефоны для браузера (см. README, раздел «HTTPS и сертификаты»).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  CERT_FILE, KEY_FILE, ROOT_CA_FILE, CERTS_DIR,
  collectHosts, writeStoredHosts, lanIps,
} from './certs.mjs';

const isWin = process.platform === 'win32';
const bin = process.env.MKCERT_BIN || 'mkcert';

function run(args, { allowFail = false } = {}) {
  const r = spawnSync(bin, args, { encoding: 'utf8' });
  if (r.error) {
    if (allowFail) return null;
    console.error(`\n✗ Не удалось запустить «${bin}»: ${r.error.message}\n`);
    process.exit(1);
  }
  if (r.status !== 0 && !allowFail) {
    console.error(`\n✗ mkcert ${args.join(' ')} — ошибка:\n${r.stderr || r.stdout}\n`);
    process.exit(1);
  }
  return r.status === 0 ? r : null;
}

function installHelp() {
  console.log(`
✗ mkcert не найден. Установи его (один раз):

  Windows (любой из вариантов):
    choco install mkcert            (Chocolatey)
    scoop bucket add extras && scoop install mkcert   (Scoop)
    winget install FiloSottile.mkcert

  macOS:
    brew install mkcert

  Linux (Debian/Ubuntu):
    sudo apt install mkcert         (или: sudo apt install libnss3-tools && snap install mkcert)

  Или скачай готовый бинарник: https://github.com/FiloSottile/mkcert/releases
  (положи в папку из PATH или задай путь: MKCERT_BIN=/путь/к/mkcert pnpm certs)

После установки снова выполни:  pnpm certs
`);
  process.exit(1);
}

console.log('🔐 Адыгэ — локальные HTTPS-сертификаты (mkcert)\n');

// 1) mkcert есть?
const ver = run(['-version'], { allowFail: true });
if (!ver) installHelp();
console.log(`mkcert ${String(ver.stdout).trim()}`);

// 2) Локальный центр сертификации
const caroot = String(run(['-CAROOT']).stdout).trim();
const caPath = path.join(caroot, 'rootCA.pem');
if (!fs.existsSync(caPath)) {
  console.log('Локальный центр сертификации ещё не создан — mkcert -install …');
  const r = run(['-install'], { allowFail: true });
  if (!r || !fs.existsSync(caPath)) {
    console.warn(`⚠ Не удалось добавить центр в хранилище доверия ОС (${caroot}).`);
    console.warn('  Сертификат всё равно будет выпущен, но браузер может показывать предупреждение.');
    console.warn('  Linux: нужен пакет libnss3-tools (sudo apt install libnss3-tools), затем повтори pnpm certs.');
  } else {
    console.log('✓ Центр сертификации создан и доверен в системе');
  }
} else {
  console.log(`✓ Центр сертификации уже есть: ${caPath}`);
  // Обновляем доверие в системе (безвредно, если уже сделано)
  const r = run(['-install'], { allowFail: true });
  if (r) console.log('✓ Доверие в системе ОК');
  else console.warn('⚠ mkcert -install не выполнился (нет прав?) — на ноутбуке браузер может ругаться на сертификат');
}

// 3) Имена и IP
const extra = (process.env.EXTRA_HOSTS || '').split(',').map(s => s.trim()).filter(Boolean);
const hosts = collectHosts(extra);
const ips = lanIps();
console.log(`\nАдреса в сертификате (${hosts.length}):`);
console.log('  ' + hosts.join(', '));
if (!ips.length) console.warn('⚠ LAN-IP не найдены — ноутбук не подключён к сети? С телефонов сервер не откроется.');

// 4) Сертификат
fs.mkdirSync(CERTS_DIR, { recursive: true });
console.log('\nВыпускаю сертификат …');
run(['-cert-file', CERT_FILE, '-key-file', KEY_FILE, ...hosts]);
writeStoredHosts(hosts);
console.log(`✓ Сертификат: ${path.relative(process.cwd(), CERT_FILE)}`);
console.log(`✓ Ключ:       ${path.relative(process.cwd(), KEY_FILE)}`);

// 5) Корневой сертификат для телефонов
if (fs.existsSync(caPath)) {
  fs.copyFileSync(caPath, ROOT_CA_FILE);
  console.log(`✓ Корневой для телефонов: ${path.relative(process.cwd(), ROOT_CA_FILE)}`);
}

const ip = ips[0] || '192.168.x.x';
console.log(`
Готово. Теперь:
  1) перезапусти сервер и клиенты — они сами подхватят HTTPS;
  2) на телефоне открой  https://${ip}:3000/root-ca  и установи корневой сертификат
     (Android: «CA-сертификат»; iPhone: профиль → Основные → Об этом устройстве →
     Доверие корневых сертификатов → включить). Подробно — в README, раздел «HTTPS и сертификаты (mkcert)».

IP ноутбука сменился (другая Wi-Fi сеть)? Просто повтори:  pnpm certs
`);
