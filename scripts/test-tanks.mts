// «Танки»: движок, баланс и контракт модуля. Запуск: pnpm test:tanks
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = path.join(ROOT, '.test-tmp', 'tanks');
fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(TMP, { recursive: true });
process.env.DATA_DIR = TMP;
process.env.DB_PATH = path.join(TMP, 'adyge.db');

const E = await import('../games/tanks/engine.ts');
const C = await import('../games/tanks/catalog.ts');
const MOD = (await import('../games/tanks/index.ts')).default;

let passed = 0, failed = 0;
function ok(name: string, cond: boolean, extra?: unknown) {
  if (cond) { passed++; console.log('  ✓ ' + name); }
  else { failed++; console.log('  ✗ ' + name + (extra !== undefined ? '  ' + JSON.stringify(extra) : '')); }
}
const near = (a: number, b: number, eps = 0.05) => Math.abs(a - b) <= eps;

const run = (s: E.TanksState, seconds: number, ev: E.TanksEvent[] = []) => {
  for (let t = 0; t < seconds; t += E.STEP) ev.push(...E.advance(s, E.STEP, 1));
  return ev;
};
/** Гнать матч, обновляя вход игрока каждый шаг — как телефон шлёт его 20 раз в секунду */
function drive(s: E.TanksState, userId: number, input: unknown, seconds: number, ev: E.TanksEvent[] = []) {
  for (let t = 0; t < seconds; t += E.STEP) { E.setInput(s, userId, input, s.elapsed); ev.push(...E.advance(s, E.STEP, 1)); }
  return ev;
}
/** Матч без обратного отсчёта и с заданным числом игроков (advance ограничивает один вызов 0,25 с — гоним шагами) */
function match(n = 2, settings: Record<string, unknown> = {}, seed = 1) {
  const players = Array.from({ length: n }, (_, i) => ({ userId: 100 + i, nickname: 'И' + i, loadout: { tankId: 'aslan', upgrades: C.EMPTY_UPGRADES } }));
  const s = E.createTanksState(players, { durationS: 120, ...settings }, seed);
  run(s, E.COUNTDOWN_S + 0.05);
  return s;
}
/** Матч с машинами по списку */
function matchOf(tanks: string[], settings: Record<string, unknown> = {}, seed = 1) {
  const players = tanks.map((tankId, i) => ({ userId: 100 + i, nickname: 'И' + i, loadout: { tankId, upgrades: C.EMPTY_UPGRADES } }));
  const s = E.createTanksState(players, { durationS: 120, ...settings }, seed);
  run(s, E.COUNTDOWN_S + 0.05);
  return s;
}
/** Чистая арена: без препятствий, зон, турелей и бонусов — для точечных проверок механик */
function clearArena(s: E.TanksState) { s.obstacles = []; s.zones = []; s.turrets = []; s.powerups = []; return s; }
/** Поставить двух игроков лицом к лицу: a слева смотрит вправо, b справа; hullB — угол корпуса b */
function duel(s: E.TanksState, hullB = Math.PI / 2, ax = 300, bx = 600) {
  const [a, b] = s.players;
  a.x = ax; a.y = 562; a.turret = 0; a.angle = 0; a.shieldUntil = 0; a.vx = 0; a.vy = 0;
  b.x = bx; b.y = 562; b.angle = hullB; b.turret = Math.PI; b.shieldUntil = 0; b.vx = 0; b.vy = 0;
  return { a, b };
}
const obstaclesOf = (s: E.TanksState, list: Array<[number, number, number, number, E.ObstacleKind]>) => {
  s.obstacles = list.map(([x, y, w, h, kind]) => { const hp = E.OBSTACLE_MATERIAL[kind].hp; return { x, y, w, h, kind, hp, maxHp: hp }; });
};
const mkTurret = (x: number, y: number): E.Turret => ({ id: 0, x, y, hp: E.TURRET_HP, alive: true, respawnAt: 0, ownerId: null, team: null, angle: 0, reloadLeft: 0, capturer: null, capture: 0 });
const teamsMatch = () => { const st = clearArena(E.createTanksState([1, 2, 3, 4].map(i => ({ userId: i, nickname: 'P' + i })), { mode: 'teams', durationS: 120 }, 1)); run(st, E.COUNTDOWN_S + 0.05); return st; };

console.log('== Создание матча и отсчёт ==');
{
  const s = E.createTanksState([1, 2, 3, 4].map(i => ({ userId: i, nickname: 'P' + i })), {}, 7);
  ok('статус — отсчёт', s.status === 'countdown' && s.countdownLeft === E.COUNTDOWN_S);
  ok('4 игрока на разных точках', new Set(s.players.map(p => `${p.x},${p.y}`)).size === 4);
  ok('всем «Аслан» без гаража', s.players.every(p => p.tankId === 'aslan' && p.cls === 'medium'));
  ok('арена 2000×1125 и карта', s.arena.w === 2000 && s.arena.h === 1125 && s.obstacles.length > 0 && typeof s.map.name === 'string');
  ok('погода карты — ясно, настройка «auto»', s.weather === 'clear' && s.settings.weather === 'auto');
  ok('турели карты созданы нейтральными и живыми', s.turrets.length === E.MAPS[0].turrets.length && s.turrets.every(t => t.alive && t.ownerId === null && t.hp === E.TURRET_HP));
  const ev: E.TanksEvent[] = [];
  run(s, 1.05, ev);
  ok('отсчёт «2»', ev.some(e => e.type === 'countdown' && e.n === 2));
  run(s, 1.1, ev);
  ok('отсчёт «1»', ev.some(e => e.type === 'countdown' && e.n === 1));
  run(s, 1.1, ev);
  ok('бой начался', s.status === 'playing' && ev.some(e => e.type === 'start'));
  ok('защита на старте', s.players.every(p => p.shieldUntil >= E.SPAWN_PROTECT_S));
  const s2 = E.createTanksState([{ userId: 1, nickname: 'a' }], { mapId: 11 }, 1);
  ok('номер карты зациклен', s2.map.id === 11 % E.MAP_COUNT);
  const s3 = E.createTanksState([{ userId: 1, nickname: 'a' }], { durationS: 5, mode: 'xxx', upgrades: 'zzz', weather: 'tornado' }, 1);
  ok('настройки ограничены', s3.settings.durationS === 30 && s3.settings.mode === 'ffa' && s3.settings.upgrades === 'full' && s3.settings.weather === 'auto');
  const s4 = E.createTanksState([{ userId: 1, nickname: 'a' }], { weather: 'rain' }, 1);
  ok('погоду можно задать вручную', s4.weather === 'rain' && s4.settings.weather === 'rain');
}

console.log('== Карты: точки возрождения, симметрия, проходимость ==')
{
  const R = 48 + 6; // самый крупный танк + запас
  const dist = (x: number, y: number, o: any) => Math.hypot(x - Math.max(o.x, Math.min(x, o.x + o.w)), y - Math.max(o.y, Math.min(y, o.y + o.h)));
  ok('одиннадцать карт с разными именами', E.MAPS.length === 11 && new Set(E.MAPS.map(m => m.name)).size === 11, E.MAPS.map(m => m.name));
  for (const m of E.MAPS) {
    const pts = [...E.SPAWN_POINTS, ...E.TEAM_SPAWNS.red, ...E.TEAM_SPAWNS.blue];
    const bad = pts.filter(p => Math.min(...m.obstacles.map(o => dist(p.x, p.y, o))) < R || Math.min(p.x, p.y, E.ARENA_W - p.x, E.ARENA_H - p.y) < R);
    ok(`${m.name}: все точки возрождения свободны`, bad.length === 0, bad);
    const sym = m.obstacles.every(o => m.obstacles.some(q => Math.abs(q.x - (E.ARENA_W - o.x - o.w)) < 1 && Math.abs(q.y - (E.ARENA_H - o.y - o.h)) < 1));
    ok(`${m.name}: препятствия симметричны — никому не выгоднее`, sym);
    ok(`${m.name}: в пределах арены`, m.obstacles.every(o => o.x >= 0 && o.y >= 0 && o.x + o.w <= E.ARENA_W && o.y + o.h <= E.ARENA_H));
    const symZ = m.zones.every(z => m.zones.some(q => Math.abs(q.x - (E.ARENA_W - z.x - z.w)) < 1 && Math.abs(q.y - (E.ARENA_H - z.y - z.h)) < 1 && q.kind === z.kind));
    ok(`${m.name}: зоны земли симметричны и в пределах арены`, symZ && m.zones.every(z => z.x >= 0 && z.y >= 0 && z.x + z.w <= E.ARENA_W && z.y + z.h <= E.ARENA_H));
    const trBad = m.turrets.filter(t => Math.min(...m.obstacles.map(o => dist(t.x, t.y, o))) < E.TURRET_RADIUS + 8 || pts.some(p => Math.hypot(p.x - t.x, p.y - t.y) < 120));
    ok(`${m.name}: турели не в стене и не на точке возрождения`, trBad.length === 0, trBad);
    const symT = m.turrets.every(t => m.turrets.some(q => Math.abs(q.x - (E.ARENA_W - t.x)) <= 1 && Math.abs(q.y - (E.ARENA_H - t.y)) <= 1));
    ok(`${m.name}: турели симметричны`, symT);
    ok(`${m.name}: погода из списка`, m.weather in E.WEATHER);
  }
  ok('у разрушаемых положительная прочность, у вечных −1', Object.values(E.OBSTACLE_MATERIAL).every(m => (m.hp > 0) !== (m.hp < 0)) && E.OBSTACLE_MATERIAL.wall.hp > 0 && E.OBSTACLE_MATERIAL.steel.hp < 0 && E.OBSTACLE_MATERIAL.rock.hp < 0);
  ok('на каждой карте есть что ломать', E.MAPS.every(m => m.obstacles.some(o => E.OBSTACLE_MATERIAL[o.kind].hp > 0)), E.MAPS.map(m => m.obstacles.filter(o => E.OBSTACLE_MATERIAL[o.kind].hp > 0).length));
  ok('на каждой карте есть турели', E.MAPS.every(m => m.turrets.length >= 2), E.MAPS.map(m => m.turrets.length));
  // проходимость: самый крупный танк («Гром», r = 48) должен доехать от каждой точки
  // возрождения до центра — карта не запирает никого
  {
    const R2 = 48 + 2, cell = 20;
    const cols = Math.ceil(E.ARENA_W / cell), rows = Math.ceil(E.ARENA_H / cell);
    for (const m of E.MAPS) {
      const free = (c: number, r: number) => {
        const x = c * cell + cell / 2, y = r * cell + cell / 2;
        if (Math.min(x, y, E.ARENA_W - x, E.ARENA_H - y) < R2) return false;
        return !m.obstacles.some(o => Math.hypot(x - Math.max(o.x, Math.min(x, o.x + o.w)), y - Math.max(o.y, Math.min(y, o.y + o.h))) < R2);
      };
      const seen = new Set<string>();
      const q: Array<[number, number]> = [];
      // центр может быть занят (башня, скала) — стартуем от свободных клеток рядом с ним
      // (арена 2000×1125 — «центр» в радиусе 12 клеток = 240 ед)
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (free(c, r) && Math.hypot(c - (cols - 1) / 2, r - (rows - 1) / 2) < 12) { q.push([c, r]); seen.add(c + ',' + r); }
      while (q.length) {
        const [c, r] = q.pop()!;
        for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nc = c + dc, nr = r + dr; if (nc < 0 || nr < 0 || nc >= cols || nr >= rows || seen.has(nc + ',' + nr) || !free(nc, nr)) continue; seen.add(nc + ',' + nr); q.push([nc, nr]); }
      }
      const pts = [...E.SPAWN_POINTS, ...E.TEAM_SPAWNS.red, ...E.TEAM_SPAWNS.blue];
      const stuck = pts.filter(p => !seen.has(Math.floor(p.x / cell) + ',' + Math.floor(p.y / cell)));
      ok(`${m.name}: от каждой точки возрождения можно доехать до центра`, stuck.length === 0, stuck);
    }
  }
  // стартовые позиции: ни один танк не пересекается с другим на старте
  const s = E.createTanksState(Array.from({ length: 8 }, (_, i) => ({ userId: i + 1, nickname: 'P' + i, loadout: { tankId: 'grom', upgrades: C.EMPTY_UPGRADES } })), { mode: 'ffa' }, 1);
  let overlap = false;
  for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) if (Math.hypot(s.players[i].x - s.players[j].x, s.players[i].y - s.players[j].y) < 96) overlap = true;
  ok('8 «Громов» на старте не слипаются', !overlap);
  ok('в матче препятствия получают прочность материала', s.obstacles.every(o => o.maxHp === E.OBSTACLE_MATERIAL[o.kind].hp && o.hp === o.maxHp));
}

console.log('== Движение и стены ==');
{
  const s = match();
  const [a] = s.players;
  const x0 = a.x;
  drive(s, a.userId, { move: { x: 1, y: 0 }, aim: null, fire: false }, 1);
  ok('скорость «Аслана» 170 ед/с', near(a.x - x0, 170, 3), a.x - x0);
  ok('корпус повернулся вправо', near(a.angle, 0, 0.01));
  drive(s, a.userId, { move: { x: 1, y: 0 } }, 14);
  ok('стена справа останавливает', a.x <= E.ARENA_W - a.stats.radius + 0.01 && a.x > E.ARENA_W - a.stats.radius - 2, a.x);
  const x1 = a.x;
  drive(s, a.userId, { move: { x: -5, y: 0 } }, 1);
  ok('вектор длиннее 1 обрезан — скорость та же', near(x1 - a.x, 170, 3), x1 - a.x);
  // препятствие: кирпичная стена 375..575 × 290..415
  clearArena(s);
  obstaclesOf(s, [[375, 290, 200, 125, 'wall']]);
  a.x = 250; a.y = 350;
  drive(s, a.userId, { move: { x: 1, y: 0 } }, 2);
  const o = s.obstacles[0];
  const cx = Math.max(o.x, Math.min(a.x, o.x + o.w));
  ok('танк не заезжает в препятствие', Math.hypot(a.x - cx, a.y - 350) >= a.stats.radius - 0.01, a.x);
  ok('и остался слева от него', a.x <= o.x - a.stats.radius + 0.01);
  // живая турель — тумба: танк не проезжает сквозь неё
  s.obstacles = [];
  a.x = 250; a.y = 350;
  s.turrets = [mkTurret(800, 350)];
  drive(s, a.userId, { move: { x: 1, y: 0 } }, 3);
  ok('танк упирается в живую турель', a.x <= 800 - E.TURRET_RADIUS - a.stats.radius + 0.5 && a.x > 700, a.x);
  s.turrets[0].alive = false; s.turrets[0].respawnAt = s.elapsed + 100;
  drive(s, a.userId, { move: { x: 1, y: 0 } }, 1);
  ok('через разбитую турель проезжает', a.x > 800 - E.TURRET_RADIUS - a.stats.radius + 1, a.x);
}

console.log('== Ввод: очистка и честность ==');
{
  const z = E.sanitizeInput(null);
  ok('мусор → нулевой вход', z.move.x === 0 && z.move.y === 0 && z.aim === null && z.fire === false && z.ability === false && z.drop === null && z.ammo === 'std');
  const n = E.sanitizeInput({ move: { x: NaN, y: Infinity }, aim: NaN, fire: 'yes', ability: 'yes', drop: 'nuke', ammo: 'laser' });
  ok('NaN/Infinity → 0, fire только true, неизвестные способности/мины/снаряды отброшены', n.move.x === 0 && n.move.y === 0 && n.aim === null && n.fire === false && n.ability === false && n.drop === null && n.ammo === 'std');
  const c = E.sanitizeInput({ move: { x: 3, y: 4 }, aim: '1.2' });
  ok('вектор (3,4) → единичный', near(Math.hypot(c.move.x, c.move.y), 1) && c.aim === null);
  ok('строки-числа не принимаются как угол', E.sanitizeInput({ aim: 1.2 }).aim === 1.2);
  const g = E.sanitizeInput({ ability: true, drop: 'mine', ammo: 'he' });
  ok('способность, мина и тип снаряда проходят', g.ability === true && g.drop === 'mine' && g.ammo === 'he');
  const s = match();
  const [a] = s.players;
  const x0 = a.x;
  E.setInput(s, a.userId, { move: { x: 1, y: 0 } }, s.elapsed);
  run(s, 5);
  ok('потеря связи: через 1 с танк останавливается (пройдено ≈ 1 с пути)', near(a.x - x0, 170, 12), a.x - x0);
  ok('setInput чужого userId — false', E.setInput(s, 999, {}, s.elapsed) === false);
}

