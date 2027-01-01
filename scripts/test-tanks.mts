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

console.log('== Создание матча и отсчёт ==');
{
  const s = E.createTanksState([1, 2, 3, 4].map(i => ({ userId: i, nickname: 'P' + i })), {}, 7);
  ok('статус — отсчёт', s.status === 'countdown' && s.countdownLeft === E.COUNTDOWN_S);
  ok('4 игрока на разных точках', new Set(s.players.map(p => `${p.x},${p.y}`)).size === 4);
  ok('всем «Аслан» без гаража', s.players.every(p => p.tankId === 'aslan'));
  ok('арена 1600×900 и карта', s.arena.w === 1600 && s.arena.h === 900 && s.obstacles.length > 0 && typeof s.map.name === 'string');
  const ev: E.TanksEvent[] = [];
  run(s, 1.05, ev);
  ok('отсчёт «2»', ev.some(e => e.type === 'countdown' && e.n === 2));
  run(s, 1.1, ev);
  ok('отсчёт «1»', ev.some(e => e.type === 'countdown' && e.n === 1));
  run(s, 1.1, ev);
  ok('бой начался', s.status === 'playing' && ev.some(e => e.type === 'start'));
  ok('защита на старте', s.players.every(p => p.shieldUntil >= E.SPAWN_PROTECT_S));
  const s2 = E.createTanksState([{ userId: 1, nickname: 'a' }], { mapId: 7 }, 1);
  ok('номер карты зациклен', s2.map.id === 7 % E.MAP_COUNT);
  const s3 = E.createTanksState([{ userId: 1, nickname: 'a' }], { durationS: 5, mode: 'xxx', upgrades: 'zzz' }, 1);
  ok('настройки ограничены', s3.settings.durationS === 30 && s3.settings.mode === 'ffa' && s3.settings.upgrades === 'full');
}

console.log('== Карты: точки возрождения безопасны ==')
{
  const R = 48 + 6; // самый крупный танк + запас
  const dist = (x: number, y: number, o: any) => Math.hypot(x - Math.max(o.x, Math.min(x, o.x + o.w)), y - Math.max(o.y, Math.min(y, o.y + o.h)));
  for (const m of E.MAPS) {
    const pts = [...E.SPAWN_POINTS, ...E.TEAM_SPAWNS.red, ...E.TEAM_SPAWNS.blue];
    const bad = pts.filter(p => Math.min(...m.obstacles.map(o => dist(p.x, p.y, o))) < R || Math.min(p.x, p.y, E.ARENA_W - p.x, E.ARENA_H - p.y) < R);
    ok(`${m.name}: все точки возрождения свободны`, bad.length === 0, bad);
    const sym = m.obstacles.every(o => m.obstacles.some(q => Math.abs(q.x - (E.ARENA_W - o.x - o.w)) < 1 && Math.abs(q.y - (E.ARENA_H - o.y - o.h)) < 1));
    ok(`${m.name}: препятствия симметричны — никому не выгоднее`, sym);
    ok(`${m.name}: в пределах арены`, m.obstacles.every(o => o.x >= 0 && o.y >= 0 && o.x + o.w <= E.ARENA_W && o.y + o.h <= E.ARENA_H));
  }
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
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (free(c, r) && Math.hypot(c - (cols - 1) / 2, r - (rows - 1) / 2) < 8) { q.push([c, r]); seen.add(c + ',' + r); }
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
}

