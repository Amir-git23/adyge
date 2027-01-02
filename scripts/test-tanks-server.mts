// «Танки»: сервер — гараж, покупки через кошелёк, каталог с правками, быстрый вход и тик.
// Запуск: pnpm test:tanks-server
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = path.join(ROOT, '.test-tmp', 'tanks-server');
fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(TMP, { recursive: true });
process.env.DATA_DIR = TMP;
process.env.DB_PATH = path.join(TMP, 'adyge.db');

const { db } = await import('../server/src/db/db.ts');
const { credit, getBalance } = await import('../server/src/economy/wallet.ts');
const G = await import('../server/src/tanks/garage.ts');
const M = await import('../server/src/rooms/manager.ts');
await (await import('../server/src/games/loader.ts')).loadGameModules();

let passed = 0, failed = 0;
function ok(name: string, cond: boolean, extra?: unknown) {
  if (cond) { passed++; console.log('  ✓ ' + name); }
  else { failed++; console.log('  ✗ ' + name + (extra !== undefined ? '  ' + JSON.stringify(extra) : '')); }
}
const uid = (nick: string) => Number(db.prepare("INSERT INTO users (nickname, status, created_at) VALUES (?, 'active', ?)").run(nick, Date.now()).lastInsertRowid);
const adminId = uid('admin_t');
const u1 = uid('tank_1'), u2 = uid('tank_2');

console.log('== Гараж: стартер ==');
const g0 = G.getGarage(u1);
ok('всем выдан «Аслан» и он выбран', g0.tanks.find(t => t.id === 'aslan')?.owned && g0.selected === 'aslan');
ok('остальные не куплены', g0.tanks.filter(t => !t.owned).length === 9);
ok('баланс 0', g0.balance === 0);
ok('загрузка по умолчанию — «Аслан» без улучшений', JSON.stringify(G.loadoutsFor([u1])[u1]) === JSON.stringify({ tankId: 'aslan', upgrades: { engine: 0, armor: 0, gun: 0, reload: 0 } }));

console.log('== Покупки ==');
const tryBuy = (id: string, tank: string) => { try { G.buyTank(id, tank); return 'ok'; } catch (e: any) { return e.code; } };
ok('без денег — INSUFFICIENT_FUNDS', tryBuy(u1, 'veter') === 'INSUFFICIENT_FUNDS');
credit(u1, 2000, { reason: 'test' });
ok('купил «Ветер» за 350', tryBuy(u1, 'veter') === 'ok' && getBalance(u1) === 1650);
ok('повторно — ALREADY_OWNED', tryBuy(u1, 'veter') === 'ALREADY_OWNED');
ok('неизвестная машина — NOT_FOUND', tryBuy(u1, 'nope') === 'NOT_FOUND');
ok('не куплено — нельзя выбрать', (() => { try { G.selectTank(u1, 'grom'); return false; } catch (e: any) { return e.code === 'NOT_OWNED'; } })());
ok('выбор купленной', G.selectTank(u1, 'veter') === 'veter' && G.getGarage(u1).selected === 'veter');
const tryUp = (id: number, tank: string, line: string) => { try { return G.buyUpgrade(id, tank, line); } catch (e: any) { return e.code; } };
ok('улучшение чужой машины — NOT_OWNED', tryUp(u2, 'veter', 'gun') === 'NOT_OWNED');
ok('неизвестная линия — VALIDATION', tryUp(u1, 'veter', 'warp') === 'VALIDATION');
const up1 = tryUp(u1, 'veter', 'gun');
ok('первый уровень «Орудия» для «Ветра» (цена 58)', typeof up1 === 'object' && up1.level === 1 && up1.cost === 58 && up1.balance === 1592, up1);
for (let i = 0; i < 4; i++) tryUp(u1, 'veter', 'gun');
ok('пять уровней максимум, дальше MAX_LEVEL', G.getGarage(u1).tanks.find(t => t.id === 'veter')?.upgrades.gun === 5 && tryUp(u1, 'veter', 'gun') === 'MAX_LEVEL');
ok('цена росла: 58+87+131+196+294 = 766', getBalance(u1) === 2000 - 350 - 766, getBalance(u1));
ok('транзакции в истории с причиной tank_upgrade', (db.prepare("SELECT COUNT(*) AS n FROM transactions WHERE user_id = ? AND reason = 'tank_upgrade'").get(u1) as any).n === 5 && (db.prepare("SELECT COUNT(*) AS n FROM transactions WHERE user_id = ? AND reason = 'tank_buy'").get(u1) as any).n === 1);
ok('не хватает денег на линию (4 уровней «Двигателя» = 472 > 884? нет — хватает; проверяем на дорогой машине)', (() => { credit(u2, 10, { reason: 'test' }); G.grantTank(adminId, u2, 'grom'); try { G.buyUpgrade(u2, 'grom', 'engine'); return false; } catch (e: any) { return e.code === 'INSUFFICIENT_FUNDS'; } })());
ok('загрузка отражает выбор и улучшения', JSON.stringify(G.loadoutsFor([u1])[u1]) === JSON.stringify({ tankId: 'veter', upgrades: { engine: 0, armor: 0, gun: 5, reload: 0 } }));
ok('детали гаража: цена следующего уровня', G.garageDetails(u1).details.find(d => d.id === 'veter')?.next.find(n => n.line === 'gun')?.cost === 0 && G.garageDetails(u1).details.find(d => d.id === 'veter')?.next.find(n => n.line === 'engine')?.cost === 58);