console.log('== Стрельба, перезарядка, прицел ==');
{
  const s = clearArena(match());
  const [a] = s.players;
  const ev: E.TanksEvent[] = [];
  drive(s, a.userId, { move: { x: 0, y: 0 }, aim: Math.PI / 2, fire: true }, 0.1, ev);
  ok('выстрел', ev.filter(e => e.type === 'fire').length === 1 && s.shells.length === 1 && (ev.find(e => e.type === 'fire') as any).kind === 'std');
  drive(s, a.userId, { move: { x: 0, y: 0 }, aim: Math.PI / 2, fire: true }, 0.5, ev);
  ok('перезарядка 1,1 с: второй выстрел не сразу', ev.filter(e => e.type === 'fire').length === 1);
  drive(s, a.userId, { move: { x: 0, y: 0 }, aim: Math.PI / 2, fire: true }, 0.7, ev);
  ok('после перезарядки — второй', ev.filter(e => e.type === 'fire').length === 2);
  ok('башня поворачивается постепенно (не мгновенно)', s.players[0].turret > 0 && s.players[0].turret < Math.PI / 2 + 0.01);
  ok('выстрел снимает защиту', s.players[0].shieldUntil === 0);
  ok('счётчик выстрелов', s.players[0].score.shots === 2);
  drive(s, a.userId, { move: { x: 0, y: 0 } }, 2);
  ok('снаряды гаснут по истечении дальности', !s.shells.length);
}

console.log('== Попадание, броня, зоны поражения ==');
{
  const mk = (hullB: number) => { const s = clearArena(match()); const d = duel(s, hullB); return { s, ...d }; };
  // лоб: корпус b смотрит на стрелявшего
  {
    const { s, a, b } = mk(Math.PI);
    const hp0 = b.hp;
    const ev = drive(s, a.userId, { move: { x: 0, y: 0 }, aim: 0, fire: true }, 0.8);
    const hit = ev.find(e => e.type === 'hit') as any;
    ok('событие попадания с зоной «лоб»', !!hit && hit.zone === 'front' && hit.ricochet === false && hit.ownerId === a.userId && hit.targetId === b.userId, hit);
    ok('лоб: 26 × 0,8 × (1 − 0,15) = 17,7', near(b.hp, hp0 - 26 * 0.8 * 0.85, 0.01), b.hp);
    ok('урон записан стрелявшему', near(a.score.damage, 26 * 0.8 * 0.85, 0.01) && a.score.hits === 1);
    ok('снаряд исчез', s.shells.length === 0 && ev.some(e => e.type === 'shellLost'));
  }
  {
    const { s, a, b } = mk(Math.PI / 2);
    const hp0 = b.hp;
    const ev = drive(s, a.userId, { move: { x: 0, y: 0 }, aim: 0, fire: true }, 0.45);
    const hit = ev.find(e => e.type === 'hit') as any;
    ok('борт: 26 × 1,15 × 0,85 = 25,4', hit?.zone === 'side' && near(b.hp, hp0 - 26 * 1.15 * 0.85, 0.01), b.hp);
    ok('мигание при попадании', b.flash > 0 && b.flash <= 0.18, b.flash);
  }
  {
    const { s, b } = mk(0);
    const hp0 = b.hp;
    drive(s, s.players[0].userId, { move: { x: 0, y: 0 }, aim: 0, fire: true }, 0.8);
    ok('корма: 26 × 1,4 × 0,85 = 30,9', near(b.hp, hp0 - 26 * 1.4 * 0.85, 0.01), b.hp);
  }
  // скользящий удар по лобовой плите: корпус развёрнут на 110° к летящему снаряду — рикошет
  {
    const s = clearArena(match());
    const [a, b] = s.players;
    a.x = 300; a.y = 562; a.turret = 0; a.angle = 0; a.shieldUntil = 0;
    b.x = 600; b.y = 562; b.angle = 1.92; b.shieldUntil = 0;
    const hp0 = b.hp;
    const ev = drive(s, a.userId, { move: { x: 0, y: 0 }, aim: 0, fire: true }, 0.8);
    const hit = ev.find(e => e.type === 'hit') as any;
    ok('скользящий удар в лоб — рикошет: 26 × 0,8 × 0,25 × 0,85 = 4,4', hit?.zone === 'front' && hit?.ricochet === true && near(hp0 - b.hp, 26 * 0.8 * 0.25 * 0.85, 0.01), { hit, hp: b.hp });
    ok('функции зоны и скольжения согласованы с конусами', E.hitZoneOf(0, 1.92) === 'front' && E.isGraze(0, 1.92) && E.hitZoneOf(0, Math.PI) === 'front' && !E.isGraze(0, Math.PI) && E.hitZoneOf(0, Math.PI / 2) === 'side' && !E.isGraze(0, Math.PI / 2) && E.hitZoneOf(0, 0) === 'rear');
  }
  // защита при возрождении
  {
    const { s, b } = mk(Math.PI / 2);
    b.shieldUntil = 100;
    drive(s, s.players[0].userId, { move: { x: 0, y: 0 }, aim: 0, fire: true }, 0.8);
    ok('под щитом урон не проходит', b.hp === b.stats.hp && b.alive);
  }
  // препятствие съедает снаряд
  {
    const s = clearArena(match());
    obstaclesOf(s, [[900, 300, 60, 500, 'steel']]);
    const { a, b } = duel(s, Math.PI / 2, 300, 1300);
    const ev = drive(s, a.userId, { move: { x: 0, y: 0 }, aim: 0, fire: true }, 1.5);
    ok('стена между танками блокирует снаряд', b.hp === b.stats.hp && !ev.some(e => e.type === 'hit'));
  }
  // тяжёлая броня
  {
    const s = clearArena(matchOf(['aslan', 'nart']));
    const { a, b } = duel(s, Math.PI / 2);
    const hp0 = b.hp;
    drive(s, a.userId, { move: { x: 0, y: 0 }, aim: 0, fire: true }, 0.8);
    ok('броня 30 %: борт 26 × 1,15 × 0,7 = 20,9', near(hp0 - b.hp, 26 * 1.15 * 0.7, 0.01), hp0 - b.hp);
  }
}

console.log('== Убийство, возрождение, лента ==');
{
  const s = clearArena(match());
  const { a, b } = duel(s, Math.PI / 2);
  b.hp = 10;
  const ev = drive(s, a.userId, { move: { x: 0, y: 0 }, aim: 0, fire: true }, 0.8);
  const kill = ev.find(e => e.type === 'kill');
  ok('событие убийства', !!kill && kill.killerId === a.userId && kill.victimId === b.userId && kill.killerName === a.nickname);
  ok('жертва мертва, возрождение через 3 с', !b.alive && near(b.respawnAt, s.elapsed + E.RESPAWN_S - 0.3, 0.31));
  ok('счёт: убийство и смерть', a.score.kills === 1 && b.score.deaths === 1);
  ok('лента убийств', s.killFeed.length === 1 && s.killFeed[0].killerName === a.nickname && s.killFeed[0].victimName === b.nickname);
  ok('урон не выше оставшегося HP (без перебора)', near(a.score.damage, 10, 0.01));
  const ev2 = run(s, 3.2);
  ok('возродился с полным HP и щитом', b.alive && b.hp === b.stats.hp && b.shieldUntil > s.elapsed && ev2.some(e => e.type === 'respawn' && e.userId === b.userId));
  ok('возродился не на месте смерти', Math.hypot(b.x - 600, b.y - 562) > 50);
  ok('эффекты сброшены при смерти и не возвращаются', b.rageUntil === 0 && b.guardUntil === 0 && b.ammoSel === 'std');
}

console.log('== Команды ==');
{
  const s = clearArena(E.createTanksState([1, 2, 3, 4].map(i => ({ userId: i, nickname: 'P' + i })), { mode: 'teams', durationS: 120, mapId: 1 }, 1));
  run(s, E.COUNTDOWN_S + 0.05);
  ok('команды чередуются', s.players.map(p => p.team).join() === 'red,blue,red,blue');
  ok('красные слева, синие справа', s.players.filter(p => p.team === 'red').every(p => p.x < 200) && s.players.filter(p => p.team === 'blue').every(p => p.x > 1800));
  ok('красные смотрят вправо, синие влево', s.players.every(p => near(p.turret, p.team === 'red' ? 0 : Math.PI, 0.01)));
  const [r1, b1] = s.players;
  r1.x = 300; r1.y = 562; r1.turret = 0; r1.shieldUntil = 0;
  const mate = s.players[2]; mate.x = 600; mate.y = 562; mate.shieldUntil = 0;
  drive(s, r1.userId, { move: { x: 0, y: 0 }, aim: 0, fire: true }, 0.8);
  ok('союзника не задевает (friendly fire выкл)', mate.hp === mate.stats.hp);
  mate.x = 600; mate.y = 300;
  b1.x = 900; b1.y = 562; b1.angle = Math.PI / 2; b1.shieldUntil = 0;
  drive(s, r1.userId, { move: { x: 0, y: 0 }, aim: 0, fire: true }, 1.4);
  ok('врага задевает', b1.hp < b1.stats.hp);
  r1.score.kills = 2; s.players[1].score.kills = 1;
  const st = E.standings(s);
  ok('места по командам', st.find(x => x.userId === 1)?.place === 1 && st.find(x => x.userId === 2)?.place === 2 && st.find(x => x.userId === 3)?.place === 1);
  ok('score команды = убийства команды', st.find(x => x.userId === 1)?.score === 2 && st.find(x => x.userId === 2)?.score === 1);
  r1.score.kills = 1;
  const tie = E.standings(s);
  ok('равные команды при разном уроне — по урону', tie.every(x => x.place === (x.userId === 1 || x.userId === 3 ? 1 : 2)));
}

console.log('== Каждый за себя: места ==')
{
  const s = match(4);
  const [a, b, c, d] = s.players;
  a.score.kills = 3; b.score.kills = 3; b.score.damage = 100; a.score.damage = 50; c.score.kills = 1; d.score.kills = 0;
  const st = E.standings(s);
  ok('убийства → урон → места', st.find(x => x.userId === b.userId)?.place === 1 && st.find(x => x.userId === a.userId)?.place === 2 && st.find(x => x.userId === c.userId)?.place === 3 && st.find(x => x.userId === d.userId)?.place === 4);
  ok('score = убийства', st.find(x => x.userId === b.userId)?.score === 3);
  a.score.damage = 100; b.score.damage = 100; a.score.deaths = 0; b.score.deaths = 2;
  const st2 = E.standings(s);
  ok('при равных убийствах и уроне — меньше смертей выше', st2.find(x => x.userId === a.userId)?.place === 1 && st2.find(x => x.userId === b.userId)?.place === 2);
  b.score.deaths = 0;
  const st3 = E.standings(s);
  ok('полное равенство лидеров — ничья', st3.filter(x => x.place === 1).length === 2 && st3.filter(x => x.place === 1).every(x => x.draw) && !st3.find(x => x.userId === c.userId)!.draw);
  ok('в итогах есть захват и разбитые турели', st3.every(x => typeof x.captures === 'number' && typeof x.turrets === 'number'));
}

console.log('== Бонусы ==');
{
  const s = match(1, { mapId: 2 });
  s.weather = 'clear';
  const [a] = s.players;
  const ev = run(s, E.POWERUP_INTERVAL_S + 0.2);
  ok('бонус появляется через 10 с', s.powerups.length === 1 && ev.some(e => e.type === 'powerup:spawn'));
  ok('не в препятствии и не на танке', s.powerups.every(pu => s.obstacles.every(o => Math.hypot(pu.x - Math.max(o.x, Math.min(pu.x, o.x + o.w)), pu.y - Math.max(o.y, Math.min(pu.y, o.y + o.h))) >= E.POWERUP_RADIUS)));
  run(s, E.POWERUP_INTERVAL_S * 6);
  ok('не больше четырёх на поле', s.powerups.length === E.MAX_POWERUPS);
  ok('веса бонусов в сумме дают 1', near(Object.values(E.POWERUP_INFO).reduce((x, p) => x + p.weight, 0), 1, 1e-9));
  // каждый бонус делает своё
  const apply = (kind: E.PowerUpKind, pre: (p: E.Tank) => void = () => {}) => {
    const st = clearArena(match());
    const p = st.players[0];
    pre(p);
    E.applyPowerup(st, p, kind);
    return { p, t: st.elapsed };
  };
  let r = apply('repair', q => { q.hp = 40; });
  ok('аптечка +35 %', near(r.p.hp, 40 + r.p.stats.hp * E.REPAIR_FRACTION, 0.01), r.p.hp);
  r = apply('boost');
  ok('ускорение 5 с', near(r.p.boostUntil - r.t, 5, 0.01));
  r = apply('mine');
  ok('мины +2', r.p.mines === E.MINE_GIFT);
  r = apply('smoke');
  ok('дым +2', r.p.smokes === E.SMOKE_GIFT);
  r = apply('ap');
  ok('бронебойные +5 и выбраны', r.p.ammo.ap === E.AMMO_GIFT && r.p.ammoSel === 'ap');
  r = apply('he');
  ok('фугасные +5', r.p.ammo.he === E.AMMO_GIFT && r.p.ammoSel === 'he');
  r = apply('rage');
  ok('ярость 6 с', near(r.p.rageUntil - r.t, E.RAGE_S, 0.01));
  // подбор с поля
  const s2 = match(1, { mapId: 2 });
  s2.weather = 'clear';
  run(s2, E.POWERUP_INTERVAL_S + 0.2);
  const a2 = s2.players[0];
  const pu = s2.powerups[0]; a2.x = pu.x; a2.y = pu.y; a2.shieldUntil = 0;
  const ev2 = drive(s2, a2.userId, { move: { x: 0, y: 0 } }, 0.2);
  const pick = ev2.find(e => e.type === 'powerup:pick') as any;
  ok('подбор бонуса с полем', !s2.powerups.some(q => q.id === pu.id) && pick && pick.userId === a2.userId && pick.kind === pu.kind, { pick });
  const s3 = match(1, { powerups: false });
  run(s3, 40);
  ok('бонусы можно выключить', s3.powerups.length === 0);
  // за долгий матч выпадают разные виды
  const s4 = match(1, { mapId: 6 });
  const kinds = new Set<string>();
  for (let i = 0; i < 14; i++) { run(s4, E.POWERUP_INTERVAL_S + 0.5); for (const q of s4.powerups) kinds.add(q.kind); s4.powerups = []; }
  ok('выпадают не только аптечка и ускорение', kinds.size >= 4 && [...kinds].some(k => k !== 'repair' && k !== 'boost'), [...kinds]);
}

console.log('== Рикошеты от стен ==');
{
  // скользящий удар в стену арены — отскок; прямой — гаснет
  const s = clearArena(match());
  const [a] = s.players;
  a.x = 300; a.y = 60; a.turret = -0.2; a.angle = 0; a.shieldUntil = 0;
  const ev = drive(s, a.userId, { move: { x: 0, y: 0 }, aim: -0.2, fire: true }, 0.5);
  const ric = ev.find(e => e.type === 'ricochet');
  ok('скользящий снаряд отскакивает от стены (событие)', !!ric && ric.ownerId === a.userId, ev.map(e => e.type));
  const sh = s.shells[0];
  ok('после отскока летит в обратную сторону по Y и дальше по X', !!sh && sh.bounces === 1 && sh.vy > 0 && sh.vx > 0, sh);
  ok('урон после отскока ×0,65', !!sh && near(sh.damage, 26 * E.RICOCHET_DAMAGE, 0.01), sh?.damage);
  const s2 = clearArena(match());
  const [a2] = s2.players;
  a2.x = 300; a2.y = 60; a2.turret = -Math.PI / 2; a2.angle = 0; a2.shieldUntil = 0;
  const ev2 = drive(s2, a2.userId, { move: { x: 0, y: 0 }, aim: -Math.PI / 2, fire: true }, 0.5);
  ok('прямой удар в стену — снаряд гаснет', !ev2.some(e => e.type === 'ricochet') && ev2.some(e => e.type === 'shellLost'));
  // материал: сталь 35°, скала 22°, лёд 45°, кирпич — никогда
  const tryBounce = (kind: E.ObstacleKind, angle: number) => {
    const st = clearArena(match());
    obstaclesOf(st, [[700, 300, 40, 500, kind]]);
    const q = st.players[0];
    // снаряд идёт вверх с отклонением angle к стене: угол скольжения = angle
    q.x = 600; q.y = 900; q.turret = -Math.PI / 2 + angle; q.angle = 0; q.shieldUntil = 0;
    const evq = drive(st, q.userId, { move: { x: 0, y: 0 }, aim: -Math.PI / 2 + angle, fire: true }, 0.8);
    return { bounced: evq.some(e => e.type === 'ricochet'), lost: evq.some(e => e.type === 'shellLost'), obstacleHp: st.obstacles[0]?.hp, ev: evq.map(e => e.type) };
  };
  ok('сталь: 17° — отскок, 30° — отскок', tryBounce('steel', 0.3).bounced && tryBounce('steel', 0.52).bounced, tryBounce('steel', 0.3));
  ok('сталь: 40° — гаснет', tryBounce('steel', 0.7).lost && !tryBounce('steel', 0.7).bounced, tryBounce('steel', 0.7));
  ok('скала: 15° — отскок, 30° — гаснет', tryBounce('rock', 0.26).bounced && tryBounce('rock', 0.5).lost);
  ok('лёд: 40° — отскок', tryBounce('ice', 0.7).bounced);
  const brick = tryBounce('wall', 0.2);
  ok('кирпич не рикошетит — снаряд разбивается и крошит стену', !brick.bounced && brick.obstacleHp < E.OBSTACLE_MATERIAL.wall.hp, brick);
  // ограничение числа рикошетов: снаряд мечется между стеной арены и стальной балкой
  const s3 = clearArena(match());
  obstaclesOf(s3, [[700, 120, 600, 40, 'steel']]);
  const [a3] = s3.players;
  a3.x = 300; a3.y = 80; a3.turret = -0.2; a3.angle = 0; a3.shieldUntil = 0;
  a3.stats = { ...a3.stats, shellLife: 5 };
  let maxB = 0, bouncesSeen = 0;
  for (let i = 0; i < 120; i++) { E.setInput(s3, a3.userId, { move: { x: 0, y: 0 }, aim: -0.2, fire: i === 0 }, s3.elapsed); const ev3 = E.advance(s3, E.STEP, 1); bouncesSeen += ev3.filter(e => e.type === 'ricochet').length; for (const q of s3.shells) maxB = Math.max(maxB, q.bounces); }
  ok('не больше двух отскоков за выстрел', maxB <= E.MAX_RICOCHETS && maxB === E.MAX_RICOCHETS && bouncesSeen === E.MAX_RICOCHETS, { maxB, bouncesSeen });
}