console.log('== Движение и стены ==');
{
  const s = match();
  const [a] = s.players;
  const x0 = a.x;
  drive(s, a.userId, { move: { x: 1, y: 0 }, aim: null, fire: false }, 1);
  ok('скорость «Аслана» 170 ед/с', near(a.x - x0, 170, 3), a.x - x0);
  ok('корпус повернулся вправо', near(a.angle, 0, 0.01));
  drive(s, a.userId, { move: { x: 1, y: 0 } }, 12);
  ok('стена справа останавливает', a.x <= E.ARENA_W - a.stats.radius + 0.01 && a.x > E.ARENA_W - a.stats.radius - 2, a.x);
  const x1 = a.x;
  drive(s, a.userId, { move: { x: -5, y: 0 } }, 1);
  ok('вектор длиннее 1 обрезан — скорость та же', near(x1 - a.x, 170, 3), x1 - a.x);
  // препятствие: карта 0, блок 300..440 × 250..310
  a.x = 250; a.y = 280;
  drive(s, a.userId, { move: { x: 1, y: 0 } }, 2);
  const o = s.obstacles[0];
  const cx = Math.max(o.x, Math.min(a.x, o.x + o.w));
  ok('танк не заезжает в препятствие', Math.hypot(a.x - cx, a.y - 280) >= a.stats.radius - 0.01, a.x);
  ok('и остался слева от него', a.x <= o.x - a.stats.radius + 0.01);
}

console.log('== Ввод: очистка и честность ==');
{
  const z = E.sanitizeInput(null);
  ok('мусор → нулевой вход', z.move.x === 0 && z.move.y === 0 && z.aim === null && z.fire === false);
  const n = E.sanitizeInput({ move: { x: NaN, y: Infinity }, aim: NaN, fire: 'yes' });
  ok('NaN/Infinity → 0, fire только true', n.move.x === 0 && n.move.y === 0 && n.aim === null && n.fire === false);
  const c = E.sanitizeInput({ move: { x: 3, y: 4 }, aim: '1.2' });
  ok('вектор (3,4) → единичный', near(Math.hypot(c.move.x, c.move.y), 1) && c.aim === null);
  ok('строки-числа не принимаются как угол', E.sanitizeInput({ aim: 1.2 }).aim === 1.2);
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
  const s = match();
  const [a] = s.players;
  const ev: E.TanksEvent[] = [];
  drive(s, a.userId, { move: { x: 0, y: 0 }, aim: Math.PI / 2, fire: true }, 0.1, ev);
  ok('выстрел', ev.filter(e => e.type === 'fire').length === 1 && s.shells.length === 1);
  drive(s, a.userId, { move: { x: 0, y: 0 }, aim: Math.PI / 2, fire: true }, 0.5, ev);
  ok('перезарядка 1.1 с: второй выстрел не сразу', ev.filter(e => e.type === 'fire').length === 1);
  drive(s, a.userId, { move: { x: 0, y: 0 }, aim: Math.PI / 2, fire: true }, 0.7, ev);
  ok('после перезарядки — второй', ev.filter(e => e.type === 'fire').length === 2);
  ok('башня поворачивается постепенно (не мгновенно)', s.players[0].turret > 0 && s.players[0].turret < Math.PI / 2 + 0.01);
  ok('выстрел снимает защиту', s.players[0].shieldUntil === 0);
  ok('счётчик выстрелов', s.players[0].score.shots === 2);
}

console.log('== Попадание, броня, урон ==');
{
  const s = match(2, { mapId: 1 });
  const [a, b] = s.players;
  a.x = 300; a.y = 300; a.turret = 0; a.shieldUntil = 0;
  b.x = 600; b.y = 300; b.turret = Math.PI; b.shieldUntil = 0;
  const hp0 = b.hp;
  const ev = drive(s, a.userId, { move: { x: 0, y: 0 }, aim: 0, fire: true }, 0.8);
  const hit = ev.find(e => e.type === 'hit');
  ok('событие попадания', !!hit);
  ok('урон с учётом брони 15 %: 26 → 22.1', near(b.hp, hp0 - 26 * 0.85, 0.01) && hit && near(hit.damage, 22.1, 0.05), b.hp);
  ok('урон записан стрелявшему', near(a.score.damage, 26 * 0.85, 0.01) && a.score.hits === 1);
  ok('снаряд исчез', s.shells.length === 0 && ev.some(e => e.type === 'shellLost'));
  const sF = match(2, { mapId: 1 });
  const [aF, bF] = sF.players;
  aF.x = 300; aF.y = 300; aF.turret = 0; aF.shieldUntil = 0; bF.x = 600; bF.y = 300; bF.shieldUntil = 0;
  const evF = drive(sF, aF.userId, { move: { x: 0, y: 0 }, aim: 0, fire: true }, 0.5);
  ok('мигание при попадании', evF.some(e => e.type === 'hit') && bF.flash > 0 && bF.flash <= 0.18, bF.flash);
  // защита при возрождении
  const s2 = match(2, { mapId: 1 });
  const [a2, b2] = s2.players;
  a2.x = 300; a2.y = 300; a2.turret = 0; a2.shieldUntil = 0;
  b2.x = 600; b2.y = 300; b2.shieldUntil = 100;
  drive(s2, a2.userId, { move: { x: 0, y: 0 }, aim: 0, fire: true }, 0.8);
  ok('под щитом урон не проходит', b2.hp === b2.stats.hp && b2.alive);
  // препятствие съедает снаряд
  const s3 = match(2, { mapId: 1 });
  const [a3, b3] = s3.players;
  a3.x = 300; a3.y = 450; a3.turret = 0; a3.shieldUntil = 0; b3.x = 1300; b3.y = 450; b3.shieldUntil = 0;
  const ev3 = drive(s3, a3.userId, { move: { x: 0, y: 0 }, aim: 0, fire: true }, 1.5);
  ok('стена между танками блокирует снаряд', b3.hp === b3.stats.hp && !ev3.some(e => e.type === 'hit'));
}

