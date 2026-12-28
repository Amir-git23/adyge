// Удаление старого содержимого магазина (сидовые предметы ранних сессий)
// + чистка всех ссылок на них. Делает backup БД перед удалением.
// Запуск: node scripts/cleanup-my-shop-items.mjs
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

// better-sqlite3 установлен в server/node_modules — резолвим относительно server/package.json
const require = createRequire(new URL('../server/package.json', import.meta.url));
const Database = require('better-sqlite3');

const DB = path.resolve('data/adyge.db');
const db = new Database(DB);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// 1) Backup
const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
const backupPath = path.resolve(`data/adyge.backup-${stamp}.db`);
db.pragma('wal_checkpoint(TRUNCATE)');
fs.copyFileSync(DB, backupPath);
console.log(`Backup: ${backupPath}`);

// 2) Что удаляем
const items = db.prepare('SELECT id, code, name, category FROM items').all();
console.log(`Предметов в магазине: ${items.length}`);
for (const it of items) console.log(`  #${it.id} ${it.code} — ${it.name} (${it.category})`);
const ids = items.map(i => i.id);
if (!ids.length) { console.log('Удалять нечего — магазин уже пуст.'); process.exit(0); }
const ph = ids.map(() => '?').join(',');

// 3) Чистка ссылок + удаление в одной транзакции
const counts = {};
const wipe = db.transaction(() => {
  counts.inventory = db.prepare(`DELETE FROM user_inventory WHERE item_id IN (${ph})`).run(...ids).changes;
  counts.equipped = db.prepare(`DELETE FROM user_equipped WHERE item_id IN (${ph})`).run(...ids).changes;
  counts.sales = db.prepare(`DELETE FROM sales WHERE item_id IN (${ph})`).run(...ids).changes;
  counts.bazaar = db.prepare(`DELETE FROM bazaar_listings WHERE item_id IN (${ph})`).run(...ids).changes;
  counts.caseItems = db.prepare(`DELETE FROM case_items WHERE item_id IN (${ph})`).run(...ids).changes;
  counts.openings = db.prepare(`DELETE FROM case_openings WHERE item_id IN (${ph})`).run(...ids).changes;
  counts.promo = db.prepare(`UPDATE promo_codes SET item_id = NULL WHERE item_id IN (${ph})`).run(...ids).changes;
  counts.achRewards = db.prepare(`UPDATE achievement_rewards SET item_id = NULL WHERE item_id IN (${ph})`).run(...ids).changes;
  counts.collectiveContrib = db.prepare(`
    DELETE FROM collective_case_contributions
    WHERE collective_case_id IN (SELECT id FROM collective_cases WHERE status = 'collecting')
  `).run().changes;
  counts.items = db.prepare(`DELETE FROM items WHERE id IN (${ph})`).run(...ids).changes;
});
wipe();

// checkpoint, чтобы всё сразу попало в файл
db.pragma('wal_checkpoint(TRUNCATE)');

console.log('Удалено:', JSON.stringify(counts, null, 2));
const left = db.prepare('SELECT COUNT(*) c FROM items').get();
const rar = db.prepare('SELECT COUNT(*) c FROM rarities').get();
console.log(`Осталось предметов: ${left.c}, редкостей: ${rar.c}`);
db.close();