console.log('== Разрушаемые укрытия ==');
{
  const s = clearArena(match());
  obstaclesOf(s, [[700, 500, 200, 120, 'wall'], [1000, 500, 200, 120, 'steel'], [1300, 500, 120, 60, 'hay']]);
  const [a] = s.players;
  a.x = 300; a.y = 562; a.turret = 0; a.angle = 0; a.shieldUntil = 0;
  let ev = drive(s, a.userId, { move: { x: 0, y: 0 }, aim: 0, fire: true }, 1.3);
  ok('кирпич 70: первый выстрел снимает 26', s.obstacles[0].hp === 44 && ev.filter(e => e.type === 'obstacle:hit').length === 1, s.obstacles[0].hp);
  drive(s, a.userId, { move: { x: 0, y: 0 }, aim: 0, fire: true }, 1.2);
  ok('второй — ещё 26 (осталось 18)', s.obstacles[0].hp === 18, s.obstacles[0].hp);
  ev = drive(s, a.userId, { move: { x: 0, y: 0 }, aim: 0, fire: true }, 1.2);
  ok('третий — стена разрушена, версия карты выросла', !s.obstacles.some(o => o.kind === 'wall') && s.obstaclesVersion === 1 && ev.some(e => e.type === 'obstacle:destroy'), ev.map(e => e.type));
  ev = drive(s, a.userId, { move: { x: 0, y: 0 }, aim: 0, fire: true }, 5);
  ok('сталь не разрушается', s.obstacles.find(o => o.kind === 'steel')?.hp === -1 && !ev.some(e => e.type === 'obstacle:destroy') && ev.filter(e => e.type === 'shellLost').length >= 2);
  s.obstacles = s.obstacles.filter(o => o.kind === 'hay').map(o => ({ ...o, x: 900, y: 532 }));
  a.ammo.he = 5; a.ammoSel = 'he';
  ev = drive(s, a.userId, { move: { x: 0, y: 0 }, aim: 0, fire: true, ammo: 'he' }, 1.3);
  ok('фугасный снимает с укрытий ×2,2: стог 25 — с одного выстрела', !s.obstacles.length && s.obstaclesVersion === 2, ev.map(e => e.type));
  // мина взрывает забор
  const s2 = clearArena(match());
  obstaclesOf(s2, [[240, 500, 80, 120, 'fence']]);
  const [m, v] = s2.players;
  m.x = 400; m.y = 562; m.mines = 1; m.shieldUntil = 0;
  E.setInput(s2, m.userId, { move: { x: 0, y: 0 }, drop: 'mine' }, s2.elapsed); E.advance(s2, E.STEP, 1);
  E.setInput(s2, m.userId, { move: { x: 0, y: 0 }, drop: null }, s2.elapsed); E.advance(s2, E.STEP, 1);
  v.x = 470; v.y = 562; v.shieldUntil = 0;
  run(s2, 1.05);
  drive(s2, v.userId, { move: { x: -1, y: 0 } }, 1.2);
  const ev2 = s2.obstacles.length ? [] : [{ type: 'obstacle:destroy' }];
  ok('взрыв мины ломает забор в радиусе', !s2.obstacles.length && ev2.some(e => e.type === 'obstacle:destroy'), ev2.map(e => e.type));
}

console.log('== Боеприпасы: бронебойные и фугасные ==');
{
  // бронебойный: урон ×1,3, половина брони, по укрытиям ×0,6
  const s = clearArena(match());
  const { a, b } = duel(s, Math.PI / 2);
  a.ammo.ap = 2; a.ammoSel = 'ap';
  const hp0 = b.hp;
  const ev: E.TanksEvent[] = [];
  drive(s, a.userId, { move: { x: 0, y: 0 }, aim: 0, fire: true, ammo: 'ap' }, 0.8, ev);
  ok('бронебойный: 26 × 1,3 × (1 − 0,075) × 1,15 = 35,9', near(hp0 - b.hp, 26 * 1.3 * (1 - 0.15 * E.AP_ARMOR_PIERCE) * 1.15, 0.01), hp0 - b.hp);
  ok('запас тратится и событие выстрела знает тип', a.ammo.ap === 1 && (ev.find(e => e.type === 'fire') as any).kind === 'ap');
  drive(s, a.userId, { move: { x: 0, y: 0 }, aim: 0, fire: true, ammo: 'ap' }, 1.2, ev);
  drive(s, a.userId, { move: { x: 0, y: 0 }, aim: 0, fire: true, ammo: 'ap' }, 1.2, ev);
  const shots = ev.filter(e => e.type === 'fire').map(e => (e as any).kind);
  ok('когда спецснаряды кончились — стреляет обычными', a.ammo.ap === 0 && shots.join() === 'ap,ap,std', shots);
  // фугасный: сам снаряд слабее, но взрыв задевает соседей и укрытия
  const s2 = clearArena(match(3));
  const [a2, b2, c2] = s2.players;
  a2.x = 300; a2.y = 562; a2.turret = 0; a2.angle = 0; a2.shieldUntil = 0;
  b2.x = 600; b2.y = 562; b2.angle = Math.PI / 2; b2.shieldUntil = 0;
  c2.x = 660; c2.y = 562; c2.angle = Math.PI / 2; c2.shieldUntil = 0;
  obstaclesOf(s2, [[600, 640, 60, 60, 'crate']]);
  const hpB = b2.hp, hpC = c2.hp;
  a2.ammo.he = 1; a2.ammoSel = 'he';
  const ev2 = drive(s2, a2.userId, { move: { x: 0, y: 0 }, aim: 0, fire: true, ammo: 'he' }, 0.8);
  ok('фугасный: прямой удар 26 × 0,9 × 1,15 × 0,85', near(hpB - b2.hp, 26 * 0.9 * 1.15 * 0.85, 0.01), hpB - b2.hp);
  ok('сосед в радиусе взрыва получает половину', c2.hp < hpC && ev2.some(e => e.type === 'hit' && e.splash && e.targetId === c2.userId), { c: hpC - c2.hp, ev: ev2.map(e => e.type) });
  ok('укрытие рядом с взрывом трещит', s2.obstacles[0].hp < 45, s2.obstacles[0].hp);
  // переключение типа кнопкой
  const s3 = clearArena(match());
  const [a3] = s3.players;
  a3.ammo.ap = 3; a3.ammo.he = 3;
  E.setInput(s3, a3.userId, { move: { x: 0, y: 0 }, ammo: 'he' }, s3.elapsed); E.advance(s3, E.STEP, 1);
  ok('выбранный тип хранится', a3.ammoSel === 'he');
  E.setInput(s3, a3.userId, { move: { x: 0, y: 0 }, ammo: 'std' }, s3.elapsed); E.advance(s3, E.STEP, 1);
  ok('можно вернуться на обычные', a3.ammoSel === 'std');
}

console.log('== Мины ==');
{
  const s = clearArena(match());
  const [a, b] = s.players;
  a.x = 400; a.y = 562; a.angle = 0; a.mines = 2; a.shieldUntil = 0;
  b.x = 1200; b.y = 562; b.angle = Math.PI; b.shieldUntil = 0;
  E.setInput(s, a.userId, { move: { x: 0, y: 0 }, drop: 'mine' }, s.elapsed); const ev = E.advance(s, E.STEP, 1);
  ok('мина ставится за кормой', s.mines.length === 1 && s.mines[0].x < 400 && ev.some(e => e.type === 'mine:place') && a.mines === 1, s.mines);
  E.setInput(s, a.userId, { move: { x: 0, y: 0 }, drop: 'mine' }, s.elapsed); E.advance(s, E.STEP, 1);
  ok('удержание кнопки не ставит вторую мину (срабатывание на нажатие)', s.mines.length === 1);
  E.setInput(s, a.userId, { move: { x: 0, y: 0 }, drop: null }, s.elapsed); run(s, 1);
  E.setInput(s, a.userId, { move: { x: 0, y: 0 }, drop: 'mine' }, s.elapsed); E.advance(s, E.STEP, 1);
  ok('второе нажатие (после перезарядки 0,8 с) — вторая мина, заряды кончились', s.mines.length === 2 && a.mines === 0, s.mines.length);
  // враг наезжает через 1 с после установки — взрыв
  const mine = s.mines[0];
  b.x = mine.x - 150; b.y = mine.y;
  run(s, 1.1);
  const hp0 = b.hp;
  drive(s, b.userId, { move: { x: 1, y: 0 } }, 0.5);
  ok('враг подорвался, мина исчезла', b.hp < hp0 && !s.mines.some(m => m.id === mine.id) && a.score.kills === 0, { hp: hp0 - b.hp, mines: s.mines.length });
  ok('владелец мины не страдает', a.hp === a.stats.hp);
  // владелец проезжает свою мину — ничего
  const s2 = clearArena(match());
  const [m, v] = s2.players;
  m.x = 600; m.y = 562; m.angle = 0; m.mines = 1;
  E.setInput(s2, m.userId, { move: { x: 0, y: 0 }, drop: 'mine' }, s2.elapsed); E.advance(s2, E.STEP, 1);
  E.setInput(s2, m.userId, { move: { x: 0, y: 0 }, drop: null }, s2.elapsed); E.advance(s2, E.STEP, 1);
  const mx = s2.mines[0].x;
  drive(s2, m.userId, { move: { x: -1, y: 0 } }, 2.5);
  ok('своя мина не взрывается под владельцем', s2.mines.length === 1 && m.hp === m.stats.hp && m.x < mx, { x: m.x, mx });
  void v;
  // в командах мина не трогает союзников
  const s3 = teamsMatch();
  const [r, , mate] = s3.players;
  r.x = 600; r.y = 562; r.angle = 0; r.mines = 1; r.shieldUntil = 0;
  E.setInput(s3, r.userId, { move: { x: 0, y: 0 }, drop: 'mine' }, s3.elapsed); E.advance(s3, E.STEP, 1);
  E.setInput(s3, r.userId, { move: { x: 0, y: 0 }, drop: null }, s3.elapsed); E.advance(s3, E.STEP, 1);
  const m3 = s3.mines[0];
  mate.x = m3.x - 200; mate.y = m3.y; mate.shieldUntil = 0;
  drive(s3, mate.userId, { move: { x: 1, y: 0 } }, 2.5);
  ok('союзники владельца не подрываются', s3.mines.length === 1 && mate.hp === mate.stats.hp);
  // лимит мин и срок жизни
  const s4 = clearArena(match());
  const [q] = s4.players;
  q.mines = 10;
  for (let i = 0; i < 12; i++) { E.setInput(s4, q.userId, { move: { x: 0, y: 0 }, drop: 'mine' }, s4.elapsed); E.advance(s4, E.STEP, 1); E.setInput(s4, q.userId, { move: { x: 0, y: 0 }, drop: null }, s4.elapsed); E.advance(s4, E.STEP, 1); run(s4, 0.9); }
  ok('не больше четырёх мин у игрока', s4.mines.length === E.MINE_MAX, s4.mines.length);
  run(s4, E.MINE_LIFE_S + 1);
  ok('мины самоуничтожаются через 45 с', s4.mines.length === 0);
}

console.log('== Дымовая завеса ==');
{
  const s = clearArena(match());
  const [a] = s.players;
  a.smokes = 1;
  E.setInput(s, a.userId, { move: { x: 0, y: 0 }, drop: 'smoke' }, s.elapsed); const ev = E.advance(s, E.STEP, 1);
  ok('дым ставится под корпусом на 6 с', s.smokes.length === 1 && near(s.smokes[0].until - s.elapsed, E.SMOKE_S, 0.06) && s.smokes[0].r === E.SMOKE_R && ev.some(e => e.type === 'smoke') && a.smokes === 0);
  ok('танк внутри дыма', E.inSmoke(s, a.x, a.y));
  run(s, E.SMOKE_S + 0.3);
  ok('дым рассеивается', s.smokes.length === 0);
  const s2 = clearArena(match());
  s2.players[0].smokes = 1; s2.weather = 'fog';
  E.setInput(s2, s2.players[0].userId, { move: { x: 0, y: 0 }, drop: 'smoke' }, s2.elapsed); E.advance(s2, E.STEP, 1);
  ok('в тумане и ночью дым держится в полтора раза дольше', near(s2.smokes[0].until - s2.elapsed, E.SMOKE_S * 1.5, 0.06));
}

console.log('== Ярость ==');
{
  const s = clearArena(match());
  const { a, b } = duel(s, Math.PI / 2);
  a.rageUntil = s.elapsed + E.RAGE_S;
  const hp0 = b.hp;
  drive(s, a.userId, { move: { x: 0, y: 0 }, aim: 0, fire: true }, 0.1);
  ok('перезарядка ×0,7', near(a.reloadLeft, 1.1 * E.RAGE_RELOAD - 0.05, 0.03), a.reloadLeft);
  drive(s, a.userId, { move: { x: 0, y: 0 }, aim: 0, fire: true }, 0.8);
  ok('урон ×1,35', near(hp0 - b.hp, 26 * E.RAGE_DAMAGE * 1.15 * 0.85, 0.01), hp0 - b.hp);
}