console.log('== Убийство, возрождение, лента ==');
{
  const s = match(2, { mapId: 1 });
  const [a, b] = s.players;
  a.x = 300; a.y = 300; a.turret = 0; a.shieldUntil = 0;
  b.x = 600; b.y = 300; b.shieldUntil = 0; b.hp = 10;
  const ev = drive(s, a.userId, { move: { x: 0, y: 0 }, aim: 0, fire: true }, 0.8);
  const kill = ev.find(e => e.type === 'kill');
  ok('событие убийства', !!kill && kill.killerId === a.userId && kill.victimId === b.userId);
  ok('жертва мертва, возрождение через 3 с', !b.alive && near(b.respawnAt - s.elapsed, E.RESPAWN_S - (s.elapsed - (b.respawnAt - E.RESPAWN_S)), 0.01) && near(b.respawnAt, s.elapsed + E.RESPAWN_S - 0.3, 0.31));
  ok('счёт: убийство и смерть', a.score.kills === 1 && b.score.deaths === 1);
  ok('лента убийств', s.killFeed.length === 1 && s.killFeed[0].killerName === a.nickname && s.killFeed[0].victimName === b.nickname);
  ok('урон не выше оставшегося HP (без перебора)', near(a.score.damage, 10, 0.01));
  const ev2 = run(s, 3.2);
  ok('возродился с полным HP и щитом', b.alive && b.hp === b.stats.hp && b.shieldUntil > s.elapsed && ev2.some(e => e.type === 'respawn' && e.userId === b.userId));
  ok('возродился не на месте смерти', Math.hypot(b.x - 600, b.y - 300) > 50);
}

console.log('== Команды ==');
{
  const s = E.createTanksState([1, 2, 3, 4].map(i => ({ userId: i, nickname: 'P' + i })), { mode: 'teams', durationS: 120, mapId: 1 }, 1);
  run(s, E.COUNTDOWN_S + 0.05);
  ok('команды чередуются', s.players.map(p => p.team).join() === 'red,blue,red,blue');
  ok('красные слева, синие справа', s.players.filter(p => p.team === 'red').every(p => p.x < 200) && s.players.filter(p => p.team === 'blue').every(p => p.x > 1400));
  ok('красные смотрят вправо, синие влево', s.players.every(p => near(p.turret, p.team === 'red' ? 0 : Math.PI, 0.01)));
  const [r1, b1] = s.players;
  r1.x = 300; r1.y = 300; r1.turret = 0; r1.shieldUntil = 0;
  const mate = s.players[2]; mate.x = 600; mate.y = 300; mate.shieldUntil = 0;
  drive(s, r1.userId, { move: { x: 0, y: 0 }, aim: 0, fire: true }, 0.8);
  ok('союзника не задевает (friendly fire выкл)', mate.hp === mate.stats.hp);
  mate.x = 600; mate.y = 600;
  b1.x = 900; b1.y = 300; b1.shieldUntil = 0;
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

console.log('== Каждый за собой: места ==')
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
}