console.log('== Каталог: правки ведущего ==')
{
  const cfg0 = G.getTanksConfig();
  ok('10 машин, индекс силы и линии', cfg0.catalog.length === 10 && cfg0.catalog.every(t => typeof t.power === 'object') && cfg0.lines.length === 4 && cfg0.maxLevel === 5);
  ok('стартер бесплатный, 9 платных', cfg0.catalog.filter(t => t.price === 0).length === 1 && cfg0.catalog.filter(t => t.price > 0).length === 9);
  G.saveTanksConfig({ tanks: { grom: { price: 999, disabled: true, stats: { damage: 66 } }, nope: { price: 1 }, nart: { name: 'Нарт-X' } } }, adminId);
  const cfg = G.getTanksConfig();
  ok('цена и отключение применены', cfg.catalog.find(t => t.id === 'grom')?.price === 999 && cfg.catalog.find(t => t.id === 'grom')?.disabled === true);
  ok('характеристика из правки — в матче', cfg.catalog.find(t => t.id === 'grom')?.stats.damage === 66 && cfg.catalog.find(t => t.id === 'grom')?.stats.hp === 140);
  ok('неизвестная машина не сохранена', !G.effectiveCatalog().some(t => t.id === 'nope'));
  ok('переименование', cfg.catalog.find(t => t.id === 'nart')?.name === 'Нарт-X');
  ok('отключённую нельзя купить', (() => { credit(u2, 5000, { reason: 'test' }); try { G.buyTank(u2, 'grom'); return false; } catch (e: any) { return e.code === 'DISABLED'; } })());
  G.resetTankConfig('grom', adminId);
  ok('сброс правки возвращает базу', G.getTanksConfig().catalog.find(t => t.id === 'grom')?.price === 1800 && G.effectiveCatalog().find(t => t.id === 'grom')!.stats.damage === 60);
  ok('неверный патч — ZodError', (() => { try { G.saveTanksConfig({ tanks: { grom: { stats: { armor: 5 } } } }, adminId); return false; } catch (e: any) { return e.name === 'ZodError'; } })());
  ok('аудит записан', (db.prepare("SELECT COUNT(*) AS n FROM admin_audit_log WHERE action = 'tanks_catalog_change'").get() as any).n >= 1);
  ok('выдать машину игроку', (() => { G.grantTank(adminId, 'tank_2', 'sokol'); return G.getGarage(u2).tanks.find(t => t.id === 'sokol')?.owned === true && G.getGarage(u2).tanks.find(t => t.id === 'sokol')?.acquiredBy === 'admin'; })());
  ok('выбранная машина не сгорает после отключения —fallback на «Аслан»', (() => { G.selectTank(u2, 'sokol'); G.saveTanksConfig({ tanks: { sokol: { disabled: true } } }, adminId); const r = G.loadoutsFor([u2])[u2].tankId; G.resetTankConfig('sokol', adminId); return r === 'aslan'; })());
  ok('сброс улучшений', (() => { G.resetUpgrades(adminId, u1, 'veter'); return G.getGarage(u1).tanks.find(t => t.id === 'veter')?.upgrades.gun === 0; })());
}