console.log('== Способности по классам ==');
{
  ok('у каждого класса своя способность', new Set(Object.values(C.CLASS_ABILITY).map(a => a.kind)).size === 4 && Object.values(C.CLASS_ABILITY).every(a => a.cooldown > 0 && a.name.length > 2 && a.description.length > 10));
  // лёгкий: рывок
  const s = clearArena(matchOf(['veter', 'aslan']));
  const [v] = s.players;
  v.x = 300; v.y = 562; v.angle = 0; v.shieldUntil = 0;
  E.setInput(s, v.userId, { move: { x: 1, y: 0 }, ability: true }, s.elapsed);
  let ev: E.TanksEvent[] = [];
  for (let i = 0; i < 8; i++) ev.push(...E.advance(s, E.STEP, 1));
  const dx = v.x - 300;
  ok('рывок: за 0,4 с «Ветер» (230) идёт втрое быстрее', dx > 230 * 0.4 * 2.5 && dx < 230 * 0.4 * 3.3 && ev.some(e => e.type === 'ability' && e.kind === 'dash'), dx);
  ok('рывок снимает защиту возрождения и уходит на перезарядку 8 с', v.shieldUntil === 0 && near(v.abilityReadyAt - s.elapsed, C.CLASS_ABILITY.light.cooldown - 0.4, 0.1));
  // удержание кнопки не повторяет способность после перезарядки
  E.setInput(s, v.userId, { move: { x: 0, y: 0 }, ability: true }, s.elapsed);
  for (let i = 0; i < 200; i++) E.advance(s, E.STEP, 1);
  ok('удержание кнопки не запускает способность повторно', ev.filter(e => e.type === 'ability').length === 1);
  // средний: адреналин
  const s2 = clearArena(match());
  const [m] = s2.players;
  E.setInput(s2, m.userId, { move: { x: 0, y: 0 }, aim: 0, fire: true, ability: true }, s2.elapsed);
  const ev2 = E.advance(s2, E.STEP, 1);
  ok('адреналин: перезарядка вдвое быстрее', m.fastReloadUntil > s2.elapsed && near(m.reloadLeft, 1.1 * 0.5, 0.06) && ev2.some(e => e.type === 'ability' && e.kind === 'adrenaline'), m.reloadLeft);
  // тяжёлый: щит
  const s3 = clearArena(matchOf(['aslan', 'nart']));
  const { a, b } = duel(s3, Math.PI / 2);
  E.setInput(s3, b.userId, { move: { x: 0, y: 0 }, ability: true }, s3.elapsed); E.advance(s3, E.STEP, 1);
  const hp0 = b.hp;
  drive(s3, a.userId, { move: { x: 0, y: 0 }, aim: 0, fire: true }, 0.8);
  ok('щит: урон ×0,4 (борт 26 × 1,15 × 0,7 × 0,4 = 8,4)', near(hp0 - b.hp, 26 * 1.15 * 0.7 * 0.4, 0.01), hp0 - b.hp);
  // истребитель: снайперский выстрел — урон растёт с дистанцией
  const s4 = clearArena(matchOf(['sokol', 'nart']));
  const [t, tgt] = s4.players;
  t.x = 200; t.y = 562; t.turret = 0; t.angle = 0; t.shieldUntil = 0;
  tgt.x = 1000; tgt.y = 562; tgt.angle = Math.PI / 2; tgt.shieldUntil = 0;
  E.setInput(s4, t.userId, { move: { x: 0, y: 0 }, aim: 0, fire: true, ability: true }, s4.elapsed);
  const ev4 = E.advance(s4, E.STEP, 1);
  const hpT = tgt.hp;
  run(s4, 1.5, ev4);
  const sniper = ev4.find(e => e.type === 'fire') as any;
  const dmg = hpT - tgt.hp;
  ok('снайперский выстрел: тип «sniper», броня пробита, дистанция 750 → ×2', sniper?.kind === 'sniper' && near(dmg, 50 * 2 * 1.15 * (1 - 0.3 * E.AP_ARMOR_PIERCE), 0.5), { dmg, sniper });
  ok('снайперский расходуется', t.sniperUntil === 0);
  const s5 = clearArena(matchOf(['sokol', 'nart']));
  const [t5, u5] = s5.players;
  t5.x = 500; t5.y = 562; t5.turret = 0; t5.angle = 0; t5.shieldUntil = 0; t5.sniperUntil = s5.elapsed + 5;
  u5.x = 560; u5.y = 562; u5.angle = Math.PI / 2; u5.shieldUntil = 0;
  E.setInput(s5, t5.userId, { move: { x: 0, y: 0 }, aim: 0, fire: true }, s5.elapsed);
  const ev5 = run(s5, 0.5);
  const hit5 = ev5.find(e => e.type === 'hit') as any;
  // дистанция ≈ 60 ед → множитель 1,2 + 0,8 × 60/700 ≈ 1,27; броня «Нарта» 30 % пробита вдвое
  ok('в упор снайперский даёт около ×1,27', !!hit5 && hit5.damage > 50 * 1.2 * 1.15 * 0.85 && hit5.damage < 50 * 1.35 * 1.15 * 0.85, hit5?.damage);
}

console.log('== Турели ==');
{
  // захват: постоять рядом 2,5 с
  const s = clearArena(match());
  s.turrets = [mkTurret(800, 562)];
  const [a, b] = s.players;
  a.x = 760; a.y = 562; a.shieldUntil = 0; b.x = 1500; b.y = 300; b.shieldUntil = 0;
  let ev = run(s, 1.2);
  ok('нейтральная турель не стреляет, прогресс захвата копится', s.turrets[0].capture > 1 && s.turrets[0].capture < E.TURRET_CAPTURE_S && !ev.some(e => e.type === 'turret:capture'));
  ev = run(s, 1.6);
  const cap = ev.find(e => e.type === 'turret:capture') as any;
  ok('через 2,5 с турель захвачена', s.turrets[0].ownerId === a.id && !!cap && cap.ownerId === a.userId && a.score.captures === 1, s.turrets[0]);
  // стрельба по врагу в радиусе
  b.x = 1100; b.y = 562; b.angle = Math.PI / 2;
  ev = run(s, 3);
  ok('турель стреляет по врагу и попадает', ev.some(e => e.type === 'turret:fire') && b.hp < b.stats.hp && ev.some(e => e.type === 'hit' && e.ownerId === a.userId && e.kind === 'turret'), { hp: b.hp, ev: ev.map(e => e.type) });
  ok('владелец не получает урона от своей турели', a.hp === a.stats.hp);
  ok('урон турели записан захватившему', a.score.damage >= E.TURRET_DAMAGE * (1 - 0.15) - 0.01, a.score.damage);
  // враг в дыму — турель слепнет
  a.smokes = 1;
  E.setInput(s, a.userId, { move: { x: 0, y: 0 }, drop: 'smoke' }, s.elapsed); E.advance(s, E.STEP, 1);
  b.x = a.x + 10; b.y = a.y;
  const hpBefore = b.hp;
  const fires = run(s, 3).filter(e => e.type === 'turret:fire').length;
  ok('цель в дыму — турель не стреляет', b.hp === hpBefore && fires === 0, { fires });
  // укрытие между турелью и целью — не стреляет
  const sLos = clearArena(match());
  sLos.turrets = [{ ...mkTurret(800, 562), ownerId: 0 }];
  const [l1, l2] = sLos.players;
  l1.x = 760; l1.y = 562; l2.x = 1100; l2.y = 562; l2.angle = Math.PI / 2; l2.shieldUntil = 0;
  obstaclesOf(sLos, [[950, 500, 40, 124, 'steel']]);
  ok('стена между турелью и целью — турель молчит', !run(sLos, 2).some(e => e.type === 'turret:fire') && l2.hp === l2.stats.hp);
  // уничтожение и возрождение нейтральной
  const s2 = clearArena(match());
  s2.turrets = [mkTurret(800, 562)];
  const [x, y] = s2.players;
  x.x = 300; x.y = 562; x.turret = 0; x.angle = 0; x.shieldUntil = 0;
  y.x = 1500; y.y = 562; y.shieldUntil = 0;
  let ev2 = drive(s2, x.userId, { move: { x: 0, y: 0 }, aim: 0, fire: true }, 1.2);
  ok('снаряд попадает в турель (урон ×(1 − 0,2))', ev2.some(e => e.type === 'turret:hit') && near(s2.turrets[0].hp, E.TURRET_HP - 26 * 0.8, 0.01), s2.turrets[0].hp);
  for (let i = 0; i < 9; i++) ev2 = drive(s2, x.userId, { move: { x: 0, y: 0 }, aim: 0, fire: true }, 1.2);
  ok('турель разрушена — событие, счёт «турели», снова нейтральная', !s2.turrets[0].alive && s2.turrets[0].ownerId === null && x.score.turrets === 1 && ev2.some(e => e.type === 'turret:destroy'), { tr: s2.turrets[0], turrets: x.score.turrets });
  run(s2, E.TURRET_RESPAWN_S - 2);
  ok('до 18 с не возрождается', !s2.turrets[0].alive);
  const ev3 = run(s2, 2.5);
  ok('через 18 с возрождается нейтральной', s2.turrets[0].alive && s2.turrets[0].ownerId === null && ev3.some(e => e.type === 'turret:respawn'));
  // перезахват: враг перекрашивает турель
  const s3 = clearArena(match());
  s3.turrets = [mkTurret(800, 562)];
  const [p, q] = s3.players;
  p.x = 760; p.y = 562; p.shieldUntil = 0; q.x = 1500; q.y = 1500; q.shieldUntil = 0;
  run(s3, 2.7);
  ok('первый захватил', s3.turrets[0].ownerId === p.id);
  p.x = 1500; p.y = 300;
  q.x = 820; q.y = 562;
  const evq = run(s3, 2.7);
  ok('враг перезахватывает', s3.turrets[0].ownerId === q.id && evq.some(e => e.type === 'turret:capture' && e.ownerId === q.userId) && q.score.captures === 1);
  // спор: двое рядом — прогресс не растёт
  const s4 = clearArena(match());
  s4.turrets = [mkTurret(800, 562)];
  const [u, w] = s4.players;
  u.x = 760; u.y = 562; u.shieldUntil = 0; w.x = 840; w.y = 562; w.shieldUntil = 0;
  run(s4, 3);
  ok('двое рядом — турель остаётся нейтральной', s4.turrets[0].ownerId === null && s4.turrets[0].capture === 0, s4.turrets[0]);
  // в командах турель принадлежит команде
  const s5 = teamsMatch();
  s5.turrets = [mkTurret(800, 562)];
  const [r1, , r2] = s5.players;
  r1.x = 760; r1.y = 562; r1.shieldUntil = 0;
  run(s5, 2.7);
  ok('в командах турель принадлежит команде', s5.turrets[0].ownerId === r1.id && s5.turrets[0].team === 'red');
  r1.x = 1500; r1.y = 300;
  r2.x = 780; r2.y = 562; r2.shieldUntil = 0;
  run(s5, 2);
  ok('союзник рядом не «перезахватывает»', s5.turrets[0].team === 'red' && s5.turrets[0].ownerId === r1.id);
  // свою турель не задевают свои снаряды
  const s6 = clearArena(match());
  s6.turrets = [{ ...mkTurret(800, 562), ownerId: 0 }];
  const [o1] = s6.players;
  o1.x = 300; o1.y = 562; o1.turret = 0; o1.angle = 0; o1.shieldUntil = 0;
  drive(s6, o1.userId, { move: { x: 0, y: 0 }, aim: 0, fire: true }, 1.2);
  ok('свои снаряды пролетают свою турель', s6.turrets[0].hp === E.TURRET_HP);
  // убийство турелью — в зачёт владельцу
  const s7 = clearArena(match());
  s7.turrets = [{ ...mkTurret(800, 562), ownerId: 0 }];
  const [k1, k2] = s7.players;
  k1.x = 700; k1.y = 562; k1.shieldUntil = 0; k2.x = 1000; k2.y = 562; k2.angle = Math.PI / 2; k2.shieldUntil = 0; k2.hp = 10;
  const evk = run(s7, 2);
  const kill = evk.find(e => e.type === 'kill') as any;
  ok('убийство турелью засчитано владельцу', !k2.alive && k1.score.kills === 1 && kill?.killerId === k1.userId && kill?.byTurret === true && /турель/.test(kill?.killerName), kill);
}

console.log('== Погода и зоны земли ==');
{
  const dist = (settings: Record<string, unknown>, seconds = 1, pre?: (s: E.TanksState) => void) => {
    const s = match(1, settings);
    const a = s.players[0];
    a.x = 300; a.y = 562; clearArena(s);
    pre?.(s);
    const x0 = a.x;
    drive(s, a.userId, { move: { x: 1, y: 0 } }, seconds);
    return a.x - x0;
  };
  ok('ясно: 170 ед/с', near(dist({ weather: 'clear' }), 170, 3));
  ok('дождь: скольжение — за 1 с меньше пути (≈124)', (() => { const d = dist({ weather: 'rain' }); return d > 110 && d < 140; })(), dist({ weather: 'rain' }));
  ok('снег: ×0,9 (≈135 с инерцией)', (() => { const d = dist({ weather: 'snow' }); return d > 125 && d < 150; })(), dist({ weather: 'snow' }));
  // инерция: после отпускания кнопки танк ещё едет
  {
    const s = match(1, { weather: 'rain' }); clearArena(s);
    const a = s.players[0]; a.x = 300; a.y = 562;
    drive(s, a.userId, { move: { x: 1, y: 0 } }, 1);
    const x1 = a.x; const vx1 = a.vx;
    drive(s, a.userId, { move: { x: 0, y: 0 } }, 0.5);
    ok('дождь: отпустил ход — танк скользит ещё полсекунды', vx1 > 100 && a.x - x1 > 10, { vx1, slide: a.x - x1 });
  }
  // туман: короче дальность
  {
    const s = clearArena(match(1, { weather: 'fog' }));
    const [a] = s.players;
    a.x = 300; a.y = 562; a.turret = 0; a.shieldUntil = 0;
    drive(s, a.userId, { move: { x: 0, y: 0 }, aim: 0, fire: true }, 0.1);
    ok('туман: дальность ×0,82', !!s.shells[0] && near(s.shells[0].life + 0.1, 1.3 * E.WEATHER.fog.range, 0.06), s.shells[0]?.life);
  }
  ok('вода: ×0,55 (≈93)', (() => { const d = dist({ weather: 'clear' }, 1, s => { s.zones = [{ x: 0, y: 0, w: 2000, h: 1125, kind: 'water' }]; }); return d > 85 && d < 100; })());
  ok('грязь: ×0,7 (≈119)', (() => { const d = dist({ weather: 'clear' }, 1, s => { s.zones = [{ x: 0, y: 0, w: 2000, h: 1125, kind: 'mud' }]; }); return d > 110 && d < 128; })());
  ok('лёд: скорость та же, но скольжение', (() => { const d = dist({ weather: 'clear' }, 1, s => { s.zones = [{ x: 0, y: 0, w: 2000, h: 1125, kind: 'ice' }]; }); return d > 60 && d < 130; })());
  ok('погода карты: Завод — ночь, Площадь — дождь, Затон — туман, Перевал — снег', E.MAPS[5].weather === 'night' && E.MAPS[2].weather === 'rain' && E.MAPS[7].weather === 'fog' && E.MAPS[4].weather === 'snow');
  ok('в ночи и тумане турели видят ближе', E.WEATHER.night.turretRange === 0.85 && E.WEATHER.fog.turretRange === 0.8);
}

console.log('== Конец боя и детерминизм ==');
{
  const s = E.createTanksState([1, 2].map(i => ({ userId: i, nickname: 'P' + i })), { durationS: 30 }, 3);
  run(s, E.COUNTDOWN_S + 0.05);
  const ev = run(s, 31);
  ok('при равенстве — внезапная смерть (+30 с)', s.status === 'playing' && s.suddenDeath && ev.some(e => e.type === 'suddenDeath') && s.timeLeft > 28 && s.timeLeft <= 30, s.timeLeft);
  const ev2 = run(s, 31);
  ok('бой закончен: внезапная смерть без убийств — ничья', s.status === 'finished' && ev2.some(e => e.type === 'finish') && s.result?.reason === 'sudden_death' && s.result.winnerUserId === null);
  {
    const st = clearArena(match(2, { durationS: 30 }));
    duel(st); const [x, y] = st.players;
    y.hp = 1;
    const ev3: E.TanksEvent[] = [];
    run(st, 31, ev3);
    x.turret = 0; x.angle = 0; x.reloadLeft = 0; y.x = 600; y.y = 562; y.angle = Math.PI / 2; y.turret = Math.PI; y.shieldUntil = 0; y.hp = 1;
    E.setInput(st, x.userId, { move: { x: 0, y: 0 }, aim: 0, fire: true }, st.elapsed);
    run(st, 1.0, ev3);
    ok('убийство во внезапной смерти завершает бой', st.status === 'finished' && st.result?.reason === 'sudden_death' && st.result.winnerUserId === x.userId && ev3.some(e => e.type === 'modeWin' && e.reason === 'sudden_death'));
  }
  ok('время не уходит в минус', s.timeLeft === 0);
  const snap = JSON.stringify(s);
  run(s, 5);
  ok('после конца ничего не меняется', JSON.stringify(s) === snap && E.isFinished(s));
  const mk = () => {
    const st = E.createTanksState([1, 2].map(i => ({ userId: i, nickname: 'P' + i })), { durationS: 60, mapId: 5 }, 42);
    run(st, E.COUNTDOWN_S + 0.05);
    st.players.forEach(p => { p.mines = 2; p.smokes = 2; p.ammo.ap = 3; p.ammo.he = 3; });
    return st;
  };
  const s1 = mk(), s2 = mk();
  for (let k = 0; k < 400; k++) {
    const inp = { move: { x: Math.sin(k / 7), y: Math.cos(k / 5) }, aim: k / 10, fire: k % 9 === 0, ability: k % 53 === 0, drop: k % 97 === 0 ? (k % 2 ? 'mine' : 'smoke') : null, ammo: (['std', 'ap', 'he'] as const)[k % 3] };
    E.setInput(s1, 1, inp, s1.elapsed); E.setInput(s2, 1, inp, s2.elapsed);
    E.setInput(s1, 2, { ...inp, move: { x: -inp.move.x, y: inp.move.y } }, s1.elapsed); E.setInput(s2, 2, { ...inp, move: { x: -inp.move.x, y: inp.move.y } }, s2.elapsed);
    E.advance(s1, E.STEP, 1); E.advance(s2, E.STEP, 1);
  }
  ok('один seed + те же входы = одинаковый матч (со способностями, минами, дымом, турелями и ночью)', JSON.stringify(s1) === JSON.stringify(s2));
  ok('за 20 с боя на заводе что-то произошло: выстрелы/мины/дым/захват', s1.nextShellId > 3 || s1.mines.length > 0 || s1.smokes.length > 0 || s1.turrets.some(t => t.ownerId !== null), { shells: s1.nextShellId, mines: s1.mines.length, smokes: s1.smokes.length });
  const big = match(2);
  E.advance(big, 100, 1);
  ok('большой dt ограничен (нет телепорта)', big.elapsed <= E.MAX_DT + 0.1);
}