console.log('== Бонусы ==');
{
  const s = match(1, { mapId: 2 });
  const [a] = s.players;
  const ev = run(s, E.POWERUP_INTERVAL_S + 0.2);
  ok('бонус появляется через 12 с', s.powerups.length === 1 && ev.some(e => e.type === 'powerup:spawn'));
  ok('не в препятствии и не на танке', s.powerups.every(pu => s.obstacles.every(o => Math.hypot(pu.x - Math.max(o.x, Math.min(pu.x, o.x + o.w)), pu.y - Math.max(o.y, Math.min(pu.y, o.y + o.h))) >= E.POWERUP_RADIUS)));
  run(s, E.POWERUP_INTERVAL_S * 5);
  ok('не больше трёх на поле', s.powerups.length === E.MAX_POWERUPS);
  a.hp = 40;
  const pu = s.powerups.find(q => q.kind === 'repair') || s.powerups[0]; a.x = pu.x; a.y = pu.y; a.shieldUntil = 0;
  const before = s.powerups.length;
  const ev2 = drive(s, a.userId, { move: { x: 0, y: 0 } }, 0.2);
  ok('подбор бонуса', !s.powerups.some(q => q.id === pu.id) && ev2.some(e => e.type === 'powerup:pick' && e.userId === a.userId), { before, after: s.powerups.length, ev2 });
  ok('аптечка лечит на 35 % (или ускорение, если бонус другой)', ev2.some(e => e.type === 'powerup:pick' && (e.kind === 'repair' ? a.hp === 40 + a.stats.hp * E.REPAIR_FRACTION || a.hp === a.stats.hp : a.boostUntil > s.elapsed)));
  const s2 = match(1, { powerups: false });
  run(s2, 40);
  ok('бонусы можно выключить', s2.powerups.length === 0);
}

console.log('== Конец боя и детерминизм ==');
{
  const s = E.createTanksState([1, 2].map(i => ({ userId: i, nickname: 'P' + i })), { durationS: 30 }, 3);
  run(s, E.COUNTDOWN_S + 0.05);
  const ev = run(s, 31);
  ok('бой закончен по времени', s.status === 'finished' && ev.some(e => e.type === 'finish') && s.result?.reason === 'time');
  ok('время не уходит в минус', s.timeLeft === 0);
  const snap = JSON.stringify(s);
  run(s, 5);
  ok('после конца ничего не меняется', JSON.stringify(s) === snap && E.isFinished(s));
  const mk = () => {
    const st = E.createTanksState([1, 2].map(i => ({ userId: i, nickname: 'P' + i })), { durationS: 60 }, 42);
    run(st, E.COUNTDOWN_S + 0.05);
    return st;
  };
  const s1 = mk(), s2 = mk();
  for (let k = 0; k < 200; k++) {
    const inp = { move: { x: Math.sin(k / 7), y: Math.cos(k / 5) }, aim: k / 10, fire: k % 9 === 0 };
    E.setInput(s1, 1, inp, s1.elapsed); E.setInput(s2, 1, inp, s2.elapsed);
    E.advance(s1, E.STEP, 1); E.advance(s2, E.STEP, 1);
  }
  ok('один seed + те же входы = одинаковый матч', JSON.stringify(s1) === JSON.stringify(s2));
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
  ok('стартер бесплатный, остальные платные', C.tankById('aslan')!.price === 0 && C.TANK_CATALOG.filter(t => t.price > 0).length === 5);
  ok('уникальные id', new Set(C.TANK_CATALOG.map(t => t.id)).size === C.TANK_CATALOG.length);
  ok('дальность и DPS считаются', near(C.range(def.stats), 560 * 1.3) && near(C.dps(def.stats), 26 / 1.1));
}
console.log(`\nИтого: ${passed} пройдено, ${failed} провалено`);
process.exit(failed ? 1 : 0);
