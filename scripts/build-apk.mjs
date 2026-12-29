#!/usr/bin/env node
// Сборка Android-приложения «Адыгэ» (APK) → download/adyge.apk
//
//   pnpm apk:build
//
// Нужны (один раз на компьютер):
//   • JDK 17+ (полный, с jlink) — https://adoptium.net          (проверка: java -version)
//   • Android SDK: папка с platform-tools, platforms;android-34 и build-tools;34.0.0.
//     Проще всего поставить Android Studio → SDK Manager → SDK Platforms (Android 14 / API 34)
//     и SDK Tools (Android SDK Build-Tools 34). Папка SDK задаётся переменной ANDROID_HOME.
// Сборка не требует интернета, кроме первого запуска (Gradle скачивает зависимости).
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const ANDROID = path.join(ROOT, 'android');
const OUT_DIR = path.join(ROOT, 'download');
const OUT = path.join(OUT_DIR, 'adyge.apk');
const isWin = process.platform === 'win32';

function lanIps() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) for (const ni of list || []) if (ni.family === 'IPv4' && !ni.internal) out.push(ni.address);
  return Array.from(new Set(out));
}
function fail(msg) { console.error('\n✗ ' + msg + '\n'); process.exit(1); }
function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', cwd: ANDROID, shell: isWin, ...opts });
  if (r.error) fail(`Не удалось запустить ${cmd}: ${r.error.message}`);
  if (r.status !== 0) fail(`${path.basename(cmd)} завершился с кодом ${r.status}`);
}

// ---------- 1. Android SDK ----------
function findSdk() {
  const c = [
    process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT,
    path.join(os.homedir(), 'Android', 'Sdk'),                              // Windows/Linux по умолчанию
    path.join(os.homedir(), 'Library', 'Android', 'sdk'),                   // macOS
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk'),
  ].filter(Boolean);
  for (const p of c) if (fs.existsSync(path.join(p, 'platform-tools'))) return p;
  return null;
}
const sdk = findSdk();
if (!sdk) fail('Android SDK не найден. Установи Android Studio (SDK Manager: Android 14 / API 34 и Build-Tools 34) или задай ANDROID_HOME.');
for (const pkg of ['platforms/android-34', 'build-tools/34.0.0']) {
  if (!fs.existsSync(path.join(sdk, pkg))) fail(`В Android SDK нет «${pkg.replace('/', ';')}». Открой SDK Manager и установи его.`);
}

// ---------- 2. JDK ----------
const javaHome = process.env.JAVA_HOME;
const javaBin = javaHome ? path.join(javaHome, 'bin', isWin ? 'java.exe' : 'java') : 'java';
const jv = spawnSync(javaBin, ['-version'], { encoding: 'utf8' });
const major = Number((jv.stderr.match(/version "(\d+)/) || [])[1]);
if (!major || major < 17) fail('Нужен JDK 17 или новее (https://adoptium.net). Проверь java -version и JAVA_HOME.');
if (javaHome && !fs.existsSync(path.join(javaHome, 'bin', isWin ? 'jlink.exe' : 'jlink'))) fail('JAVA_HOME указывает на неполный JDK (нет jlink). Установи полный JDK 17+.');

// ---------- 3. Ключ подписи (создаётся один раз; хранится рядом с проектом) ----------
const ksProps = path.join(ANDROID, 'keystore.properties');
if (!fs.existsSync(ksProps)) {
  const pass = crypto.randomBytes(12).toString('base64url');
  const ks = 'adyge-release.jks';
  console.log('Создаю ключ подписи (android/' + ks + ') — сохраните его для будущих обновлений приложения.');
  run(javaHome ? path.join(javaHome, 'bin', isWin ? 'keytool.exe' : 'keytool') : 'keytool', [
    '-genkeypair', '-keystore', path.join(ANDROID, ks), '-alias', 'adyge', '-keyalg', 'RSA', '-keysize', '2048',
    '-validity', '10000', '-storepass', pass, '-keypass', pass, '-dname', 'CN=Adyge, O=Adyge, C=RU',
  ]);
  fs.writeFileSync(ksProps, `storeFile=${ks}\nstorePassword=${pass}\nkeyAlias=adyge\nkeyPassword=${pass}\n`);
}

// ---------- 4. local.properties (папка SDK для Gradle) ----------
fs.writeFileSync(path.join(ANDROID, 'local.properties'), `sdk.dir=${sdk.replace(/\\\\/g, '/')}\n`);

// ---------- 5. Сборка ----------
console.log(`\nSDK: ${sdk}\nJDK: ${major}${javaHome ? ' (' + javaHome + ')' : ''}\n`);
run(path.join(ANDROID, isWin ? 'gradlew.bat' : 'gradlew'), ['assembleRelease', '--no-daemon', '-q'], {
  env: { ...process.env, ANDROID_HOME: sdk, JAVA_HOME: javaHome || '' },
});

// ---------- 6. Результат ----------
const built = path.join(ANDROID, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk');
if (!fs.existsSync(built)) fail('APK не найден после сборки: ' + built);
fs.mkdirSync(OUT_DIR, { recursive: true });
fs.copyFileSync(built, OUT);
const buf = fs.readFileSync(OUT);
const sha = crypto.createHash('sha256').update(buf).digest('hex');
console.log(`\n✓ APK: download/adyge.apk (${(buf.length / 1024 / 1024).toFixed(2)} МБ)`);
console.log(`  SHA-256: ${sha}`);
console.log('\nСервер раздаёт файл по адресу /download/adyge.apk — кнопка «Скачать APK» появляется на экране входа телефона.');
for (const ip of lanIps()) console.log(`  http://${ip}:3000/download/adyge.apk`);
console.log('\nПереустановил приложение с новым ключом подписи (удалил android/*.jks)? Старую версию на телефоне нужно удалить.');