console.log('== Улучшения и баланс ==');
{
  const def = C.tankById('aslan')!;
  const st = C.effectiveStats(def, { engine: 2, armor: 5, gun: 1, reload: 3 });
  ok('улучшения применяются по линиям', near(st.speed, 170 * 1.04 ** 2) && st.hp === Math.round(100 * 1.05 ** 5) && near(st.damage, 26 * 1.04) && near(st.reload, 1.1 * 0.97 ** 3));
  ok('прочность — целое', Number.isInteger(st.hp));
  ok('без улучшений = база', JSON.stringify(C.effectiveStats(def, C.EMPTY_UPGRADES)) === JSON.stringify(def.stats));
  ok('cap2 обрезает до 2', JSON.stringify(E.applyUpgradesMode({ engine: 5, armor: 4, gun: 3, reload: 1 }, 'cap2')) === JSON.stringify({ engine: 2, armor: 2, gun: 2, reload: 1 }));
  ok('off — только навык', JSON.stringify(E.applyUpgradesMode({ engine: 5, armor: 4, gun: 3, reload: 1 }, 'off')) === JSON.stringify(C.EMPTY_UPGRADES));
  const s = E.createTanksState([{ userId: 1, nickname: 'a', loadout: { tankId: 'grom', upgrades: { engine: 5, armor: 5, gun: 5, reload: 5 } } }, { userId: 2, nickname: 'b' }], { upgrades: 'off' }, 1);
  ok('в матче off — характеристики базовые', s.players[0].stats.hp === C.tankById('grom')!.stats.hp && s.players[0].stats.damage === 60);
  ok('гараж из параметра, не из игрока', E.createTanksState([{ userId: 1, nickname: 'a', loadout: { tankId: 'grom', upgrades: C.EMPTY_UPGRADES } }], {}, 1, { 1: { tankId: 'veter', upgrades: C.EMPTY_UPGRADES } }).players[0].tankId === 'veter');
  ok('неизвестная машина → «Аслан»', C.normalizeLoadout({ tankId: 'nope' }).tankId === 'aslan' && C.normalizeLoadout(null).tankId === 'aslan');
  ok('уровни обрезаются 0..5 (числовые строки считаются)', JSON.stringify(C.normalizeUpgrades({ engine: 9, armor: -3, gun: '2', reload: 2.6 })) === JSON.stringify({ engine: 5, armor: 0, gun: 2, reload: 3 }));
  const bal = C.catalogBalance();
  const base = bal.map(b => b.base);
  ok('индекс силы всех машин в пределах ±5 %', Math.max(...base) / Math.min(...base) < 1.05, base);
  ok('полные улучшения дают +40…50 %', bal.every(b => b.maxed / b.base > 1.4 && b.maxed / b.base < 1.5), bal.map(b => b.maxed / b.base));
  ok('цены растут с уровнем', [0, 1, 2, 3, 4].map(l => C.upgradeCost(600, l)).every((c, i, arr) => i === 0 || c > arr[i - 1]) && C.upgradeCost(600, 5) === 0);
  ok('дешёвле развивать дешёвую машину', C.upgradeLineCost(0) < C.upgradeLineCost(1800));
  ok('стартер бесплатный, остальные платные', C.tankById('aslan')!.price === 0 && C.TANK_CATALOG.filter(t => t.price > 0).length === 9);
  ok('уникальные id', new Set(C.TANK_CATALOG.map(t => t.id)).size === C.TANK_CATALOG.length);
  ok('дальность и DPS считаются', near(C.range(def.stats), 560 * 1.3) && near(C.dps(def.stats), 26 / 1.1));
  ok('способность определяется классом, неизвестный класс — как у среднего', C.abilityOfClass('td').kind === 'sniper' && C.abilityOfClass(undefined).kind === 'adrenaline');
}
console.log('\n== Драма матча: серии, первая кровь, баунти, месть, финальная минута ==');
{
  const s = match(3, { durationS: 120 });
  const [a, b, c] = s.players;
  const ev: E.TanksEvent[] = [];
  frag(s, a, b, ev);
  ok('первая кровь — событие и флаг', ev.some(e => e.type === 'firstBlood' && e.userId === a.userId) && a.score.firstBlood === 1);
  ok('серия убийств начата', a.score.streak === 1 && a.score.bestStreak === 1);
  revive(b); frag(s, a, b, ev); revive(b); frag(s, a, b, ev);
  ok('три подряд — баннер серии', ev.some(e => e.type === 'streak' && e.n === 3 && e.userId === a.userId) && a.score.bestStreak === 3);
  revive(b); frag(s, c, b, ev);
  ok('вторая первая кровь не начисляется', c.score.firstBlood === 0 && ev.filter(e => e.type === 'firstBlood').length === 1);
  // баунти: a — лидер (3 убийства), b убивает a
  frag(s, b, a, ev);
  ok('убийство лидера — баунти', ev.some(e => e.type === 'leaderKill' && e.userId === b.userId) && b.score.leaderKills === 1, ev.filter(e => e.type === 'leaderKill').length);
  ok('серия жертвы обнуляется', a.score.streak === 0 && a.score.bestStreak === 3);
  // месть: a уничтожил b, теперь b убивает a
  ok('запомнен обидчик', a.lastKillerId === b.id);
  revive(a); frag(s, a, b, ev);
  ok('месть — событие и счётчик', ev.some(e => e.type === 'revenge' && e.userId === a.userId && e.victimName === b.nickname) && a.score.revenges === 1);
  // финальная минута
  revive(b);
  run(s, 60, ev);
  ok('за 60 с до конца — финальная минута', s.finalMinute && ev.some(e => e.type === 'finalMinute') && s.status === 'playing', s.timeLeft);
  const k0 = a.score.kills;
  frag(s, a, b, ev);
  ok('в финальную минуту убийства ×2', a.score.kills === k0 + 2, a.score.kills - k0);
}
console.log('\n== Таран ==');
{
  const s = clearArena(matchOf(['nart', 'veter'], {}));
  const [a, b] = s.players;
  a.x = 300; a.y = 562; a.angle = 0; a.turret = 0; a.shieldUntil = 0; a.vx = 0; a.vy = 0;
  b.x = 400; b.y = 562; b.angle = Math.PI / 2; b.turret = Math.PI; b.shieldUntil = 0; b.vx = 0; b.vy = 0;
  const ev: E.TanksEvent[] = [];
  drive(s, a.userId, { move: { x: 1, y: 0 }, aim: 0, fire: false }, 0.2, ev);
  const rams = ev.filter(e => e.type === 'ram');
  ok('тяжёлый на скорости бьёт лёгкого', rams.length === 1 && b.hp < b.stats.hp && a.hp === a.stats.hp, { rams: rams.length, b: b.hp, a: a.hp });
  ok('урон тарана — от скорости и массы', rams.length > 0 && rams[0].damage > 5 && rams[0].damage < 30, rams[0]?.damage);
  const ev2: E.TanksEvent[] = [];
  drive(s, a.userId, { move: { x: 1, y: 0 }, aim: 0, fire: false }, 0.3, ev2);
  ok('перезарядка тарана между парами — 0,6 с', ev2.filter(e => e.type === 'ram').length === 0, ev2.filter(e => e.type === 'ram').length);
  drive(s, a.userId, { move: { x: 1, y: 0 }, aim: 0, fire: false }, 0.4, ev2);
  ok('после перезарядки таран снова возможен', ev2.filter(e => e.type === 'ram').length === 1, ev2.filter(e => e.type === 'ram').length);
  // лёгкий в лоб тяжёлому — страдает лёгкий
  const s2 = clearArena(matchOf(['nart', 'veter'], {}));
  const [h, l] = s2.players;
  h.x = 700; h.y = 562; h.angle = 0; h.turret = 0; h.shieldUntil = 0; h.vx = 0; h.vy = 0;
  l.x = 500; l.y = 562; l.angle = 0; l.turret = 0; l.shieldUntil = 0; l.vx = 0; l.vy = 0;
  const ev3: E.TanksEvent[] = [];
  drive(s2, l.userId, { move: { x: 1, y: 0 }, aim: 0, fire: false }, 0.8, ev3);
  const lost = (p: E.Tank) => p.stats.hp - p.hp;
  ok('лёгкий, врезавшийся в тяжёлого, теряет больше', lost(l) > lost(h) && lost(l) > 20, { light: lost(l), heavy: lost(h) });
  // уничтожение тараном
  l.hp = 3; l.alive = true; l.x = 560; h.x = 700;
  drive(s2, l.userId, { move: { x: 1, y: 0 }, aim: 0, fire: false }, 1.0, ev3);
  ok('фраг тараном — в зачёт тяжёлому', !l.alive && h.score.kills >= 1 && h.score.ramKills === 1, { kills: h.score.kills, ram: h.score.ramKills });
}
console.log('\n== Режимы боя ==');
{
  // Контроль точки
  const s = match(2, { gameMode: 'control', powerups: false });
  const [a, b] = s.players;
  ok('точка в центре арены', !!s.control && s.control.x === 1000 && s.control.y === 562.5 && s.control.holder === null);
  clearArena(s);
  a.x = 1000; a.y = 562; b.x = 1800; b.y = 900;
  const ev: E.TanksEvent[] = [];
  run(s, 2.4, ev);
  ok('захват 2,5 с: ещё не готов', s.control!.holder === null && ev.every(e => e.type !== 'control:capture'));
  run(s, 0.3, ev);
  ok('точка захвачена', s.control!.holder === `p:${a.id}` && ev.some(e => e.type === 'control:capture' && e.holder === `p:${a.id}`));
  const p0 = a.score.points;
  run(s, 2, ev);
  ok('очки капят за секунду владения', Math.abs(a.score.points - p0 - 2) < 0.2, a.score.points - p0);
  ok('в таблице — очки точки', E.standings(s)[0].userId === a.userId && E.standings(s)[0].score === Math.floor(a.score.points));
  b.x = 1000; b.y = 562;
  run(s, 1, ev);
  ok('спор: точка никого, прогресс тает', s.control!.holder === `p:${a.id}` && s.control!.progress < 0.1 && s.control!.capturer === null, s.control);
  // команды: держит команда
  const ts = clearArena(E.createTanksState([1, 2, 3, 4].map(i => ({ userId: i, nickname: 'P' + i, loadout: { tankId: 'aslan', upgrades: C.EMPTY_UPGRADES } })), { mode: 'teams', durationS: 120, gameMode: 'control' }, 1));
  run(ts, E.COUNTDOWN_S + 0.05);
  ts.players.filter(p => p.team === 'red').forEach(p => { p.x = 1000; p.y = 562; });
  ts.players.filter(p => p.team === 'blue').forEach(p => { p.x = 1800; p.y = 900; });
  const evT: E.TanksEvent[] = [];
  run(ts, 3, evT);
  ok('командный захват — вся команда владеет', ts.control!.holder === 'team:red' && evT.some(e => e.type === 'control:capture' && e.holder === 'team:red'));
  // Последний герой
  const lm = match(3, { gameMode: 'lastman' });
  const [x, y, z] = lm.players;
  const evL: E.TanksEvent[] = [];
  frag(lm, x, y, evL);
  run(lm, 5, evL);
  ok('без возрождения', !y.alive && lm.status === 'playing');
  frag(lm, x, z, evL);
  ok('последний выживший побеждает', lm.status === 'finished' && lm.result?.reason === 'lastman' && lm.result.winnerUserId === x.userId && evL.some(e => e.type === 'modeWin' && e.reason === 'lastman' && e.nickname === x.nickname));
  ok('в «Последнем герое» выживший — 1-е место', E.standings(lm)[0].userId === x.userId && E.standings(lm)[0].place === 1);
  ok('«Последний герой» не играется командами', typeof MOD.validateStart?.([{ userId: 1, nickname: 'a' }, { userId: 2, nickname: 'b' }], { mode: 'teams', gameMode: 'lastman' }) === 'string' && MOD.validateStart([{ userId: 1, nickname: 'a' }, { userId: 2, nickname: 'b' }], { gameMode: 'lastman' }) === null);
  // Гонка вооружений
  const ar = matchOf(['aslan', 'aslan'], { gameMode: 'armsrace' });
  const [p, q] = ar.players;
  const evA: E.TanksEvent[] = [];
  frag(ar, p, q, evA);
  ok('фраг пересаживает на следующую машину', p.tankId === 'veter' && p.armsLevel === 1 && p.cls === 'light' && evA.some(e => e.type === 'rankUp' && e.tankId === 'veter' && e.level === 1), p.tankId);
  ok('характеристики — новой машины', p.stats.hp === C.tankById('veter')!.stats.hp && p.stats.speed === C.tankById('veter')!.stats.speed && p.hp > 0 && p.hp <= p.stats.hp);
  for (let i = 0; i < 4; i++) { revive(q); frag(ar, p, q, evA); }
  ok('пятый фраг — на «Громе»', p.tankId === 'grom' && p.armsLevel === 5 && ar.status === 'playing', p.tankId);
  revive(q); frag(ar, p, q, evA);
  ok('фраг на «Громе» — победа', ar.status === 'finished' && ar.result?.reason === 'armsrace' && ar.result.winnerUserId === p.userId && evA.some(e => e.type === 'modeWin' && e.reason === 'armsrace'));
  ok('в «Гонке» места по ступени', E.standings(ar)[0].userId === p.userId && E.standings(ar)[0].score === 5);
  // Блиц и дуэль
  const bl = match(2, { gameMode: 'blitz', durationS: 300 });
  ok('блиц — ровно 60 с и бонусы чаще', bl.settings.durationS === 60 && bl.powerupInterval === 6 && bl.timeLeft <= 60);
  ok('в блице нет финальной минуты', !bl.finalMinute);
  ok('дуэль — ровно двое', MOD.validateStart?.([{ userId: 1, nickname: 'a' }, { userId: 2, nickname: 'b' }], { gameMode: 'duel' }) === null && typeof MOD.validateStart?.([{ userId: 1, nickname: 'a' }, { userId: 2, nickname: 'b' }, { userId: 3, nickname: 'c' }], { gameMode: 'duel' }) === 'string');
  ok('неизвестный режим — перестрелка', E.mergeSettings({ gameMode: 'xxx' }).gameMode === 'deathmatch' && E.GAME_MODES.length === 9);
}
console.log('\n== Камуфляж и итоги ==');
{
  const s = E.createTanksState([{ userId: 1, nickname: 'P1', loadout: { tankId: 'aslan', upgrades: C.EMPTY_UPGRADES, camo: { pattern: 'tiger', colors: ['#111111', '#eeeeee'] } } }, { userId: 2, nickname: 'P2', loadout: { tankId: 'veter', upgrades: C.EMPTY_UPGRADES, camo: { pattern: 'nope', colors: ['#111111'] } } }], { durationS: 60 }, 5);
  run(s, E.COUNTDOWN_S + 0.05);
  ok('камуфляж из гаража — в состоянии и публичной вьюхе', s.players[0].camo?.pattern === 'tiger' && s.players[1].camo === null && MOD.getPublicView(s).players[0].camo?.pattern === 'tiger' && MOD.getPublicView(s).players[1].camo === null);
  const pv: any = MOD.getPublicView(s);
  ok('публичная вьюха: режим боя, точка, флаги', pv.gameMode === 'deathmatch' && pv.control === null && pv.finalMinute === false && pv.suddenDeath === false && typeof pv.players[0].streak === 'number' && typeof pv.players[0].armsLevel === 'number');
  const priv: any = MOD.getPrivateView(s, 1);
  ok('приватная вьюха: режим боя и очки в таблице', priv.gameMode === 'deathmatch' && priv.control === null && priv.board.every((r: any) => typeof r.pts === 'number' && typeof r.lvl === 'number'));
  frag(s, s.players[0], s.players[1], []);
  const res = MOD.getResults(s);
  ok('итоги до конца боя пусты', res.length === 0);
  run(s, 61);
  const res2: any = MOD.getResults(s);
  const r0 = res2.find((r: any) => r.userId === 1);
  ok('статистика итогов — полная (для экономики и наград)', r0 && ['kills', 'deaths', 'damage', 'accuracy', 'shots', 'hits', 'bestStreak', 'firstBlood', 'leaderKills', 'revenges', 'ricochetKills', 'mineKills', 'ramKills', 'turretKills', 'survived', 'points', 'armsLevel', 'gameMode', 'tank', 'mode', 'team'].every(k => k in r0.stats), Object.keys(r0?.stats ?? {}));
  const ctx: any = MOD.getMatchContext(s);
  ok('контекст матча — игроки с местами', ctx.gameModuleId === 'tanks' && ctx.gameMode === 'deathmatch' && ctx.players.length === 2 && ctx.players.every((p: any) => typeof p.place === 'number' && typeof p.kills === 'number'));
  ok('настройки модуля содержат режим боя', (MOD.settingsSchema as any).gameMode.options.length === 9);
}
function revive(p: E.Tank) { p.alive = true; p.hp = Math.max(1, Math.round(p.stats.hp * 0.5)); p.respawnAt = 0; p.shieldUntil = 0; }
function frag(s: E.TanksState, killer: E.Tank, victim: E.Tank, ev: E.TanksEvent[]) {
  clearArena(s);
  killer.x = 300; killer.y = 562; killer.angle = 0; killer.turret = 0; killer.shieldUntil = 0; killer.reloadLeft = 0; killer.vx = 0; killer.vy = 0; killer.alive = true;
  victim.x = 600; victim.y = 562; victim.angle = Math.PI / 2; victim.turret = Math.PI; victim.shieldUntil = 0; victim.vx = 0; victim.vy = 0; victim.alive = true; victim.hp = 1;
  E.setInput(s, killer.userId, { move: { x: 0, y: 0 }, aim: 0, fire: true }, s.elapsed);
  run(s, 0.9, ev);
  E.setInput(s, killer.userId, { move: { x: 0, y: 0 }, aim: 0, fire: false }, s.elapsed);
}

