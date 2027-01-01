// «Танки»: камуфляжи — заливка предметов и «Танкового кейса», кейс открывается через общий openCase,
// надетый камуфляж попадает в загрузку игрока (tanksLoadoutProvider), снятый — нет.
// Запуск: pnpm test:tanks-camo
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = path.join(ROOT, '.test-tmp', 'tanks-camo');
fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(TMP, { recursive: true });
process.env.DATA_DIR = TMP;
process.env.DB_PATH = path.join(TMP, 'adyge.db');

const { db } = await import('../server/src/db/db.ts');
const { credit, getBalance } = await import('../server/src/economy/wallet.ts');
const { grantItem } = await import('../server/src/inventory/items.ts');
const { getActiveVersion, getCaseWithChances, openCase } = await import('../server/src/cases/logic.ts');
const K = await import('../server/src/tanks/cosmetics.ts');
const G = await import('../server/src/tanks/garage.ts');
await (await import('../server/src/games/loader.ts')).loadGameModules();

let passed = 0, failed = 0;
function ok(name: string, cond: boolean, extra?: unknown) {
  if (cond) { passed++; console.log('  ✓ ' + name); }
  else { failed++; console.log('  ✗ ' + name + (extra !== undefined ? '  ' + JSON.stringify(extra) : '')); }
}
const uid = (nick: string) => Number(db.prepare("INSERT INTO users (nickname, status, created_at) VALUES (?, 'active', ?)").run(nick, Date.now()).lastInsertRowid);
const count = (sql: string, ...a: unknown[]) => (db.prepare(sql).get(...a) as any).n as number;
const itemId = (code: string) => (db.prepare('SELECT id FROM items WHERE code = ?').get(code) as any).id as number;

console.log('== Заливка: идемпотентна ==');
K.ensureTankCosmeticsSeed();
K.ensureTankCosmeticsSeed();
ok('8 предметов-камуфляжей', count("SELECT COUNT(*) AS n FROM items WHERE category = 'tank_camouflage'") === 8);
ok('у каждого рисунок в preview_config и цвет', (db.prepare("SELECT preview_config, color FROM items WHERE category = 'tank_camouflage'").all() as any[]).every(r => { const c = JSON.parse(r.preview_config); return typeof c.pattern === 'string' && c.colors.length >= 2 && r.color === c.colors[0]; }));
ok('редкости подобраны по таблице: 2 обычных, 2 редких, 2 эпических, 1 легендарный, 1 мифический', ['common', 'rare', 'epic', 'legendary', 'mythic'].map(r => count("SELECT COUNT(*) AS n FROM items i JOIN rarities r ON r.id = i.rarity_id WHERE i.category = 'tank_camouflage' AND r.code = ?", r)).join(',') === '2,2,2,1,1');
const shop = db.prepare("SELECT code, price, in_shop, sell_price, soulbound FROM items WHERE category = 'tank_camouflage' ORDER BY id").all() as any[];
ok('обычные — в магазине по 120, остальные только из кейса', shop.filter(i => i.in_shop === 1).length === 2 && shop.filter(i => i.in_shop === 1).every(i => i.price === 120) && shop.filter(i => i.in_shop === 0).every(i => i.price === null), shop.map(i => [i.code, i.price, i.in_shop]));
ok('не привязаны к душе, дубли можно продать', shop.every(i => i.soulbound === 0 && i.sell_price > 0));
ok('1 кейс «Танковый кейс», лотерея, билет 150, активен', count('SELECT COUNT(*) AS n FROM cases') === 1 && (() => { const c = db.prepare('SELECT * FROM cases').get() as any; return c.code === 'tanks_camo_case' && c.name === 'Танковый кейс' && c.kind === 'lottery' && c.ticket_price === 150 && c.active === 1; })());
const av = getActiveVersion((db.prepare('SELECT id FROM cases').get() as any).id)!;
ok('активная версия: 8 предметов, 5 ярусов редкостей', !!av && av.items.length === 8 && av.tiers.length === 5, av);
ok('веса целые и в заданных пропорциях (30/30/12/12/8/5/2,5/0,5 → ×2)', av.items.map(i => i.weight).sort((a, b) => b - a).join(',') === '60,60,24,24,16,10,5,1' && av.tiers.reduce((s, t) => s + t.weight, 0) === 200, { items: av.items.map(i => i.weight), tiers: av.tiers });
ok('вес яруса = сумма весов его предметов', av.tiers.every(t => t.weight === av.items.filter(i => i.rarityId === t.rarityId).reduce((s, i) => s + i.weight, 0)));
ok('повторная заливка не дублирует', count('SELECT COUNT(*) AS n FROM case_versions') === 1 && count('SELECT COUNT(*) AS n FROM case_items') === 8 && count('SELECT COUNT(*) AS n FROM case_tiers') === 5);

console.log('== Кейс открывается через общий механизм ==');
const u1 = uid('camo_1'), u2 = uid('camo_2');
const caseId = (db.prepare('SELECT id FROM cases').get() as any).id as number;
credit(u1, 1000, { reason: 'test' });
const chances = getCaseWithChances(u1, caseId)!;
ok('шансы считаются: обычные по 30 %, мифический 0,5 %', !!chances && Math.abs(chances.items.find(i => i.code === 'camo_stripes_ash')!.probability - 0.3) < 1e-9 && Math.abs(chances.items.find(i => i.code === 'camo_ashen_king')!.probability - 0.005) < 1e-9, chances?.items.map(i => [i.code, i.probability]));
const r = openCase(u1, caseId);
ok('открыт за 150 из кошелька, выпал камуфляж', r.kind === 'lottery' && r.ticketPaid === 150 && r.itemCategory === 'tank_camouflage' && getBalance(u1) === 850 && !!r.previewConfig?.pattern, r);
ok('выпавший предмет в инвентаре', count('SELECT COUNT(*) AS n FROM user_inventory WHERE user_id = ? AND item_id = ?', u1, r.itemId) === 1 && (db.prepare('SELECT quantity FROM user_inventory WHERE user_id = ? AND item_id = ?').get(u1, r.itemId) as any).quantity === 1);