console.log('== Реальное время: вход и тик ==')
{
  M.registerLoadoutProvider('tanks', G.tanksLoadoutProvider);
  const tanks = M.gameModules.get('tanks');
  ok('модуль «tanks» загружен с realtime и loadouts', !!tanks && tanks.realtime?.tickHz === 50 && tanks.realtime?.inputHz === 60 && tanks.loadouts === 'tanks', tanks?.realtime);
  if (tanks) {
    ok('validateStart: команды с нечётным числом — ошибка', tanks.validateStart!([{ userId: 1, nickname: 'a' }], { mode: 'teams' }) !== null && tanks.validateStart!([{ userId: 1, nickname: 'a' }, { userId: 2, nickname: 'b' }], { mode: 'teams' }) === null && tanks.validateStart!([{ userId: 1, nickname: 'a' }], { mode: 'ffa' }) === null);
    // матч через менеджер: комната двух игроков
    const rid = Number(db.prepare("INSERT INTO rooms (join_code, game_module_id, status, created_at) VALUES ('777777', 'tanks', 'lobby', ?)").run(Date.now()).lastInsertRowid);
    for (const u of [u1, u2]) db.prepare('INSERT INTO room_players (room_id, user_id, joined_at) VALUES (?, ?, ?)').run(rid, u, Date.now());
    G.selectTank(u1, 'aslan');
    let sent: any[] = [];
    // дубль Socket.IO: полные снимки — в комнаты ТВ, выжимки — телефонам комнаты (кроме ТВ)
    (globalThis as any).__io = {
      to: (room: string) => ({
        emit: (ev: string, p: any) => { sent.push([ev, p, room]); },
        except: () => ({ emit: (ev: string, p: any) => { sent.push([ev, p, room + '|phones']); } }),
      }),
    };
    M.startMatch(rid);
    const match = M.activeMatches.get(rid)!;
    ok('createState получил гаражи и каталог', match.state.players.length === 2 && match.state.players[0].tankId === 'aslan' && match.state.players[1].tankId === 'sokol' && typeof match.state.seed === 'number', match.state.players.map((p: any) => p.tankId));
    ok('стартовое состояние разослано (game:public + game:private)', sent.some(([ev, p]) => ev === 'game:public' && p.game === 'tanks') && sent.filter(([ev]) => ev === 'game:private').length === 2);
    sent = [];
    ok('вход принят', M.handleGameInput(rid, u1, { move: { x: 1, y: 0 }, aim: 0, fire: true }) === true);
    ok('вход не вызывает рассылку', sent.length === 0);
    let accepted = 0;
    for (let i = 0; i < 100; i++) if (M.handleGameInput(rid, u1, { move: { x: 1, y: 0 } })) accepted++;
    ok('лимит 60 входов/с на игрока', accepted === 59, accepted);
    ok('чужой комнате — false', M.handleGameInput(rid + 1000, u1, {}) === false);
    match.rate!.clear();
    const t0 = match.state.lastTickAt ?? Date.now();
    M.tickRealtimeMatches();
    ok('тик продвигает время и шлёт состояние', (match.state.lastTickAt ?? 0) >= t0 && sent.some(([ev]) => ev === 'game:public'));
    const full = sent.find(([ev, , room]) => ev === 'game:public' && String(room).startsWith('tv:'));
    const slimOf = (list: typeof sent) => list.find(([ev, , room]) => ev === 'game:public' && String(room).endsWith('|phones'));
    ok('ТВ получает полный снимок арены (препятствия, турели) каждый тик; телефонам — не каждый', !!full && Array.isArray(full[1].obstacles) && !slimOf(sent), { full: !!full, slim: !!slimOf(sent) });
    // ещё 24 тика (итог — 25-й): приватный снимок телефонам каждый третий тик, лёгкая выжимка — на 25-м (раз в 500 мс)
    const privTicks: number[] = [];
    for (let i = 0; i < 24; i++) { sent = []; M.tickRealtimeMatches(); if (sent.some(([ev]) => ev === 'game:private')) privTicks.push(i + 2); }
    const slim = slimOf(sent);
    ok('приватный снимок телефонам — каждый третий тик (≈17 Гц)', privTicks.length === 8 && privTicks[0] === 3 && privTicks[1] === 6, privTicks);
    ok('лёгкая выжимка телефонам — раз в 500 мс, без препятствий', !!slim && slim[1].obstacles === undefined && typeof slim[1].elapsed === 'number', slim ? Object.keys(slim[1]) : null);
    const spawns = await import('../games/tanks/engine.ts');
    ok('вход не меняет позицию мгновенно — только тик (танк на точке возрождения)', spawns.SPAWN_POINTS.some(pt => pt.x === match.state.players[0].x && pt.y === match.state.players[0].y), match.state.players[0].x);
    // прогнать 4 секунды по 50 мс: отсчёт 3 с, затем движение
    for (let i = 0; i < 80; i++) { M.handleGameInput(rid, u1, { move: { x: 1, y: 0 }, aim: 0, fire: false }); match.rate!.clear(); M.tickRealtimeMatches(); await new Promise(r => setTimeout(r, 50)); }
    ok('после отсчёта танк едет', match.state.status === 'playing' && match.state.players[0].x > 151, match.state.players[0].x);
    const pub = tanks.getPublicView!(match.state);
    ok('публичная вьюха несёт турели, зоны, мины, дым, погоду и версию препятствий', Array.isArray(pub.turrets) && Array.isArray(pub.zones) && Array.isArray(pub.mines) && Array.isArray(pub.smokes) && typeof pub.weather === 'string' && typeof pub.obstaclesVersion === 'number' && pub.players.every((p: any) => typeof p.guard === 'number' && typeof p.captures === 'number'), Object.keys(pub));
    const priv = tanks.getPrivateView!(match.state, u1);
    ok('приватная вьюха несёт способность, боеприпас, мины и дым', !!priv.tank?.ability && !!priv.tank?.ammo && typeof priv.tank?.mines === 'number' && typeof priv.tank?.smokes === 'number', priv.tank);
    ok('вход со способностью и миной принимается', M.handleGameInput(rid, u1, { move: { x: 0, y: 0 }, ability: true, drop: 'mine', ammo: 'ap' }) === true);
    sent = [];
    match.paused = true;
    const x = match.state.players[0].x;
    M.tickRealtimeMatches();
    ok('пауза замораживает бой', match.state.players[0].x === x && sent.length === 0);
    match.paused = false;
    // конец боя: ставим время; счёт не вничью (иначе бой уйдёт во внезапную смерть)
    match.state.players[0].score.kills = 3;
    match.state.elapsed = match.state.settings.durationS - 0.01;
    M.tickRealtimeMatches();
    ok('конец боя: game:finished с итогами', match.state.status === 'finished' && sent.some(([ev, p]) => ev === 'game:finished' && Array.isArray(p.results) && p.results.length === 2 && typeof p.results[0].stats.kills === 'number'));
    ok('комната завершена', db.prepare('SELECT status FROM rooms WHERE id = ?').get(rid)!.status === 'finished');
  }
}