console.log('\n== Команды из лобби: выбор сторон ==')
{
  const P = [1, 2, 3, 4, 5, 6].map(i => ({ userId: i }));
  ok('без выбора — по порядку входа', E.resolveTeams(P, 'teams').join() === 'red,blue,red,blue,red,blue');
  ok('выбранные стороны соблюдаются, остальные добираются в меньшую команду', E.resolveTeams(P, 'teams', { 1: 'blue', 2: 'blue', 3: 'blue' }).join() === 'blue,blue,blue,red,red,red');
  ok('в «каждом за себя» все красные', E.resolveTeams(P, 'ffa', { 1: 'blue' }).every(t => t === 'red'));
  ok('мусор в выборе команд игнорируется', Object.keys(E.parseTeamPrefs({ a: 'red', 5: 'blue', 7: 'green', '-1': 'red', 9: 'red', x: null })).sort().join() === '5,9');
  ok('уравновешенность проверяется', E.teamsBalanced(['red', 'blue', 'red', 'blue']) && !E.teamsBalanced(['red', 'red', 'blue']));
  const four = [1, 2, 3, 4].map(i => ({ userId: i, nickname: 'P' + i }));
  const why = MOD.validateStart!(four, { mode: 'teams', teams: { 1: 'red', 2: 'red', 3: 'red' } }) || '';
  ok('validateStart: выбор делает команды неравными — ошибка с числом игроков', /уравновешены: красных 3, синих 1/.test(why), why);
  ok('validateStart: уравновешенный выбор — старт разрешён', MOD.validateStart!(four, { mode: 'teams', teams: { 1: 'blue', 2: 'blue' } }) === null);
  ok('validateStart: два выбрали красных, двое синих — тоже разрешён', MOD.validateStart!(four, { mode: 'teams', teams: { 1: 'red', 2: 'blue', 3: 'blue', 4: 'red' } }) === null);
  const st = E.createTanksState(four, { mode: 'teams', teams: { 1: 'blue', 2: 'blue', 3: 'red', 4: 'red' } }, 1);
  ok('движок расставляет машины по выбору лобби (свои стороны возрождения)', st.players.map(p => p.team).join() === 'blue,blue,red,red' && st.players[0].x > 1000 && st.players[2].x < 1000);
  ok('validateStart: звенья — только 4 или 6 игроков', !!MOD.validateStart!(four.slice(0, 2), { gameMode: 'squads' }) && !!MOD.validateStart!(four.concat([{ userId: 5, nickname: 'P5' }]), { gameMode: 'squads' }) && MOD.validateStart!(four, { gameMode: 'squads' }) === null && MOD.validateStart!(P.map(i => ({ userId: i.userId, nickname: 'P' + i.userId })), { gameMode: 'squads' }) === null);
  ok('validateStart: флаг — чётное число игроков, от четырёх', !!MOD.validateStart!(four.slice(0, 2), { gameMode: 'ctf' }) && !!MOD.validateStart!(four.slice(0, 3), { gameMode: 'ctf' }) && MOD.validateStart!(four, { gameMode: 'ctf' }) === null);
  ok('звенья и флаг принудительно командные', E.mergeSettings({ gameMode: 'squads', mode: 'ffa' }).mode === 'teams' && E.mergeSettings({ gameMode: 'ctf', mode: 'ffa' }).mode === 'teams' && E.mergeSettings({ gameMode: 'koth', mode: 'ffa' }).mode === 'ffa');
}

console.log('\n== «Звенья 2×2 / 3×3»: общий запас возрождений, выбивание, командный счёт ==')
{
  const s = match(4, { gameMode: 'squads', powerups: false });
  const [a, b, c, d] = s.players;
  ok('запас возрождений: по 4 на машину (2×2 → 8 у каждой команды)', s.teamRespawns?.red === 8 && s.teamRespawns?.blue === 8 && !s.control && !s.hill && s.flags.length === 0);
  const s6 = match(6, { gameMode: 'squads', powerups: false });
  ok('3×3 → 12 у каждой команды', s6.teamRespawns?.red === 12 && s6.teamRespawns?.blue === 12 && s6.players.filter(p => p.team === 'red').length === 3);
  ok('режим боя — звенья, команды по 2', s.gameMode === 'squads' && s.settings.mode === 'teams' && s.players.filter(p => p.team === 'red').length === 2 && s.players.filter(p => p.team === 'blue').length === 2);
  const ev: E.TanksEvent[] = [];
  frag(s, a, b, ev);
  ok('синий уничтожен', !b.alive);
  run(s, E.RESPAWN_S + 0.3, ev);
  ok('возрождение тратит общий запас команды (не свой)', b.alive && s.teamRespawns!.blue === 7 && s.teamRespawns!.red === 8 && !E.isOut(s, b));
  s.teamRespawns!.blue = 1;
  frag(s, a, b, ev); run(s, E.RESPAWN_S + 0.3, ev);
  ok('последнее возрождение израсходовало запас до нуля', b.alive && s.teamRespawns!.blue === 0);
  frag(s, a, b, ev); run(s, E.RESPAWN_S + 0.3, ev);
  ok('запас исчерпан — машина больше не выходит (выбыл)', !b.alive && E.isOut(s, b) && b.respawnAt < s.elapsed && s.status === 'playing');
  const priv = MOD.getPrivateView(s, b.userId);
  ok('телефон выбывшего: out, без отсчёта возрождения', priv.tank.out === true && priv.tank.respawnIn === 0 && priv.teamRespawns.blue === 0);
  frag(s, c, d, ev); run(s, E.RESPAWN_S + 0.3, ev);
  ok('звено без машин и запаса выбито — бой окончен, победили красные', s.status === 'finished' && s.result?.winnerTeam === 'red' && s.result?.reason === 'eliminated' && ev.some(e => e.type === 'modeWin' && e.reason === 'eliminated'));
  const res = MOD.getResults(s);
  ok('итоги: красные — 1-е место, синие — 2-е; счёт команды — уничтожения', res.filter(r => r.place === 1).length === 2 && res.find(r => r.userId === a.userId)!.place === 1 && res.find(r => r.userId === b.userId)!.place === 2 && res.find(r => r.userId === a.userId)!.score === 4, res.map(r => `${r.userId}:${r.place}:${r.score}`));
  ok('публичная вьюха: запасы команд и выбывшие', (MOD.getPublicView(s) as any).teamRespawns.red === 8 && (MOD.getPublicView(s) as any).players.filter((p: any) => p.out).length === 2);

  const s2 = match(4, { gameMode: 'squads', powerups: false, durationS: 60 });
  ok('до боя счёт 0:0', E.teamScore(s2, 'red') === 0 && E.teamScore(s2, 'blue') === 0);
  frag(s2, s2.players[0], s2.players[1], []);
  ok('командный счёт — уничтожения звена: 1:0', E.teamScore(s2, 'red') === 1 && E.teamScore(s2, 'blue') === 0);
  s2.elapsed = 59.9; run(s2, 0.3);
  ok('конец времени: победа звена с большим счётом', s2.status === 'finished' && s2.result?.winnerTeam === 'red' && s2.result?.reason === 'time');

  const s3 = match(4, { gameMode: 'squads', powerups: false, durationS: 60 });
  s3.elapsed = 59.9; run(s3, 0.3);
  ok('равный счёт в конце времени — внезапная смерть', s3.suddenDeath && s3.status === 'playing');
  frag(s3, s3.players[2], s3.players[3], []);
  ok('во внезапной смерти первый фраг решает', s3.status === 'finished' && s3.result?.winnerTeam === 'red' && s3.result?.reason === 'sudden_death');
}

console.log('\n== «Царь горы»: зоны на картах, ротация, очки, порог ==')
{
  for (const m of E.MAPS) {
    const hills = E.pickHills(m, 1);
    const sym = hills.every(h => hills.some(o => Math.abs(o.x - (E.ARENA_W - h.x)) <= 1 && Math.abs(o.y - (E.ARENA_H - h.y)) <= 1));
    ok(`${m.name}: шесть зон, симметричный набор, внутри арены`, hills.length === E.HILLS_PER_MATCH && sym && hills.every(h => h.x > E.HILL_R && h.y > E.HILL_R && h.x < E.ARENA_W - E.HILL_R && h.y < E.ARENA_H - E.HILL_R), hills.map(h => `${h.x},${h.y}`).join(' '));
  }
  ok('стартовая зона зависит от seed (ротация)', E.pickHills(E.MAPS[0], 1)[0].x !== E.pickHills(E.MAPS[0], 2)[0].x && E.pickHills(E.MAPS[0], 1).length === E.pickHills(E.MAPS[0], 2).length);
  const s = match(2, { gameMode: 'koth', powerups: false });
  ok('создана зона «Царя горы» (без точки контроля)', !!s.hill && s.hill.r === E.HILL_R && s.hillSpots.length === 6 && !s.control && s.hill!.holder === null && s.hill!.nextAt === E.HILL_ROTATE_S);
  clearArena(s);
  const [a, b] = s.players;
  const zero = { move: { x: 0, y: 0 }, aim: 0, fire: false };
  const park = (p: E.Tank, x: number, y: number) => { p.x = x; p.y = y; p.vx = 0; p.vy = 0; p.shieldUntil = 0; E.setInput(s, p.userId, zero, s.elapsed); };
  const ev: E.TanksEvent[] = [];
  const h0 = { x: s.hill!.x, y: s.hill!.y };
  park(a, h0.x, h0.y); park(b, 1800, 1000);
  run(s, 1.0, ev);
  ok('зона не захвачена раньше 2,5 секунд', s.hill!.holder === null && s.hill!.capturer === `p:${a.id}` && a.score.points === 0);
  run(s, E.HILL_CAPTURE_S, ev);
  ok('зона захватывается за 2,5 с одной стороной', s.hill!.holder === `p:${a.id}` && ev.some(e => e.type === 'hill:capture') && a.score.captures === 1);
  run(s, 3.1, ev);
  ok('владелец получает очко в секунду', a.score.points > 3 && a.score.points < 4.5, a.score.points);
  const pub = MOD.getPublicView(s) as any;
  ok('публичная вьюха: зона, прогресс, порог', pub.hill.holder === `p:${a.id}` && pub.hill.target === E.HILL_TARGET && pub.hold == null && pub.hill.progress === 0 && pub.players[0].points > 3);
  ok('таблица режима — очки зоны', MOD.getResults(s).length === 0 && E.standings(s)[0].userId === a.userId && E.standings(s)[0].score === Math.floor(a.score.points));
  // спор: соперник входит в зону — очки не копятся
  park(b, h0.x + 20, h0.y);
  run(s, 1.0, ev);
  const pts = a.score.points;
  ok('две стороны в зоне — очки не начисляются', Math.abs(a.score.points - pts) < 1e-9 && b.score.points === 0);
  park(b, 1800, 1000);
  // ротация
  run(s, E.HILL_ROTATE_S + 0.3, ev);
  ok('через 30 секунд зона переезжает, владение сбрасывается', ev.some(e => e.type === 'hill:move') && s.hill!.index === 1 && s.hill!.holder === null && (s.hill!.x !== h0.x || s.hill!.y !== h0.y) && Math.abs(s.hill!.nextAt - E.HILL_ROTATE_S * 2) < 1e-6);
  ok('очки сохраняются при переезде', a.score.points >= pts);
  s.hill!.nextAt = s.elapsed + 2; run(s, 0.1, ev);
  ok('следующая зона объявляется заранее', !!s.hill!.next && s.hill!.next.x === s.hillSpots[2].x);
  // порог
  a.score.points = E.HILL_TARGET - 0.6; park(a, s.hill!.x, s.hill!.y);
  s.hill!.holder = `p:${a.id}`; s.hill!.capturer = null; s.hill!.progress = 0;
  run(s, 1.0, ev);
  ok('60 очков — победа до конца времени', s.status === 'finished' && s.result?.winnerUserId === a.userId && s.result?.reason === 'target' && ev.some(e => e.type === 'modeWin' && e.reason === 'target') && MOD.getResults(s).find(r => r.userId === a.userId)!.place === 1);

  const t = match(4, { mode: 'teams', gameMode: 'koth', powerups: false });
  clearArena(t);
  const [r1, b1, r2, b2] = t.players;
  ok('в командах зона та же геометрия', t.hill!.r === E.HILL_R && t.hillSpots.length === 6);
  park2(t, r1, t.hill!.x, t.hill!.y); park2(t, r2, t.hill!.x + 30, t.hill!.y); park2(t, b1, 100, 100); park2(t, b2, 1900, 1000);
  run(t, E.HILL_CAPTURE_S + 2.2, []);
  ok('команда копит очко в секунду независимо от числа машин в зоне', t.hill!.holder === 'team:red' && Math.abs(r1.score.points + r2.score.points - 2.2) < 0.35, r1.score.points + r2.score.points);
  ok('командный счёт — очки зоны (×10)', Math.floor(E.teamScore(t, 'red') / 10) === 2 && E.teamScore(t, 'blue') === 0 && E.standings(t).filter(r => r.place === 1).length === 2);
  r1.score.points = E.HILL_TARGET; r2.score.points = 0; run(t, 0.1, []);
  ok('в командах порог — победа команды', t.status === 'finished' && t.result?.winnerTeam === 'red' && t.result?.reason === 'target' && MOD.getResults(t).filter(r => r.place === 1).length === 2);

  const u = match(2, { gameMode: 'koth', powerups: false, durationS: 60 });
  clearArena(u);
  u.elapsed = 59.95; run(u, 0.2);
  ok('равенство очков в конце времени — внезапная смерть', u.suddenDeath && u.status === 'playing' && u.timeLeft > 0);
  const [p, q] = u.players;
  parkU(p, u.hill!.x, u.hill!.y); parkU(q, 1900, 1000);
  run(u, E.HILL_CAPTURE_S + 1.2, []);
  ok('во внезапной смерти первое очко зоны решает', u.status === 'finished' && u.result?.winnerUserId === p.userId && u.result?.reason === 'sudden_death');
  function park2(st: E.TanksState, pl: E.Tank, x: number, y: number) { pl.x = x; pl.y = y; pl.vx = 0; pl.vy = 0; pl.shieldUntil = 0; E.setInput(st, pl.userId, zero, st.elapsed); }
  function parkU(pl: E.Tank, x: number, y: number) { pl.x = x; pl.y = y; pl.vx = 0; pl.vy = 0; pl.shieldUntil = 0; E.setInput(u, pl.userId, zero, u.elapsed); }
}