console.log('== Гараж: надеть и снять ==');
const tryCamo = (id: number, code: string | null) => { try { return G.setCamo(id, code); } catch (e: any) { return e.code; } };
ok('до покупки в гараже 8 камуфляжей, ни одного нет и ничего не надето', (() => { const c = G.getCamos(u2); return c.length === 8 && c.every(x => !x.owned && !x.equipped) && c[0].code === 'camo_stripes_ash' && c[0].rarityName === 'Обычная' && c[7].rarityName === 'Мифическая'; })(), G.getCamos(u2).map(c => [c.code, c.rarityName]));
ok('не купленный нельзя надеть — NOT_OWNED', tryCamo(u2, 'camo_tiger_night') === 'NOT_OWNED');
ok('неизвестный код — NOT_FOUND', tryCamo(u2, 'camo_noire') === 'NOT_FOUND');
ok('предмет другой категории — NOT_FOUND', tryCamo(u2, 'tank_case_ticket') === 'NOT_FOUND');
const tiger = itemId('camo_tiger_night');
grantItem(u1, tiger, 1, 'test');
ok('надетый камуфляж — в загрузке игрока', (() => { const code = G.setCamo(u1, 'camo_tiger_night'); const lo = G.loadoutsFor([u1])[u1]; return code === 'camo_tiger_night' && lo.tankId === 'aslan' && JSON.stringify(lo.camo) === JSON.stringify({ pattern: 'tiger', colors: ['#15181d', '#c7862b', '#e9b45a'] }); })(), G.loadoutsFor([u1])[u1]);
ok('провайдер отдаёт то же самое', JSON.stringify(G.tanksLoadoutProvider.loadouts([u1])[u1].camo) === JSON.stringify({ pattern: 'tiger', colors: ['#15181d', '#c7862b', '#e9b45a'] }));
ok('у другого игрока камуфляжа нет — ключа camo в загрузке тоже', !('camo' in G.loadoutsFor([u1, u2])[u2]));
ok('в гараже отмечен как надетый', G.getCamos(u1).find(c => c.code === 'camo_tiger_night')!.equipped === true && G.garageDetails(u1).camos.filter(c => c.equipped).length === 1);
ok('смена: заменить на другой из инвентаря', (() => { grantItem(u1, r.itemId, 0, 'test'); G.setCamo(u1, (db.prepare('SELECT code FROM items WHERE id = ?').get(r.itemId) as any).code); const c = G.garageDetails(u1).camos; return c.filter(x => x.equipped).length === 1 && c.find(x => x.equipped)!.code !== 'camo_tiger_night' && count('SELECT COUNT(*) AS n FROM user_equipped WHERE user_id = ? AND slot = ?', u1, 'tank_camouflage') === 1; })());
ok('снят (none) — в загрузке camo нет', G.setCamo(u1, 'none') === null && !G.loadoutsFor([u1])[u1].camo && count('SELECT COUNT(*) AS n FROM user_equipped WHERE user_id = ? AND slot = ?', u1, 'tank_camouflage') === 0);
ok('снят (null) повторно — без ошибки', G.setCamo(u1, null) === null);
// испорченный preview_config → без рисунка
G.setCamo(u1, 'camo_tiger_night');
db.prepare('UPDATE items SET preview_config = ? WHERE id = ?').run('{"pattern":"nope","colors":["#000000","#ffffff"]}', tiger);
ok('неизвестный рисунок в preview_config — загрузка без camo, гараж показывает пустой рисунок', !G.loadoutsFor([u1])[u1].camo && G.getCamos(u1).find(c => c.code === 'camo_tiger_night')!.pattern === null);
db.prepare('UPDATE items SET preview_config = ? WHERE id = ?').run('{not json', tiger);
ok('испорченный JSON — тоже без camo', !G.loadoutsFor([u1])[u1].camo);
db.prepare('UPDATE items SET preview_config = ? WHERE id = ?').run(JSON.stringify({ pattern: 'tiger', colors: ['#15181d', '#c7862b', '#e9b45a'] }), tiger);
ok('архив предмета снимает камуфляж с загрузки', (() => { db.prepare('UPDATE items SET archived_at = ? WHERE id = ?').run(Date.now(), tiger); const no = !G.loadoutsFor([u1])[u1].camo; db.prepare('UPDATE items SET archived_at = NULL WHERE id = ?').run(tiger); return no && !!G.loadoutsFor([u1])[u1].camo; })());
ok('событие equipped:changed уходит владельцу', (() => { const got: any[] = []; (globalThis as any).__io = { to: (room: string) => ({ emit: (ev: string, p: any) => got.push([room, ev, p]) }) }; G.setCamo(u1, null); delete (globalThis as any).__io; return got.some(([room, ev, p]) => room === `user:${u1}` && ev === 'equipped:changed' && p.equipped.tank_camouflage === undefined); })());

console.log(`\nИтого: ${passed} пройдено, ${failed} провалено`);
process.exit(failed ? 1 : 0);