console.log('\n== Команды из лобби: выбор сторон, сохранение настроек, старт ==');
{
  const u3 = uid('tank_3'), u4 = uid('tank_4');
  const rid = Number(db.prepare("INSERT INTO rooms (join_code, game_module_id, status, settings_json, created_at) VALUES ('778001', 'tanks', 'lobby', ?, ?)").run(JSON.stringify({ mode: 'teams', gameMode: 'squads', durationS: 120 }), Date.now()).lastInsertRowid);
  for (const u of [u1, u2, u3, u4]) db.prepare('INSERT INTO room_players (room_id, user_id, joined_at) VALUES (?, ?, ?)').run(rid, u, Date.now());
  (globalThis as any).__io = { to: () => ({ emit: () => {}, except: () => ({ emit: () => {} }) }) };
  let st: any = M.setRoomTeam(rid, u2, u2, 'blue');
  ok('игрок выбирает себе команду — выбор лежит в настройках комнаты', st.settings.teams?.[u2] === 'blue' && st.players.length === 4);
  let code = '';
  try { M.setRoomTeam(rid, u1, u3, 'blue'); } catch (e: any) { code = e.code; }
  ok('чужую команду меняет только модератор комнаты (FORBIDDEN)', code === 'FORBIDDEN');
  const Mods = await import('../server/src/rooms/moderators.ts');
  Mods.assignModerator(rid, u1, 'player_mod', adminId);
  st = M.setRoomTeam(rid, u1, u3, 'red');
  ok('модератор комнаты может расставить игроков по командам', st.settings.teams?.[u3] === 'red');
  code = '';
  try { M.setRoomTeam(rid, u1, 999999, 'red'); } catch (e: any) { code = e.code; }
  ok('нельзя выбрать команду игроку не из комнаты', code === 'NOT_FOUND');
  M.setRoomTeam(rid, u3, u3, 'blue');
  M.updateRoomSettings(rid, { mode: 'teams', gameMode: 'squads', durationS: 90, mapId: 2 });
  ok('сохранение настроек ведущим (форма без teams) не теряет выбор команд', JSON.parse(M.getRoomById(rid)!.settings_json).teams?.[u3] === 'blue' && JSON.parse(M.getRoomById(rid)!.settings_json).durationS === 90);
  M.setRoomTeam(rid, u1, u1, 'blue');
  code = ''; let msg = '';
  try { M.startMatch(rid); } catch (e: any) { code = e.code; msg = e.message; }
  ok('неравные команды не стартуют: 422 с подсказкой', code === 'VALIDATION' && /уравновешены: красных 1, синих 3/.test(msg), msg);
  ok('комната осталась в лобби', db.prepare('SELECT status FROM rooms WHERE id = ?').get(rid)!.status === 'lobby');
  M.setRoomTeam(rid, u1, u1, null);
  st = M.getRoomPublicState(rid)!;
  ok('сброс выбора: снова уравновешено', Object.keys(st.settings.teams).length === 2);
  M.startMatch(rid);
  const m = M.activeMatches.get(rid)!;
  ok('«Звенья» стартовали: команды по выбору лобби (без выбора — добор в меньшую), запасы по 8', m.state.players.map((p: any) => p.team).join() === 'red,blue,blue,red' && m.state.teamRespawns.red === 8 && m.state.teamRespawns.blue === 8, m.state.players.map((p: any) => p.team));
  ok('синие стоят на своей стороне', m.state.players.filter((p: any) => p.team === 'blue').every((p: any) => p.x > 1000));
  code = '';
  try { M.setRoomTeam(rid, u1, u1, 'red'); } catch (e: any) { code = e.code; }
  ok('во время боя команды не меняют', code === 'ROOM_STATUS_INVALID');
  // реванш возвращает комнату в лобби; выбор команд при этом сохраняется
  db.prepare("UPDATE rooms SET status = 'finished', finished_at = ? WHERE id = ?").run(Date.now(), rid);
  M.restartRoom(rid);
  ok('после реванша выбор команд сохранён', JSON.parse(M.getRoomById(rid)!.settings_json).teams?.[u2] === 'blue');
}