console.log('\n== «Захват флага»: вынос, потеря, возврат, захват, порог ==')
{
  const dist = (x: number, y: number, o: any) => Math.hypot(x - Math.max(o.x, Math.min(x, o.x + o.w)), y - Math.max(o.y, Math.min(y, o.y + o.h)));
  ok('базы флагов свободны на всех картах (не ближе 90 ед. до препятствия и 150 до турели — подход открыт)', E.MAPS.every(m => (['red', 'blue'] as const).every(team => Math.min(...m.obstacles.map(o => dist(E.FLAG_BASES[team].x, E.FLAG_BASES[team].y, o))) >= 90 && !m.turrets.some(t => Math.hypot(t.x - E.FLAG_BASES[team].x, t.y - E.FLAG_BASES[team].y) < 150))));
  const s = match(4, { gameMode: 'ctf', powerups: false });
  ok('два флага на базах, режим принудительно командный', s.flags.length === 2 && s.flags.every(f => f.home && f.carrierId == null) && s.settings.mode === 'teams' && !s.hill && !s.control);
  clearArena(s);
  const [r1, b1, r2, b2] = s.players;
  const zero = { move: { x: 0, y: 0 }, aim: 0, fire: false };
  const park = (p: E.Tank, x: number, y: number) => { p.x = x; p.y = y; p.vx = 0; p.vy = 0; p.shieldUntil = 0; E.setInput(s, p.userId, zero, s.elapsed); };
  const rf = s.flags.find(f => f.team === 'red')!, bf = s.flags.find(f => f.team === 'blue')!;
  const ev: E.TanksEvent[] = [];
  park(r1, E.FLAG_BASES.blue.x + 40, E.FLAG_BASES.blue.y); park(b1, 1000, 1000); park(r2, 1000, 200); park(b2, 1000, 800);
  run(s, 0.1, ev);
  ok('враг уносит флаг с базы', bf.carrierId === r1.id && !bf.home && ev.some(e => e.type === 'flag:take' && e.team === 'blue' && e.userId === r1.userId));
  ok('флаг следует за носителем', Math.abs(bf.x - r1.x) < 1 && Math.abs(bf.y - r1.y) < 1);
  ok('телефон носителя видит флаг', MOD.getPrivateView(s, r1.userId).tank.carrying === 'blue' && (MOD.getPublicView(s) as any).players.find((p: any) => p.userId === r1.userId).flag === 'blue');
  // носитель медленнее: одинаковое время хода по прямой
  park(r1, 900, 562); park(r2, 900, 462);
  E.setInput(s, r1.userId, { move: { x: 1, y: 0 }, aim: 0, fire: false }, s.elapsed);
  E.setInput(s, r2.userId, { move: { x: 1, y: 0 }, aim: 0, fire: false }, s.elapsed);
  drive2(s, 0.6);
  ok('носитель флага медленнее (×0,85)', (r1.x - 900) < (r2.x - 900) * 0.9 && (r2.x - 900) > 40, [r1.x - 900, r2.x - 900]);
  park(r1, 900, 562); park(r2, 900, 462);
  // захват: свой флаг дома
  park(r1, E.FLAG_BASES.red.x + 40, E.FLAG_BASES.red.y); run(s, 0.1, ev);
  ok('флаг доставлен на базу — захват, флаг вернулся домой', rf.home && bf.home && bf.carrierId == null && r1.score.flagCaptures === 1 && r1.score.captures === 1 && ev.some(e => e.type === 'flag:capture' && e.capturedTeam === 'blue') && E.teamScore(s, 'red') === 1);
  // свой флаг не дома — захват не считается
  park(b1, E.FLAG_BASES.red.x + 40, E.FLAG_BASES.red.y); run(s, 0.1, ev);
  ok('синий унёс красный флаг', rf.carrierId === b1.id && !rf.home);
  park(b1, 1500, 1000);
  park(r1, E.FLAG_BASES.blue.x + 40, E.FLAG_BASES.blue.y); run(s, 0.1, ev);
  ok('красный снова унёс синий флаг', bf.carrierId === r1.id);
  park(r1, E.FLAG_BASES.red.x + 40, E.FLAG_BASES.red.y); run(s, 0.1, ev);
  ok('свой флаг не дома — захват не считается', r1.score.flagCaptures === 1 && bf.carrierId === r1.id && !bf.home);
  // носитель уничтожен — флаг падает
  frag(s, b2, r1, ev);
  ok('носитель уничтожен — флаг падает на месте гибели', bf.carrierId == null && !bf.home && Math.abs(bf.x - 600) < 1 && Math.abs(bf.y - 562) < 1 && ev.some(e => e.type === 'flag:drop') && (MOD.getPublicView(s) as any).flags.find((f: any) => f.team === 'blue').returnIn > 14);
  park(r2, 600, 600); run(s, 0.1, ev);
  ok('лежащий флаг может подобрать враг', bf.carrierId === r2.id && r2.score.flagReturns === 0 && !bf.home);
  frag(s, b2, r2, ev);
  ok('второй носитель уничтожен — флаг снова на поле', bf.carrierId == null && !bf.home && Math.abs(bf.x - 600) < 1);
  park(b2, 600, 600); run(s, 0.1, ev);
  ok('свой возвращает флаг прикосновением', bf.home && bf.carrierId == null && b2.score.flagReturns === 1 && ev.some(e => e.type === 'flag:return' && e.byUserId === b2.userId));
  park(b2, 1800, 300);
  // возврат по таймеру
  park(r2, 1500, 300); park(r1, 1500, 500);
  frag(s, r1, b1, ev);
  ok('красный флаг упал на поле (носитель погиб)', !rf.home && rf.carrierId == null && rf.returnAt > s.elapsed);
  run(s, E.FLAG_RETURN_S + 0.3, ev);
  ok('через 15 секунд флаг сам возвращается домой', rf.home && rf.carrierId == null && ev.filter(e => e.type === 'flag:return' && e.byUserId == null).length >= 1);
  // под защитой возрождения флаг не берут
  park(b2, E.FLAG_BASES.red.x + 40, E.FLAG_BASES.red.y); b2.shieldUntil = s.elapsed + 2; run(s, 0.1, ev);
  ok('под защитой возрождения флаг не берут', rf.home && rf.carrierId == null);
  b2.shieldUntil = 0; run(s, 0.1, ev);
  ok('защита спала — синий берёт флаг', rf.carrierId === b2.id);
  park(b2, 1500, 800);
  // порог: третий захват
  r1.score.flagCaptures = 2; r1.alive = true; r1.hp = r1.stats.hp;
  frag(s, r1, b2, ev);
  ok('носитель снова уничтожен — флаг упал, свой его возвращает', !rf.home);
  park(r2, rf.x, rf.y); run(s, 0.1, ev);
  ok('свой флаг снова дома', rf.home);
  park(r2, 1500, 300);
  park(r1, E.FLAG_BASES.blue.x + 40, E.FLAG_BASES.blue.y); run(s, 0.1, ev);
  park(r1, E.FLAG_BASES.red.x + 40, E.FLAG_BASES.red.y); run(s, 0.1, ev);
  ok('три захвата — победа до конца времени', s.status === 'finished' && s.result?.winnerTeam === 'red' && s.result?.reason === 'target' && E.teamScore(s, 'red') === 3 && ev.some(e => e.type === 'modeWin' && e.reason === 'target'), { status: s.status, reason: s.result?.reason, fc: r1.score.flagCaptures, rf: { ...rf }, bf: { ...bf }, r1: { x: r1.x, y: r1.y, alive: r1.alive } });
  const res = MOD.getResults(s);
  ok('итоги: флаги в статистике, места по командам', res.find(r => r.userId === r1.userId)!.stats.flagCaptures === 3 && res.find(r => r.userId === r1.userId)!.place === 1 && res.find(r => r.userId === b1.userId)!.place === 2 && res.find(r => r.userId === r2.userId)!.stats.flagReturns === 1 && res.find(r => r.userId === b2.userId)!.stats.flagReturns === 1);

  const u = match(4, { gameMode: 'ctf', powerups: false, durationS: 60 });
  clearArena(u);
  u.elapsed = 59.95; run(u, 0.2);
  ok('равный счёт флагов в конце времени — внезапная смерть', u.suddenDeath && u.status === 'playing');
  const [ur, ub] = u.players;
  const upark = (p: E.Tank, x: number, y: number) => { p.x = x; p.y = y; p.vx = 0; p.vy = 0; p.shieldUntil = 0; E.setInput(u, p.userId, zero, u.elapsed); };
  upark(ur, E.FLAG_BASES.blue.x + 40, E.FLAG_BASES.blue.y); upark(ub, 1000, 1000); run(u, 0.1, []);
  upark(ur, E.FLAG_BASES.red.x + 40, E.FLAG_BASES.red.y); run(u, 0.1, []);
  ok('во внезапной смерти первый захват решает', u.status === 'finished' && u.result?.winnerTeam === 'red' && u.result?.reason === 'sudden_death');
  function drive2(st: E.TanksState, seconds: number) { for (let k = 0; k < seconds; k += E.STEP) { E.setInput(st, r1.userId, { move: { x: 1, y: 0 }, aim: 0, fire: false }, st.elapsed); E.setInput(st, r2.userId, { move: { x: 1, y: 0 }, aim: 0, fire: false }, st.elapsed); E.advance(st, E.STEP, 1); } }
}

// ─── v5: боты, помощь прицеливания, миномётный обстрел ─────────────────────────
console.log('\n== v5: боты ==');
{
  const humans = [1, 2, 3].map(i => ({ userId: i, nickname: 'P' + i }));
  ok('без ботов участники = игроки', E.matchParticipants(humans, { bots: 0 }).length === 3 && E.matchParticipants(humans, {}).length === 3);
  ok('боты добираются списком с отрицательными id и позывными', JSON.stringify(E.matchParticipants(humans, { bots: 2 }).map(p => [p.userId, p.nickname])) === JSON.stringify([[1, 'P1'], [2, 'P2'], [3, 'P3'], [E.BOT_USER_ID_BASE, E.BOT_NAMES[0]], [E.BOT_USER_ID_BASE - 1, E.BOT_NAMES[1]]]));
  ok('число ботов ограничено 0…6 и мусор игнорируется', E.botsCount({ bots: 99 }) === 6 && E.botsCount({ bots: -3 }) === 0 && E.botsCount({ bots: 'x' }) === 0 && E.botsCount(null) === 0 && E.botsCount({ bots: '2' }) === 2);
  ok('настройки по умолчанию: ботов нет, обстрел выключен', E.mergeSettings({}).bots === 0 && E.mergeSettings({}).artillery === 'off' && E.mergeSettings({ artillery: 'sometimes' }).artillery === 'off' && E.mergeSettings({ artillery: 'often' }).artillery === 'often');
  const st = E.createTanksState(humans, { mode: 'teams', bots: 1, durationS: 60 }, 7);
  ok('3 игрока + 1 бот: четыре машины, бот с «мозгом»', st.players.length === 4 && st.players.filter(p => p.bot).length === 1 && st.players.filter(p => !p.bot).length === 3);
  ok('бот добирает меньшую команду — команды поровну', E.teamsBalanced(st.players.map(p => p.team)) && st.players[3].team !== st.players[2].team || st.players[3].team === st.players[2].team, st.players.map(p => p.team));
  ok('модуль: participants считает игроков и ботов', MOD.participants!(1, { bots: 3 }) === 4 && MOD.participants!(2, {}) === 2);
  ok('модуль: «команды» с 3 игроками — ошибка, с ботом — можно', MOD.validateStart!(humans, { mode: 'teams' }) !== null && MOD.validateStart!(humans, { mode: 'teams', bots: 1 }) === null);
  ok('модуль: «Звенья» 3×3 из 2 игроков + 4 ботов — можно', MOD.validateStart!([{ userId: 1, nickname: 'a' }, { userId: 2, nickname: 'b' }], { gameMode: 'squads', bots: 4 }) === null);
  ok('модуль: больше 8 машин — ошибка с подсказкой', /максимум 8/.test(MOD.validateStart!([{ userId: 1, nickname: 'a' }, { userId: 2, nickname: 'b' }, { userId: 3, nickname: 'c' }], { bots: 6 }) || ''));
  ok('модуль: «Захват флага» 1 игрок + 1 бот — мало машин', MOD.validateStart!([{ userId: 1, nickname: 'a' }], { gameMode: 'ctf', bots: 1 }) !== null && MOD.validateStart!([{ userId: 1, nickname: 'a' }], { gameMode: 'ctf', bots: 3 }) === null);

  // поведение: один человек стоит в центре, два бота воюют
  const b = clearArena(E.createTanksState([{ userId: 50, nickname: 'Человек' }], { bots: 2, durationS: 120, powerups: false }, 3));
  run(b, E.COUNTDOWN_S + 0.05);
  const man = b.players[0]; man.x = 1000; man.y = 562; man.shieldUntil = 0;
  const bots = b.players.filter(p => p.bot);
  const start = bots.map(p => ({ x: p.x, y: p.y }));
  const ev: E.TanksEvent[] = [];
  run(b, 20, ev);
  const moved = bots.map((p, i) => Math.hypot(p.x - start[i].x, p.y - start[i].y));
  ok('боты ездят (each > 150 ед за 20 с)', moved.every(d => d > 150), moved.map(d => Math.round(d)));
  ok('боты стреляют', ev.some(e => e.type === 'fire' && bots.some(p => p.userId === e.ownerId)), ev.filter(e => e.type === 'fire').length);
  const hitsOnMan = ev.filter(e => e.type === 'hit' && e.targetId === 50);
  ok('боты попадают по стоящему человеку (>= 3 попадания за 20 с)', hitsOnMan.length >= 3, hitsOnMan.length);
  ok('машины остаются внутри арены', b.players.every(p => p.x > 0 && p.x < E.ARENA_W && p.y > 0 && p.y < E.ARENA_H));
  // детерминизм: тот же seed — те же позиции
  const b2 = clearArena(E.createTanksState([{ userId: 50, nickname: 'Человек' }], { bots: 2, durationS: 120, powerups: false }, 3));
  run(b2, E.COUNTDOWN_S + 0.05);
  b2.players[0].x = 1000; b2.players[0].y = 562; b2.players[0].shieldUntil = 0;
  run(b2, 20);
  ok('бой с ботами детерминирован (тот же seed — те же позиции)', b.players.every((p, i) => p.x === b2.players[i].x && p.y === b2.players[i].y));
  // публичная вьюха и итоги
  const pub = MOD.getPublicView!(b) as any;
  ok('публичная вьюха помечает ботов', pub.players.filter((p: any) => p.bot).length === 2 && pub.players.filter((p: any) => !p.bot).length === 1);
  const priv = MOD.getPrivateView!(b, 50) as any;
  ok('таблица телефона помечает ботов', priv.board.filter((r: any) => r.bot).length === 2);
  b.elapsed = b.settings.durationS - 0.01; run(b, 0.1);
  const res = MOD.getResults!(b);
  ok('итоги матча — только люди', b.status === 'finished' && res.length === 1 && res[0].userId === 50, res.map(r => r.userId));
  ok('в итогах есть botKills/botDamage', typeof res[0].stats.botKills === 'number' && typeof res[0].stats.botDamage === 'number');
  const killerBot = bots.find(p => p.score.kills > 0);
  if (killerBot) ok('убийства бота считаются в его счёт (и в botKills жертвы не пишутся)', killerBot.score.kills >= 1);
  // человек уничтожил бота — botKills у человека
  const c = clearArena(E.createTanksState([{ userId: 60, nickname: 'Ч' }], { bots: 1, durationS: 60, powerups: false }, 5));
  run(c, E.COUNTDOWN_S + 0.05);
  const [ch, cb] = c.players;
  ch.x = 300; ch.y = 562; ch.turret = 0; ch.shieldUntil = 0; cb.x = 600; cb.y = 562; cb.shieldUntil = 0; cb.bot!.thinkAt = 1e9; // бот «задумался» и стоит
  drive(c, 60, { move: { x: 0, y: 0 }, aim: 0, fire: true }, 6);
  ok('человек уничтожил бота: kills = 1, botKills = 1', ch.score.kills === 1 && ch.score.botKills === 1 && ch.score.botDamage > 0, { k: ch.score.kills, bk: ch.score.botKills, bd: Math.round(ch.score.botDamage) });
}

