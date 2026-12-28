// QA-чистка: удаляет все qa_* предметы, кейсы, тестового игрока и его следы.
// Запуск при ОСТАНОВЛЕННОМ сервере: node scripts/qa-cleanup-shop.mjs
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../server/package.json', import.meta.url));
const Database = require('better-sqlite3');

const DB = path.resolve('data/adyge.db');
const db = new Database(DB);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = OFF');

const items = db.prepare("SELECT id FROM items WHERE code LIKE 'qa\\_%' ESCAPE '\\'").all();
const ids = items.map(i => i.id);
const cases = db.prepare("SELECT id FROM cases WHERE code LIKE 'qa\\_%' ESCAPE '\\'").all();
const caseIds = cases.map(c => c.id);
console.log(`QA предметов: ${ids.length}, QA кейсов: ${caseIds.length}`);

if (caseIds.length) {
  const ph = caseIds.map(() => '?').join(',');
  db.prepare(`DELETE FROM case_items WHERE version_id IN (SELECT id FROM case_versions WHERE case_id IN (${ph}))`).run(...caseIds);
  db.prepare(`DELETE FROM case_tiers WHERE version_id IN (SELECT id FROM case_versions WHERE case_id IN (${ph}))`).run(...caseIds);
  db.prepare(`DELETE FROM case_pity_rules WHERE version_id IN (SELECT id FROM case_versions WHERE case_id IN (${ph}))`).run(...caseIds);
  db.prepare(`DELETE FROM case_limits WHERE case_id IN (${ph})`).run(...caseIds);
  db.prepare(`DELETE FROM case_versions WHERE case_id IN (${ph})`).run(...caseIds);
  db.prepare(`DELETE FROM case_openings WHERE case_id IN (${ph})`).run(...caseIds);
  db.prepare(`DELETE FROM user_case_pity WHERE case_id IN (${ph})`).run(...caseIds);
  db.prepare(`DELETE FROM user_case_opens WHERE case_id IN (${ph})`).run(...caseIds);
  db.prepare(`DELETE FROM collective_cases WHERE case_id IN (${ph})`).run(...caseIds);
  db.prepare(`DELETE FROM cases WHERE id IN (${ph})`).run(...caseIds);
}

if (ids.length) {
  const ph = ids.map(() => '?').join(',');
  db.prepare(`DELETE FROM user_inventory WHERE item_id IN (${ph})`).run(...ids);
  db.prepare(`DELETE FROM user_equipped WHERE item_id IN (${ph})`).run(...ids);
  db.prepare(`DELETE FROM case_items WHERE item_id IN (${ph})`).run(...ids);
  db.prepare(`DELETE FROM case_openings WHERE item_id IN (${ph})`).run(...ids);
  db.prepare(`DELETE FROM bazaar_listings WHERE item_id IN (${ph})`).run(...ids);
  db.prepare(`DELETE FROM sales WHERE item_id IN (${ph})`).run(...ids);
  db.prepare(`UPDATE promo_codes SET item_id = NULL WHERE item_id IN (${ph})`).run(...ids);
  db.prepare(`UPDATE achievement_rewards SET item_id = NULL WHERE item_id IN (${ph})`).run(...ids);
  db.prepare(`DELETE FROM items WHERE id IN (${ph})`).run(...ids);
}

// QA-игрок и его следы
const qaUser = db.prepare("SELECT id FROM users WHERE nickname = 'QA_Игрок'").get();
if (qaUser) {
  const uid = qaUser.id;
  for (const t of ['match_bets', 'match_awards', 'device_accounts', 'user_achievements', 'transactions',
    'wallets', 'room_players', 'match_players', 'user_sessions', 'user_equipped', 'user_inventory',
    'user_case_opens', 'user_case_pity', 'profile_stats', 'user_roles', 'users']) {
    try { db.prepare(`DELETE FROM ${t} WHERE user_id = ?`).run(uid); } catch {}
  }
  db.prepare('DELETE FROM devices WHERE id = ?').run('qa-device-1');
  console.log(`QA-игрок id=${uid} удалён`);
}

db.pragma('wal_checkpoint(TRUNCATE)');
db.pragma('foreign_keys = ON');
const left = db.prepare('SELECT COUNT(*) c FROM items').get();
const leftCases = db.prepare('SELECT COUNT(*) c FROM cases').get();
console.log(`Осталось: предметов ${left.c}, кейсов ${leftCases.c} (магазин чистый)`);
db.close();
