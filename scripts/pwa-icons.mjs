#!/usr/bin/env node
// Иконки PWA из фирменного логотипа (design/logo/adyge-logo.svg):
//   pwa-192.png, pwa-512.png, pwa-maskable-512.png, apple-touch-icon.png
// складываются в clients/{tv,play,admin}/public/.
//
//   pnpm pwa:icons
//
// Нужен пакет sharp (только для этой команды, в зависимостях проекта его нет):
//   pnpm add -D -w sharp   →   pnpm pwa:icons   →   pnpm remove -D -w sharp
// Иконки уже сгенерированы и лежат в репозитории — запускать нужно только
// после изменения логотипа.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const LOGO = path.join(ROOT, 'design/logo/adyge-logo.svg');

let sharp;
try {
  sharp = (await import('sharp')).default;
} catch {
  console.error('✗ Нет пакета sharp. Выполни:\n  pnpm add -D -w sharp && pnpm pwa:icons && pnpm remove -D -w sharp');
  process.exit(1);
}

const inner = fs.readFileSync(LOGO, 'utf8').trim();
const nested = (size) => inner.replace('<svg ', `<svg x="${-size / 2}" y="${-size / 2}" width="${size}" height="${size}" `);

const tile = (bg, innerSize) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-400 -400 800 800">
<rect x="-400" y="-400" width="800" height="800" fill="${bg}"/>${nested(innerSize)}</svg>`;

const DARK = '#0b0d12';
const GREEN = '#0B6B3A';
const outputs = [
  // обычные: тёмная плитка, диск на 90%
  ['pwa-192.png', 192, tile(DARK, 720)],
  ['pwa-512.png', 512, tile(DARK, 720)],
  ['apple-touch-icon.png', 180, tile(GREEN, 560)],
  // maskable: сплошная зелёная плитка, знак в «безопасной зоне» (~68%)
  ['pwa-maskable-512.png', 512, tile(GREEN, 540)],
];

for (const client of ['tv', 'play', 'admin']) {
  const dir = path.join(ROOT, 'clients', client, 'public');
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, size, svg] of outputs) {
    await sharp(Buffer.from(svg)).resize(size, size).png().toFile(path.join(dir, name));
  }
  console.log(`✓ clients/${client}/public: ${outputs.map(o => o[0]).join(', ')}`);
}