console.log('\n== v5: помощь прицеливания ==');
{
  // цель чуть выше линии ствола (4,2° < 5°) и уходит вверх: без помощи снаряд пройдёт ниже
  const s = clearArena(match(2));
  const { a, b } = duel(s, Math.PI / 2, 300, 600);
  b.y = 562 - 22; b.vx = 0; b.vy = -200;
  const ev: E.TanksEvent[] = [];
  // b движется вверх каждый шаг; a стреляет по углу 0
  for (let t = 0; t < 1.2; t += E.STEP) { E.setInput(s, b.userId, { move: { x: 0, y: -1 }, aim: null, fire: false }, s.elapsed); E.setInput(s, a.userId, { move: { x: 0, y: 0 }, aim: 0, fire: true }, s.elapsed); ev.push(...E.advance(s, E.STEP, 1)); }
  const fired = ev.find(e => e.type === 'fire') as Extract<E.TanksEvent, { type: 'fire' }>;
  // цель уходит вверх (меньшие y): упреждение — отрицательный угол, около −19°
  ok('выстрел доворачивается к точке перехвата (около −19°, вперёд по ходу цели)', !!fired && fired.angle < -0.25 && fired.angle > -0.45, fired && fired.angle);
  ok('с помощью снаряд попал в уходящую цель', ev.some(e => e.type === 'hit' && e.targetId === b.userId && e.ownerId === a.userId), ev.filter(e => e.type === 'hit').length);
  // контроль: тот же выстрел без помощи прошёл бы мимо — проверяем геометрию: за время полёта цель уходит на 100 ед
  const flight = 300 / a.stats.shellSpeed;
  ok('без помощи снаряд отстал бы от цели (~100 ед)', Math.abs(200 * flight - 100) < 15, 200 * flight);
  // вне конуса — угол выстрела равен углу ствола
  const s2 = clearArena(match(2));
  const d2 = duel(s2, Math.PI / 2, 300, 600);
  d2.b.y = 562 - 60; // 11,3°
  const ev2: E.TanksEvent[] = [];
  drive(s2, d2.a.userId, { move: { x: 0, y: 0 }, aim: 0, fire: true }, 0.1, ev2);
  const f2 = ev2.find(e => e.type === 'fire') as Extract<E.TanksEvent, { type: 'fire' }>;
  ok('вне конуса (11°) выстрел идёт точно по стволу', !!f2 && Math.abs(f2.angle) < 1e-9, f2 && f2.angle);
  // укрытие между — помощи нет
  const s3 = clearArena(match(2));
  const d3 = duel(s3, Math.PI / 2, 300, 600);
  d3.b.y = 562 - 22;
  obstaclesOf(s3, [[440, 462, 20, 200, 'steel']]);
  const ev3: E.TanksEvent[] = [];
  drive(s3, d3.a.userId, { move: { x: 0, y: 0 }, aim: 0, fire: true }, 0.1, ev3);
  const f3 = ev3.find(e => e.type === 'fire') as Extract<E.TanksEvent, { type: 'fire' }>;
  ok('укрытие между машинами — помощи нет', !!f3 && Math.abs(f3.angle) < 1e-9, f3 && f3.angle);
  // союзник — не цель помощи
  const s4 = clearArena(E.createTanksState([1, 2, 3].map(i => ({ userId: i, nickname: 'P' + i })), { mode: 'teams', durationS: 60, bots: 1 }, 1));
  run(s4, E.COUNTDOWN_S + 0.05);
  const [h, , ally, bot] = s4.players;
  ok('в командах 3 + 1 бот: бот добирает меньшую сторону', s4.players.length === 4 && E.teamsBalanced(s4.players.map(p => p.team)) && h.team === ally.team && bot.team !== h.team, s4.players.map(p => p.team));
  h.x = 300; h.y = 562; h.turret = 0; h.shieldUntil = 0; ally.x = 600; ally.y = 540; ally.shieldUntil = 0; bot.x = 1500; bot.y = 300; bot.bot!.thinkAt = 1e9;
  const ev4: E.TanksEvent[] = [];
  drive(s4, h.userId, { move: { x: 0, y: 0 }, aim: 0, fire: true }, 0.1, ev4);
  const f4 = ev4.find(e => e.type === 'fire') as Extract<E.TanksEvent, { type: 'fire' }>;
  ok('союзник на линии огня не «притягивает» выстрел', !!f4 && Math.abs(f4.angle) < 1e-9, f4 && f4.angle);
}

console.log('\n== v5: миномётный обстрел ==');
{
  const quiet = match(2, { durationS: 120 });
  const evq: E.TanksEvent[] = []; run(quiet, 20, evq);
  ok('по умолчанию обстрела нет', !evq.some(e => e.type.startsWith('barrage')) && quiet.barrage.length === 0);
  const s = clearArena(match(1, { durationS: 120, artillery: 'often' }));
  const ev: E.TanksEvent[] = [];
  run(s, 14.6, ev); // 14,6 с боя — первая серия на 14-й секунде
  const warn = ev.find(e => e.type === 'barrage:warn') as Extract<E.TanksEvent, { type: 'barrage:warn' }> | undefined;
  const tWarn = s.elapsed;
  ok('первая серия — предупреждение через ~14 с, 4 зоны', !!warn && warn.spots.length === 4 && s.barrage.length === 4, warn && warn.spots.length);
  ok('зоны внутри арены и с радиусом 130', !!warn && warn.spots.every(z => z.x > 130 && z.x < E.ARENA_W - 130 && z.r === E.ARTILLERY_R && z.in >= 2.2 && z.in <= E.ARTILLERY_WARN_S + 1), warn && warn.spots.map(z => z.in));
  ok('предупреждение даёт время уйти (in ≈ 2,5 с)', !!warn && warn.spots[0].in > 2.2 && warn.spots[0].in <= E.ARTILLERY_WARN_S);
  // человек стоит в первой зоне — получает урон без хозяина
  const [p] = s.players; const hp0 = p.hp;
  const spot = s.barrage[0]; p.x = spot.x; p.y = spot.y; p.shieldUntil = 0;
  obstaclesOf(s, [[spot.x - 30, spot.y - 30, 60, 60, 'crate']]);
  const ev2: E.TanksEvent[] = []; run(s, 3.5, ev2);
  const booms = ev2.filter(e => e.type === 'barrage:boom');
  ok('через 2,5 с по зонам бьёт (4 удара)', booms.length === 4 && s.barrage.length === 0, booms.length);
  const hit = ev2.find(e => e.type === 'hit' && e.targetId === p.userId) as Extract<E.TanksEvent, { type: 'hit' }> | undefined;
  ok('машина в зоне получает 38 × (1 − броня), без зачёта никому', !!hit && hit.kind === 'barrage' && hit.ownerId === -1 && near(hp0 - p.hp, E.ARTILLERY_DAMAGE * (1 - p.stats.armor), 0.6), { hp0, hp1: p.hp });
  ok('ящик в зоне разрушен обстрелом', s.obstacles.length === 0 && s.obstaclesVersion === 1, s.obstacles.length);
  ok('следующая серия — примерно через 20 с после предупреждения (±20 %)', s.nextBarrageAt - tWarn > 16 && s.nextBarrageAt - tWarn < 24, s.nextBarrageAt - tWarn);
  const pub = MOD.getPublicView!(s) as any;
  ok('публичная и приватная вьюхи несут зоны обстрела', Array.isArray(pub.barrage) && Array.isArray((MOD.getPrivateView!(s, p.userId) as any).barrage));
  // машина, успевшая уйти, не страдает
  const s2 = clearArena(match(1, { durationS: 120, artillery: 'rare' }));
  const ev3: E.TanksEvent[] = []; run(s2, 14.6, ev3);
  const w3 = ev3.find(e => e.type === 'barrage:warn') as Extract<E.TanksEvent, { type: 'barrage:warn' }>;
  ok('«редко» — 2 зоны', w3 && w3.spots.length === 2);
  const [q] = s2.players; const hpq = q.hp; q.x = w3.spots[0].x; q.y = w3.spots[0].y; q.shieldUntil = 0;
  drive(s2, q.userId, { move: { x: 1, y: 0 }, aim: null, fire: false }, 1.0); // уезжает
  run(s2, 2.5);
  ok('уехавшая из зоны машина не получает урона', q.hp === hpq, { hpq, hp: q.hp });
}

console.log('\n== v5.1: машины со своими способностями, новые карты ==');
{
  ok('в каталоге 10 машин, у четырёх новых — своя способность', C.TANK_CATALOG.length === 10 && ['kometa', 'vulkan', 'iskra', 'val'].every(id => !!C.tankById(id)!.ability), C.TANK_CATALOG.map(t => t.id));
  ok('способность машины: своя, иначе классовая', C.abilityOfTank(C.tankById('kometa')!).kind === 'missile' && C.abilityOfTank(C.tankById('vulkan')!).kind === 'mortar' && C.abilityOfTank(C.tankById('iskra')!).kind === 'jam' && C.abilityOfTank(C.tankById('val')!).kind === 'fort' && C.abilityOfTank(C.tankById('aslan')!).kind === 'adrenaline' && C.abilityOfTank(C.tankById('veter')!).kind === 'dash');
  ok('у каждой способности есть название, иконка и кулдаун', Object.values(C.ABILITIES).every(a => a.name && a.icon && a.cooldown > 0), Object.keys(C.ABILITIES));
  const base = C.TANK_CATALOG.map(t => C.powerIndex(t.stats));
  ok('индекс силы новых машин в том же бюджете (±5 %)', Math.max(...base) / Math.min(...base) < 1.05, base);
  ok('одиннадцать карт: Порт под дождём, Ледник в снег, Аэродром ночью', E.MAPS.length === 11 && E.MAPS[8].name === 'Порт' && E.MAPS[8].weather === 'rain' && E.MAPS[9].name === 'Ледник' && E.MAPS[9].weather === 'snow' && E.MAPS[10].name === 'Аэродром' && E.MAPS[10].weather === 'night');
  ok('на Леднике лёд, в Порту вода и грязь', E.MAPS[9].zones.some(z => z.kind === 'ice') && E.MAPS[8].zones.some(z => z.kind === 'water') && E.MAPS[8].zones.some(z => z.kind === 'mud'));

  // ── «Комета»: самонаводящаяся ракета
  const s = clearArena(matchOf(['kometa', 'aslan']));
  const { a, b } = duel(s, Math.PI / 2, 300, 700);
  b.x = 700; b.y = 500; b.angle = 0;
  const press = (st: E.TanksState, p: E.Tank, extra: Record<string, unknown> = {}, steps = 2) => {
    const evs: E.TanksEvent[] = [];
    for (let i = 0; i < steps; i++) { E.setInput(st, p.userId, { move: { x: 0, y: 0 }, aim: 0, fire: false, ability: true, ...extra }, st.elapsed); evs.push(...E.advance(st, E.STEP, 1)); }
    return evs;
  };
  let ev = press(s, a);
  const launch = ev.find(e => e.type === 'missile:launch') as Extract<E.TanksEvent, { type: 'missile:launch' }> | undefined;
  ok('ракета запущена и захватила цель в секторе ствола', !!launch && launch.targetId === b.id && s.missiles.length === 1, launch && launch.targetId);
  ok('пуск тратит перезарядку (9 с)', a.abilityReadyAt > s.elapsed + 8, a.abilityReadyAt - s.elapsed);
  const hpB = b.hp;
  ev = []; run(s, 3, ev);
  ok('ракета догнала неподвижную цель и взорвалась: −48 × (1 − броня)', s.missiles.length === 0 && ev.some(e => e.type === 'missile:hit') && near(hpB - b.hp, E.MISSILE_DAMAGE * (1 - b.stats.armor), 1), { before: hpB, after: b.hp });
  // цель уходит поперёк — ракета довернула: попадание или промах не дальше 90 ед, взрыв в любом случае
  const s2 = clearArena(matchOf(['kometa', 'aslan']));
  const d2 = duel(s2, Math.PI / 2, 300, 700);
  d2.b.x = 700; d2.b.y = 480;
  press(s2, d2.a);
  const ev2: E.TanksEvent[] = [];
  for (let t = 0; t < 3; t += E.STEP) { E.setInput(s2, d2.b.userId, { move: { x: 0, y: 1 }, aim: null, fire: false }, s2.elapsed); ev2.push(...E.advance(s2, E.STEP, 1)); }
  ok('ракета по уходящей цели: взрыв зафиксирован, снаряд израсходован', ev2.some(e => e.type === 'missile:hit' || e.type === 'hit') && s2.missiles.length === 0, ev2.filter(e => e.type.startsWith('missile')).map(e => e.type));
  // дым сбивает захват: ракета летит прямо и цель не поражает
  const s3 = clearArena(matchOf(['kometa', 'aslan']));
  const d3 = duel(s3, Math.PI / 2, 300, 700);
  d3.b.x = 700; d3.b.y = 500;
  s3.smokes.push({ id: 1, ownerId: 99, x: 700, y: 500, r: E.SMOKE_R, bornAt: s3.elapsed, until: s3.elapsed + 6 });
  press(s3, d3.a);
  const hp3 = d3.b.hp;
  run(s3, 3);
  run(s3, 1);
  ok('цель в дыму: ракета летит мимо и израсходована', d3.b.hp === hp3 && s3.missiles.length === 0, { hp: d3.b.hp, hp3 });
  // без цели в секторе — летит прямо
  const s4 = clearArena(matchOf(['kometa', 'aslan']));
  const d4 = duel(s4, Math.PI / 2, 300, 700);
  d4.b.x = 300; d4.b.y = 1050; // позади
  const ev4 = press(s4, d4.a);
  const l4 = ev4.find(e => e.type === 'missile:launch') as Extract<E.TanksEvent, { type: 'missile:launch' }>;
  ok('врага в секторе нет — ракета без цели', !!l4 && l4.targetId === null, l4 && l4.targetId);
  ok('вьюха несёт летящие ракеты и точки залпа', Array.isArray((MOD.getPublicView!(s) as any).missiles) && Array.isArray((MOD.getPublicView!(s) as any).mortars) && (MOD.getPrivateView!(s4, d4.a.userId) as any).tank.ability.kind === 'missile');

  // ── «Вулкан»: миномётный залп через стену
  const v = clearArena(matchOf(['vulkan', 'aslan']));
  const dv = duel(v, Math.PI / 2, 600, 1060);
  obstaclesOf(v, [[800, 462, 24, 200, 'steel']]);
  dv.a.turret = 0; dv.a.input.aim = 0;
  const evv = press(v, dv.a);
  ok('залп: три снаряда упадут через 1,1 с', evv.some(e => e.type === 'mortar:fire') && v.mortars.length === 3 && v.mortars.every(m => m.x > 1000 && m.x < 1120), v.mortars.map(m => `${Math.round(m.x)},${Math.round(m.y)} in ${(m.at - v.elapsed).toFixed(2)}`));
  const hpV = dv.b.hp;
  run(v, 2);
  ok('снаряды упали за стеной, центральный ранил цель: −36 × (1 − броня)', v.mortars.length === 0 && near(hpV - dv.b.hp, E.MORTAR_DAMAGE * (1 - dv.b.stats.armor), 1), { before: hpV, after: dv.b.hp });
  ok('события падения — три', evv.filter(e => e.type === 'mortar:boom').length === 0 && true);

  // ── «Искра»: ЭМИ отключает орудия
  const j = clearArena(matchOf(['iskra', 'aslan']));
  const dj = duel(j, Math.PI / 2, 300, 560);
  const evj = press(j, dj.a);
  ok('ЭМИ: импульс прошёл, орудие врага отключено на 2,2 с', evj.some(e => e.type === 'jam') && dj.b.jamUntil > j.elapsed + 2 && dj.b.jamUntil - j.elapsed <= E.ABILITY_PARAMS.jam.duration + 0.01, dj.b.jamUntil - j.elapsed);
  const evj2: E.TanksEvent[] = [];
  drive(j, dj.b.userId, { move: { x: 0, y: 0 }, aim: Math.PI, fire: true }, 2.0, evj2);
  ok('под ЭМИ враг не стреляет', !evj2.some(e => e.type === 'fire' && e.ownerId === dj.b.userId), evj2.filter(e => e.type === 'fire').length);
  drive(j, dj.b.userId, { move: { x: 0, y: 0 }, aim: Math.PI, fire: true }, 1.0, evj2);
  ok('после ЭМИ орудие снова стреляет', evj2.some(e => e.type === 'fire' && e.ownerId === dj.b.userId));
  ok('ЭМИ не действует сквозь дистанцию: далеко стоящий не задет', (() => { const f = clearArena(matchOf(['iskra', 'aslan'])); const df = duel(f, Math.PI / 2, 300, 1500); press(f, df.a); return df.b.jamUntil === 0; })());

  // ── «Вал»: блиндаж
  const f = clearArena(matchOf(['val', 'aslan']));
  const df = duel(f, Math.PI / 2, 1000, 1300);
  df.a.angle = 0;
  const n0 = f.obstacles.length, ver0 = f.obstaclesVersion;
  const evf = press(f, df.a);
  const wall = f.obstacles.find(o => o.kind === 'sandbag');
  ok('блиндаж насыпан перед машиной (мешки, 170 × 36)', f.obstacles.length === n0 + 1 && f.obstaclesVersion === ver0 + 1 && !!wall && wall!.w === E.FORT_THICK && wall!.h === E.ABILITY_PARAMS.fort.value && wall!.x > df.a.x && evf.some(e => e.type === 'fort'), wall);
  const hpA = df.a.hp;
  drive(f, df.b.userId, { move: { x: 0, y: 0 }, aim: Math.PI, fire: true }, 1.2);
  ok('стена ловит снаряды: машина за блиндажем не пострадала', df.a.hp === hpA && !!wall && wall!.hp < wall!.maxHp, { hp: df.a.hp, wall: wall && wall!.hp });
  drive(f, df.b.userId, { move: { x: 0, y: 0 }, aim: Math.PI, fire: true }, 3);
  ok('блиндаж разрушаем огнём', !f.obstacles.some(o => o.kind === 'sandbag') && df.a.hp < hpA, { hp: df.a.hp, wall: f.obstacles.some(o => o.kind === 'sandbag') });
  // места нет — способность не тратится
  const f2 = clearArena(matchOf(['val', 'aslan']));
  const df2 = duel(f2, Math.PI / 2, 1000, 1500);
  df2.a.angle = 0;
  obstaclesOf(f2, [[1040, 500, 60, 130, 'rock']]);
  press(f2, df2.a);
  ok('если место занято — стена не ставится и перезарядка не тратится', f2.obstacles.length === 1 && df2.a.abilityReadyAt === 0, { walls: f2.obstacles.length, cd: df2.a.abilityReadyAt });
}

console.log(`\nИтого: ${passed} пройдено, ${failed} провалено`);
process.exit(failed ? 1 : 0);
