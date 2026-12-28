// Регрессия: хеш полезной нагрузки для кодов подтверждения не должен зависеть от того,
// пришли ли ключи со значением undefined (клиент присылает payload через JSON, где таких
// ключей нет, а сервер собирает объект литералом). До фикса «Массовая операция» в админке
// всегда отвечала «Неверный код подтверждения».
// Запуск: pnpm test:confirm
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = path.join(ROOT, '.test-tmp', 'confirm-hash');
fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(TMP, { recursive: true });
process.env.DATA_DIR = TMP;
process.env.DB_PATH = path.join(TMP, 'adyge.db');
process.env.HTTPS = 'false';

const { payloadHash, requestConfirmation, consumeConfirmation } = await import('../server/src/confirmation/codes.ts');
const { db } = await import('../server/src/db/db.ts');
// коды ссылаются на админа (FOREIGN KEY) — создаём тестового пользователя
const adminId = Number(db.prepare("INSERT INTO users (nickname, status, created_at) VALUES ('admin_test', 'active', ?)").run(Date.now()).lastInsertRowid);

let passed = 0, failed = 0;
function ok(name: string, cond: boolean) {
  if (cond) { passed++; console.log('  ✓ ' + name); }
  else { failed++; console.log('  ✗ ' + name); }
}

console.log('== Коды подтверждения: стабильный хеш payload ==');
ok('undefined-ключи не влияют на хеш', payloadHash({ a: 1, b: undefined }) === payloadHash({ a: 1 }));
ok('порядок ключей не влияет на хеш', payloadHash({ a: 1, b: 2 }) === payloadHash({ b: 2, a: 1 }));

// Сценарий «Массовой операции» из админки: клиент → JSON → сервер
const clientPayload = {
  filter: { nicknameLike: 'Аслан' }, operation: 'currency', amount: 500,
  itemId: undefined, quantity: undefined, untilAt: undefined, reason: 'премия',
};
const overJson = JSON.parse(JSON.stringify(clientPayload));
const serverLiteral = {
  filter: overJson.filter, operation: overJson.operation, amount: overJson.amount,
  itemId: overJson.itemId, quantity: overJson.quantity, untilAt: overJson.untilAt, reason: overJson.reason,
};
ok('bulk: хеш клиента (через JSON) = хеш сервера (литерал с undefined)', payloadHash(overJson) === payloadHash(serverLiteral));
ok('разные payload дают разный хеш', payloadHash({ a: 1 }) !== payloadHash({ a: 2 }));

// Сквозная проверка: запросить код с «клиентским» payload, погасить «серверным»
const r = requestConfirmation(adminId, 'bulk_currency', overJson);
let consumed = true;
try { consumeConfirmation(adminId, 'bulk_currency', serverLiteral, r.code); } catch { consumed = false; }
ok('bulk: код, запрошенный с клиентским payload, принимается серверным', consumed);

const r2 = requestConfirmation(adminId, 'bulk_currency', overJson);
let rejected = false;
try { consumeConfirmation(adminId, 'bulk_currency', { ...serverLiteral, amount: 999 }, r2.code); } catch { rejected = true; }
ok('изменённый payload старым кодом не подтверждается', rejected);

console.log(`\n${'='.repeat(40)}\nПройдено: ${passed}, провалено: ${failed}`);
process.exit(failed ? 1 : 0);