console.log('\n== v5: боты на сервере — комната одного игрока, итоги без ботов ==');
{
  const u5 = uid('tank_solo');
  const rid = Number(db.prepare("INSERT INTO rooms (join_code, game_module_id, status, settings_json, created_at) VALUES ('779001', 'tanks', 'lobby', ?, ?)").run(JSON.stringify({ durationS: 30 }), Date.now()).lastInsertRowid);
  db.prepare('INSERT INTO room_players (room_id, user_id, joined_at) VALUES (?, ?, ?)').run(rid, u5, Date.now());
  const sent: any[] = [];
  (globalThis as any).__io = {
    to: (room: string) => ({ emit: (ev: string, p: any) => { sent.push([ev, p, room]); } }),
    except: () => ({ emit: (ev: string, p: any) => { sent.push([ev, p, 'phones']); } }),
  };
  let code = '', msg = '';
  try { M.startMatch(rid); } catch (e: any) { code = e.code; msg = e.message; }
  ok('один игрок без ботов — старт отклонён (нужно 2)', code === 'VALIDATION' && /минимум 2/.test(msg), msg);
  ok('в подсказке — как исправить (добавить ботов)', /ботов/.test(msg), msg);
  M.updateRoomSettings(rid, { durationS: 30, bots: 1 });
  M.startMatch(rid);
  const match = M.activeMatches.get(rid)!;
  ok('один игрок + 1 бот: матч создан, две машины', !!match && match.state.players.length === 2 && match.state.players.filter((p: any) => p.bot).length === 1);
  ok('приватный снимок уходит только человеку (1 адресат)', sent.filter(([ev]) => ev === 'game:private').length === 1, sent.filter(([ev]) => ev === 'game:private').length);
  ok('вход бота «с телефона» не принимается', M.handleGameInput(rid, -100, { move: { x: 1, y: 0 } }) === false);
  ok('в таблице матча только реальные пользователи', (db.prepare('SELECT COUNT(*) AS n FROM match_players WHERE match_id = ?').get(match.matchId) as any).n === 1);
  // загнать бой до конца по времени (счёт не вничью — иначе внезапная смерть)
  match.state.status = 'playing'; match.state.countdownLeft = 0;
  match.state.players[0].score.kills = 1;
  match.state.elapsed = match.state.settings.durationS - 0.01;
  M.tickRealtimeMatches(); // первый тик только ставит метку времени
  await new Promise(r => setTimeout(r, 30));
  M.tickRealtimeMatches();
  const fin = sent.find(([ev]) => ev === 'game:finished');
  ok('бой с ботом завершён, итоги — только игрок', match.state.status === 'finished' && !!fin && fin[1].results.length === 1 && fin[1].results[0].userId === u5, fin && fin[1].results.map((r: any) => r.userId));
  const row = db.prepare('SELECT stats_json FROM match_players WHERE match_id = ? AND user_id = ?').get(match.matchId, u5) as any;
  const stats = JSON.parse(row.stats_json);
  ok('в статистике игрока есть botKills/botDamage', typeof stats.botKills === 'number' && typeof stats.botDamage === 'number', stats);
  const roomsAfter = M.getRoomById(rid)!;
  ok('комната завершена', roomsAfter.status === 'finished');
}

console.log(`\nИтого: ${passed} пройдено, ${failed} провалено`);
process.exit(failed ? 1 : 0);
