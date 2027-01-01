// «Танки»: награды за бой (идемпотентность), карьера, авторасчёт наград и MVP, достижения.
// Запуск: pnpm test:tanks-rewards
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = path.join(ROOT, '.test-tmp', 'tanks-rewards');
fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(TMP, { recursive: true });
process.env.DATA_DIR = TMP;
process.env.DB_PATH = path.join(TMP, 'adyge.db');

const { db } = await import('../server/src/db/db.ts');
const { getBalance } = await import('../server/src/economy/wallet.ts');
const { distributeMatchRewards } = await import('../server/src/economy/rewards.ts');
const { ensureDefaultRules, findRule, TANKS_RULES } = await import('../server/src/economy/rules.ts');
const { computeAutoAwards, computeMvpRanking, settleMvp, getAwardConfig, setAwardConfig, DEFAULT_AWARD_CONFIG } = await import('../server/src/awards/index.ts');
const { checkAchievements } = await import('../server/src/achievements/check.ts');
const { evaluateMatchAchievements } = await import('../server/src/achievements/match.ts');
const { ensureAllAchievementsSeed } = await import('../server/src/achievements/seed.ts');
const { ACH_RARITIES } = await import('../server/src/achievements/defs.ts');
const { updateStatsAfterMatch } = await import('../server/src/stats/stats.ts');

let passed = 0, failed = 0;
function ok(name: string, cond: boolean, extra?: unknown) {
  if (cond) { passed++; console.log('  ✓ ' + name); }
  else { failed++; console.log('  ✗ ' + name + (extra !== undefined ? '  ' + JSON.stringify(extra) : '')); }
}
const uid = (nick: string) => Number(db.prepare("INSERT INTO users (nickname, status, created_at) VALUES (?, 'active', ?)").run(nick, Date.now()).lastInsertRowid);
const newMatch = (game: string, rows: Array<{ userId: number; place: number }>): number => {
  const id = Number(db.prepare("INSERT INTO matches (game_module_id, started_at, finished_at) VALUES (?, ?, ?)").run(game, Date.now(), Date.now()).lastInsertRowid);
  for (const r of rows) db.prepare('INSERT INTO match_players (match_id, user_id, place) VALUES (?, ?, ?)').run(id, r.userId, r.place);
  return id;
};
const career = (id: number) => db.prepare('SELECT * FROM tank_career WHERE user_id = ?').get(id) as Record<string, any> | undefined;
const reasons = (r: { breakdown: Array<{ reason: string; amount: number }> }) => Object.fromEntries(r.breakdown.map(b => [b.reason, b.amount]));
/** Сравнение разбивок независимо от порядка ключей */
const same = (a: any, b: any): boolean => JSON.stringify(Object.entries(a || {}).sort()) === JSON.stringify(Object.entries(b || {}).sort());
const txCount = (matchId: number, userId: number) => (db.prepare("SELECT COUNT(*) AS n FROM transactions WHERE source_type = 'match' AND source_id = ? AND user_id = ?").get(matchId, userId) as any).n;
const codes = (list: Array<{ code: string }>) => list.map(x => x.code).sort();
const achRow = (code: string) => db.prepare('SELECT * FROM achievements WHERE code = ?').get(code) as any;

const u1 = uid('tank_r1'), u2 = uid('tank_r2'), u3 = uid('tank_r3'), u4 = uid('tank_r4'), u5 = uid('tank_r5'), u6 = uid('tank_r6');

console.log('== Правила наград ==');
const gameRules = () => db.prepare("SELECT event, amount, active FROM economy_rules WHERE scope = 'game' AND game_module_id = 'tanks' ORDER BY id").all() as any[];
ensureDefaultRules();
ok('15 правил «Танков» уровня игры', gameRules().length === TANKS_RULES.length, gameRules().length);
ok('суммы по умолчанию', TANKS_RULES.every(d => gameRules().some(r => r.event === d.event && r.amount === d.amount)));
ok('findRule: правило уровня игры (user > game > global)', findRule('tanks_kill', 'tanks')?.scope === 'game' && findRule('tanks_kill', 'tanks')?.amount === 6 && findRule('tanks_capture', 'chess') === null);
ensureDefaultRules(); ensureDefaultRules();
ok('сид правил идемпотентен', gameRules().length === TANKS_RULES.length, gameRules().length);
db.prepare("UPDATE economy_rules SET amount = 7 WHERE scope = 'game' AND event = 'tanks_kill'").run();
db.prepare("UPDATE economy_rules SET active = 0 WHERE scope = 'game' AND event = 'tanks_mine_kill'").run();
ensureDefaultRules();
ok('сумма, изменённая админом, не перезаписывается', findRule('tanks_kill', 'tanks')?.amount === 7);
ok('отключённое админом правило не включается обратно', gameRules().filter(r => r.event === 'tanks_mine_kill').length === 1 && gameRules().find(r => r.event === 'tanks_mine_kill').active === 0 && findRule('tanks_mine_kill', 'tanks') === null);
db.prepare("UPDATE economy_rules SET amount = 6 WHERE scope = 'game' AND event = 'tanks_kill'").run();
db.prepare("UPDATE economy_rules SET active = 1 WHERE scope = 'game' AND event = 'tanks_mine_kill'").run();
ok('базовые правила общие: участие 10, победа 50, ничья 25', findRule('match_play', 'tanks')?.amount === 10 && findRule('match_play', 'tanks')?.scope === 'global' && findRule('match_win', 'tanks')?.amount === 50 && findRule('match_draw', 'tanks')?.amount === 25);

console.log('== Сид достижений ==');
ensureAllAchievementsSeed();
const tanksAch = () => db.prepare("SELECT * FROM achievements WHERE condition_game_module_id = 'tanks' ORDER BY id").all() as any[];
const all = tanksAch();
ok('18 достижений «Танков»: 11 накопительных + 7 событийных', all.length === 18 && all.filter(a => a.condition_type === 'match_event').length === 7, all.length);
ok('накопительные видимые, событийные скрытые', all.filter(a => a.hidden === 0).length === 11 && all.filter(a => a.hidden === 1).every(a => a.condition_type === 'match_event' && a.condition_value === 1));
ok('все привязаны к «Танкам» и активны', all.every(a => a.active === 1));
ok('награды — по умолчанию для редкости', all.every(a => {
  const rw = db.prepare("SELECT currency_amount FROM achievement_rewards WHERE achievement_id = ? AND reward_type = 'currency'").get(a.id) as any;
  return rw?.currency_amount === ACH_RARITIES.find(x => x.code === a.rarity)!.defaultReward;
}));
ok('пороги и редкости накопительных', achRow('tanks_first_frag').condition_type === 'tanks_kills' && achRow('tanks_first_frag').condition_value === 1 && achRow('tanks_first_frag').rarity === 'common'
  && achRow('tanks_ten_kills').condition_value === 10 && achRow('tanks_hundred_kills').condition_value === 100 && achRow('tanks_hundred_kills').rarity === 'epic'
  && achRow('tanks_capturer').condition_type === 'tanks_captures' && achRow('tanks_turret_threat').condition_type === 'tanks_turrets' && achRow('tanks_turret_threat').rarity === 'rare'
  && achRow('tanks_ricochet_master').condition_type === 'tanks_ricochet_kills' && achRow('tanks_ricochet_master').rarity === 'epic'
  && achRow('tanks_sapper').condition_type === 'tanks_mine_kills' && achRow('tanks_ram').condition_type === 'tanks_ram_kills' && achRow('tanks_ram').condition_value === 1
  && achRow('tanks_winner').condition_type === 'tanks_wins' && achRow('tanks_veteran').condition_type === 'tanks_matches' && achRow('tanks_veteran').condition_value === 50
  && achRow('tanks_steel_wall').condition_type === 'tanks_best_streak' && achRow('tanks_steel_wall').condition_value === 5 && achRow('tanks_steel_wall').rarity === 'epic');
ok('у событийных есть чекер в MATCH_CHECKERS', ['tanks_five_streak', 'tanks_reflected', 'tanks_first_blood_win', 'tanks_untouchable', 'tanks_turret_lord', 'tanks_avenger', 'tanks_rammer'].every(c => achRow(c)?.condition_type === 'match_event'));
ensureAllAchievementsSeed(); ensureAllAchievementsSeed();
ok('сид идемпотентен (18 достижений, 18 наград)', tanksAch().length === 18 && (db.prepare("SELECT COUNT(*) AS n FROM achievement_rewards r JOIN achievements a ON a.id = r.achievement_id WHERE a.condition_game_module_id = 'tanks'").get() as any).n === 18);
db.prepare('UPDATE achievement_rewards SET currency_amount = 777 WHERE achievement_id = ?').run(achRow('tanks_first_frag').id);
ensureAllAchievementsSeed();
ok('награда, изменённая админом, не перезаписывается', (db.prepare('SELECT currency_amount FROM achievement_rewards WHERE achievement_id = ?').get(achRow('tanks_first_frag').id) as any).currency_amount === 777);
db.prepare('UPDATE achievement_rewards SET currency_amount = 50 WHERE achievement_id = ?').run(achRow('tanks_first_frag').id);
ok('сид аула на месте (10 достижений)', (db.prepare("SELECT COUNT(*) AS n FROM achievements WHERE condition_game_module_id = 'mountain_aul'").get() as any).n === 10);

// ─── Бой 1: четыре игрока, все показатели ───
const stats1 = { kills: 7, deaths: 1, damage: 2350, accuracy: 62, shots: 20, hits: 12, captures: 3, turrets: 2, bestStreak: 5, firstBlood: 1, leaderKills: 2, revenges: 2, ricochetKills: 1, mineKills: 2, ramKills: 2, turretKills: 1, survived: 1, gameMode: 'deathmatch', mode: 'ffa', tank: 'aslan' };
const stats2 = { kills: 5, deaths: 0, damage: 1240, accuracy: 55, shots: 12, hits: 7, captures: 4, turrets: 1, bestStreak: 3, firstBlood: 0, leaderKills: 1, revenges: 1, ricochetKills: 2, mineKills: 1, ramKills: 0, turretKills: 0, survived: 0, gameMode: 'control', mode: 'ffa', tank: 'veter', points: 6 };
const stats3 = { kills: 2, deaths: 3, damage: 480, accuracy: 30, shots: 15, hits: 4, captures: 1, turrets: 0, bestStreak: 2, firstBlood: 0, leaderKills: 0, revenges: 0, ricochetKills: 0, mineKills: 0, ramKills: 0, turretKills: 0, survived: 0, gameMode: 'blitz', mode: 'ffa', tank: 'grom' };
const results1 = [
  { userId: u1, place: 1, score: 7, stats: stats1 },
  { userId: u2, place: 2, score: 5, stats: stats2 },
  { userId: u3, place: 3, score: 2, stats: stats3 },
  // без числовых полей — всё считается нулём
  { userId: u4, place: 4, score: 0, stats: { gameMode: 'duel', mode: 'ffa', tank: 'sokol' } },
];
const m1 = newMatch('tanks', results1);

console.log('== Награды за бой ==');
updateStatsAfterMatch(m1, 'tanks', results1 as any); // как в finishMatch — до наград
const rw1 = distributeMatchRewards(m1, 'tanks', results1 as any);
const byUser = Object.fromEntries(rw1.map(r => [r.userId, r]));
ok('u1 (1-е место): участие 10 + победа 50 + уничтожения 7×6 + урон 23×2 + захваты 3×8 + турели 1×5 + первая кровь 10 + серия 5×5 + лидер 2×10 + месть 2×8 + рикошет 12 + таран 2×12 + мина 2×8 + точность 15 = 315',
  same(reasons(byUser[u1]), { match_play: 10, match_win: 50, tanks_kill: 42, tanks_damage: 46, tanks_capture: 24, tanks_turret_kill: 5, tanks_first_blood: 10, tanks_streak: 25, tanks_leader_kill: 20, tanks_revenge: 16, tanks_ricochet_kill: 12, tanks_ram_kill: 24, tanks_mine_kill: 16, tanks_accuracy: 15 }) && byUser[u1].currency === 315, reasons(byUser[u1]));
ok('u2 (2-е место): без победы, 2-е место 25, серия 3×5, очки Control 6×3 = 219',
  same(reasons(byUser[u2]), { match_play: 10, tanks_kill: 30, tanks_damage: 24, tanks_capture: 32, tanks_place_2: 25, tanks_streak: 15, tanks_leader_kill: 10, tanks_revenge: 8, tanks_ricochet_kill: 24, tanks_mine_kill: 8, tanks_accuracy: 15, tanks_point: 18 }) && byUser[u2].currency === 219, reasons(byUser[u2]));
ok('u3 (3-е место): 3-е место 15, урон 480 → 4×2, серия 2 и точность 30% — без награды = 53',
  same(reasons(byUser[u3]), { match_play: 10, tanks_kill: 12, tanks_damage: 8, tanks_capture: 8, tanks_place_3: 15 }) && byUser[u3].currency === 53, reasons(byUser[u3]));
ok('u4: только участие 10 (недостающие поля = 0)', same(reasons(byUser[u4]), { match_play: 10 }) && byUser[u4].currency === 10, reasons(byUser[u4]));
ok('балансы совпадают с разбивкой', [u1, u2, u3, u4].every(id => getBalance(id) === byUser[id].currency));
ok('каждая причина — одна транзакция', txCount(m1, u1) === 14 && txCount(m1, u2) === 12 && txCount(m1, u4) === 1);
ok('транзакции привязаны к матчу', (db.prepare("SELECT COUNT(*) AS n FROM transactions WHERE reason = 'tanks_kill' AND source_type = 'match' AND source_id = ?").get(m1) as any).n === 3);

console.log('== Идемпотентность ==');
const bal1 = [u1, u2, u3, u4].map(getBalance);
const career1 = [u1, u2, u3, u4].map(career);
const rw1b = distributeMatchRewards(m1, 'tanks', results1 as any);
ok('повторный расчёт того же матча: начислений нет', rw1b.every(r => r.currency === 0 && r.breakdown.length === 0), rw1b.map(r => r.currency));
ok('балансы не изменились', JSON.stringify([u1, u2, u3, u4].map(getBalance)) === JSON.stringify(bal1));
ok('карьера не удвоилась', JSON.stringify([u1, u2, u3, u4].map(career)) === JSON.stringify(career1));
ok('лишних транзакций нет', txCount(m1, u1) === 14);

console.log('== Карьера ==');
const c1 = career(u1)!, c2 = career(u2)!, c4 = career(u4)!;
ok('u1: бой, победа, сумма показателей, лучшая серия', c1.matches === 1 && c1.wins === 1 && c1.kills === 7 && c1.deaths === 1 && c1.damage === 2350 && c1.captures === 3 && c1.turrets_destroyed === 2 && c1.best_streak === 5 && c1.ricochet_kills === 1 && c1.mine_kills === 2 && c1.ram_kills === 2 && c1.points === 0, c1);
ok('u2: без победы, очки и разрушенные турели', c2.matches === 1 && c2.wins === 0 && c2.points === 6 && c2.turrets_destroyed === 1 && c2.captures === 4, c2);
ok('u4: пустая статистика — нули, бой засчитан', c4.matches === 1 && c4.wins === 0 && ['kills', 'deaths', 'damage', 'captures', 'turrets_destroyed', 'best_streak', 'ricochet_kills', 'mine_kills', 'ram_kills', 'points'].every(k => c4[k] === 0), c4);

console.log('== Достижения после боя 1 ==');
const beforeCum = Object.fromEntries([u1, u2, u3, u4].map(id => [id, getBalance(id)]));
const cum = Object.fromEntries([u1, u2, u3, u4].map(id => [id, checkAchievements(id)]));
ok('накопительные: u1 — «Первый фраг», «Таран» и «Стальная стена» (серия 5)', JSON.stringify(codes(cum[u1])) === JSON.stringify(['tanks_first_frag', 'tanks_ram', 'tanks_steel_wall']), codes(cum[u1]));
ok('накопительные: u2 и u3 — «Первый фраг», u4 — ничего', JSON.stringify(codes(cum[u2])) === JSON.stringify(['tanks_first_frag']) && JSON.stringify(codes(cum[u3])) === JSON.stringify(['tanks_first_frag']) && cum[u4].length === 0);
ok('награды по редкости начислены (common 50, rare 150, epic 400)', getBalance(u1) === beforeCum[u1] + 600 && getBalance(u2) === beforeCum[u2] + 50 && getBalance(u4) === beforeCum[u4]);
ok('накопительные выдаются один раз', [u1, u2, u3, u4].every(id => checkAchievements(id).length === 0) && (db.prepare('SELECT COUNT(*) AS n FROM user_achievements WHERE user_id = ?').get(u1) as any).n === 3);

console.log('== Достижения за один бой ==');
// контекст модуля: игроки со статистикой и местом
const ctx1: any = { gameModuleId: 'tanks', players: results1.map(r => ({ userId: r.userId, place: r.place, ...r.stats })) };
const beforeMatch = Object.fromEntries([u1, u2, u3, u4].map(id => [id, getBalance(id)]));
const unlocked = evaluateMatchAchievements('tanks', ctx1, m1);
const byUserUnlocks = (list: typeof unlocked) => Object.fromEntries([u1, u2, u3, u4].map(id => [id, codes(list.filter(x => x.userId === id))]));
const u1Match = ['tanks_avenger', 'tanks_first_blood_win', 'tanks_five_streak', 'tanks_rammer', 'tanks_reflected', 'tanks_turret_lord'];
const u2Match = ['tanks_reflected', 'tanks_turret_lord', 'tanks_untouchable'];
ok('u1: серия 5, рикошет, первая кровь и победа, 3 захвата, 2 мести, 2 тарана (6)', JSON.stringify(byUserUnlocks(unlocked)[u1]) === JSON.stringify(u1Match), byUserUnlocks(unlocked)[u1]);
ok('u2: рикошет, неприкосновенный (5 уничтожений, 0 смертей), 4 захвата (3); u3 и u4 — ничего', JSON.stringify(byUserUnlocks(unlocked)[u2]) === JSON.stringify(u2Match) && byUserUnlocks(unlocked)[u3].length === 0 && byUserUnlocks(unlocked)[u4].length === 0, byUserUnlocks(unlocked)[u2]);
ok('награды по редкости (epic 400, rare 150): u1 +1400, u2 +700', getBalance(u1) === beforeMatch[u1] + 1400 && getBalance(u2) === beforeMatch[u2] + 700, { u1: getBalance(u1) - beforeMatch[u1], u2: getBalance(u2) - beforeMatch[u2] });
ok('в user_achievements записан матч', (db.prepare('SELECT COUNT(*) AS n FROM user_achievements WHERE match_id = ?').get(m1) as any).n === 9);
ok('повторная оценка того же боя — без выдач', evaluateMatchAchievements('tanks', ctx1, m1).length === 0 && getBalance(u1) === beforeMatch[u1] + 1400);
ok('контекст без полей: условий нет', evaluateMatchAchievements('tanks', { gameModuleId: 'tanks', players: [{ userId: u5 }, { userId: u6, kills: 2, deaths: 0 }] }, m1).length === 0 && checkAchievements(u5).length === 0);

console.log('== Награды партии ==');
const beforeAwards = Object.fromEntries([u1, u2].map(id => [id, getBalance(id)]));
const awards = computeAutoAwards('tanks', m1, null, results1 as any, ctx1);
ok('пять номинаций: снайпер и сапёр — u1, мастер рикошетов, крепость и захватчик — u2',
  JSON.stringify(awards.map(a => [a.type, a.userId, a.title, a.prize])) === JSON.stringify([
    ['tanks_sniper', u1, 'Снайпер вечера', 20], ['tanks_sapper', u1, 'Сапёр', 15], ['tanks_ricochet', u2, 'Мастер рикошетов', 20],
    ['tanks_fortress', u2, 'Крепость', 15], ['tanks_capturer', u2, 'Захватчик', 20],
  ]), awards.map(a => [a.type, a.userId, a.prize]));
ok('призы начислены: u1 +35, u2 +55', getBalance(u1) === beforeAwards[u1] + 35 && getBalance(u2) === beforeAwards[u2] + 55);
ok('записаны в match_awards (auto = 1) и в хронику', (db.prepare('SELECT COUNT(*) AS n FROM match_awards WHERE match_id = ? AND auto = 1').get(m1) as any).n === 5 && (db.prepare("SELECT COUNT(*) AS n FROM chronicle_events WHERE type = 'award' AND match_id = ?").get(m1) as any).n === 5);
ok('нет подходящих показателей — наград нет (u4 с 0 смертей без уничтожений не «Крепость»)', computeAutoAwards('tanks', m1, null, [
  { userId: u1, place: 1, stats: { accuracy: 50, shots: 3, mineKills: 1, ricochetKills: 0, kills: 0, deaths: 0, captures: 1 } },
  { userId: u2, place: 2, stats: { accuracy: 49, shots: 30, mineKills: 1, kills: 2, deaths: 1 } },
], ctx1).length === 0);
setAwardConfig({ enabled: false }, null);
ok('награды выключены — пусто', computeAutoAwards('tanks', m1, null, results1 as any, ctx1).length === 0);
setAwardConfig({ enabled: true, sniper: 33 }, null);
ok('конфиг: новые поля читаются и правятся (sniper 33, остальные по умолчанию)', getAwardConfig().sniper === 33 && getAwardConfig().sapper === 15 && getAwardConfig().ricochet === 20 && getAwardConfig().fortress === 15 && getAwardConfig().capturer === 20 && getAwardConfig().enabled === true);
setAwardConfig(DEFAULT_AWARD_CONFIG, null);
ok('другой модуль — без авторсчёта', computeAutoAwards('chess', m1, null, results1 as any, ctx1).length === 0);

console.log('== MVP ==');
const rank = computeMvpRanking('tanks', results1 as any, ctx1);
ok('баллы: u1 68 (21 + 24 + 12 + 4 + 6 + 2 − 1), u2 57 (+6 очков точки), u3 15, u4 0', rank.map(r => [r.userId, r.total]).every((v, i) => JSON.stringify(v) === JSON.stringify([[u1, 68], [u2, 57], [u3, 15], [u4, 0]][i])), rank.map(r => [r.userId, r.total]));
ok('состав частей', JSON.stringify(rank[0].parts.map(p => [p.key, p.label, p.value])) === JSON.stringify([
  ['kills', 'Уничтожения', 21], ['damage', 'Урон', 24], ['captures', 'Захваты', 12], ['turrets', 'Турели', 4],
  ['accuracy', 'Точность', 6], ['points', 'Очки точки', 0], ['level', 'Ступень машины', 0], ['survived', 'Выживаемость', 2], ['deaths', 'Смерти', -1],
]), rank[0].parts);
ok('равенство баллов: больше уничтожений — выше', computeMvpRanking('tanks', [{ userId: u3, place: 1, stats: { kills: 1, deaths: 1 } }, { userId: u4, place: 2, stats: { accuracy: 20 } }], {})[0]?.userId === u3);
const duel = [{ userId: u5, place: 1, stats: { kills: 1 } }, { userId: u6, place: 2 }];
ok('«Танкам» для MVP достаточно двух игроков, «аулу» нужно 4, прочим — пусто', computeMvpRanking('tanks', duel, {}).length === 2
  && settleMvp('tanks', newMatch('tanks', duel), null, duel as any, {})?.userId === u5
  && settleMvp('mountain_aul', newMatch('mountain_aul', duel), null, duel as any, {}) === null
  && computeMvpRanking('chess', results1 as any, {}).length === 0);
const beforeMvp = getBalance(u1);
const mvp = settleMvp('tanks', m1, null, results1 as any, ctx1);
ok('MVP — u1, приз 40', mvp?.userId === u1 && mvp.prize === 40 && getBalance(u1) === beforeMvp + 40);
ok('запись mvp в match_awards и в хронику', (db.prepare("SELECT COUNT(*) AS n FROM match_awards WHERE match_id = ? AND type = 'mvp' AND user_id = ?").get(m1, u1) as any).n === 1 && (db.prepare("SELECT COUNT(*) AS n FROM chronicle_events WHERE type = 'award' AND match_id = ? AND payload_json LIKE '%\"awardType\":\"mvp\"%'").get(m1) as any).n === 1);
ok('повторный расчёт MVP не начисляет дважды', settleMvp('tanks', m1, null, results1 as any, ctx1) === null && getBalance(u1) === beforeMvp + 40);
ok('один игрок — MVP нет', settleMvp('tanks', m1, null, [{ userId: u2, place: 1, stats: stats2 }], ctx1) === null);
ok('без вклада: у всех 0 баллов — MVP нет', settleMvp('tanks', newMatch('tanks', [{ userId: u5, place: 1 }, { userId: u6, place: 2 }]), null, [{ userId: u5, place: 1 }, { userId: u6, place: 2 }] as any, {}) === null);

console.log('== Бои 2 и 3: агрегаты карьеры, места, ничья ==');
// три игрока: 2-е место оплачивается, 3-е — нет (нужно ≥ 4 игроков)
const results2 = [
  { userId: u2, place: 1, stats: { kills: 1, deaths: 0, damage: 120 } },
  { userId: u1, place: 2, stats: { kills: 3, deaths: 2, damage: 950, bestStreak: 3 } },
  { userId: u3, place: 3, stats: { kills: 0, deaths: 1, damage: 30 } },
];
const m2 = newMatch('tanks', results2);
const rw2 = distributeMatchRewards(m2, 'tanks', results2 as any);
ok('3 игрока: 2-е место 25, 3-е место не оплачивается, урон 950 → 9×2', same(reasons(rw2[1]), { match_play: 10, tanks_kill: 18, tanks_damage: 18, tanks_place_2: 25, tanks_streak: 15 }) && rw2[1].currency === 86
  && same(reasons(rw2[0]), { match_play: 10, match_win: 50, tanks_kill: 6, tanks_damage: 2 }) && same(reasons(rw2[2]), { match_play: 10 }), rw2.map(reasons));
const c1b = career(u1)!, c2b = career(u2)!;
ok('карьера суммируется, лучшая серия — максимум, 2-е место не победа', c1b.matches === 2 && c1b.wins === 1 && c1b.kills === 10 && c1b.deaths === 3 && c1b.damage === 3300 && c1b.best_streak === 5 && c2b.matches === 2 && c2b.wins === 1, { c1b, c2b });
ok('накопительное «Десяток» — после 10-го уничтожения', JSON.stringify(codes(checkAchievements(u1))) === JSON.stringify(['tanks_ten_kills']), codes(checkAchievements(u1)));
ok('«Победитель» (5 побед) ещё не выдан', checkAchievements(u2).length === 0);
// дуэль с ничьёй: участие + ничья, без победы и призовых мест; личное правило игрока важнее игрового
db.prepare("INSERT INTO economy_rules (scope, game_module_id, user_id, event, amount, active, created_at) VALUES ('user', NULL, ?, 'tanks_kill', 9, 1, ?)").run(u3, Date.now());
const results3 = [
  { userId: u4, place: 1, draw: true, stats: { kills: 1, deaths: 1, damage: 200, firstBlood: 1 } },
  { userId: u3, place: 1, draw: true, stats: { kills: 2, deaths: 0, damage: 150 } },
];
const m3 = newMatch('tanks', results3);
const rw3 = distributeMatchRewards(m3, 'tanks', results3 as any);
ok('ничья: участие 10 + ничья 25, без победы и мест', same(reasons(rw3[0]), { match_play: 10, match_draw: 25, tanks_kill: 6, tanks_damage: 4, tanks_first_blood: 10 }) && rw3[0].currency === 55
  && same(reasons(rw3[1]), { match_play: 10, match_draw: 25, tanks_kill: 18, tanks_damage: 2 }) && rw3[1].currency === 55, rw3.map(reasons));
const c3 = career(u3)!, c4b = career(u4)!;
ok('ничья в карьере: бой без победы', c3.matches === 3 && c3.wins === 0 && c4b.matches === 2 && c4b.wins === 0 && c4b.kills === 1, { c3, c4b });
ok('личное правило игрока (9 за уничтожение) важнее игрового (6)', findRule('tanks_kill', 'tanks', u3)?.amount === 9 && findRule('tanks_kill', 'tanks', u4)?.amount === 6);
ok('«Первый фраг» — u4 после первого уничтожения', JSON.stringify(codes(checkAchievements(u4))) === JSON.stringify(['tanks_first_frag']));

console.log('== Пороги накопительных ==');
db.prepare('UPDATE tank_career SET matches = 50, wins = 5, kills = 100, damage = 123456, captures = 10, turrets_destroyed = 10, best_streak = 5, ricochet_kills = 5, mine_kills = 5, ram_kills = 1 WHERE user_id = ?').run(u3);
const beforeThresholds = getBalance(u3);
const many = checkAchievements(u3);
ok('все 10 оставшихся накопительных выполнены', JSON.stringify(codes(many)) === JSON.stringify(['tanks_capturer', 'tanks_hundred_kills', 'tanks_ricochet_master', 'tanks_ram', 'tanks_sapper', 'tanks_steel_wall', 'tanks_ten_kills', 'tanks_turret_threat', 'tanks_veteran', 'tanks_winner'].sort()), codes(many));
ok('сумма наград по редкостям 2150', getBalance(u3) === beforeThresholds + 2150 && checkAchievements(u3).length === 0, getBalance(u3) - beforeThresholds);
ok('прежние условия не тронуты (matches_played по profile_stats)', (() => {
  db.prepare("INSERT INTO achievements (code, name, condition_type, condition_value, condition_game_module_id, active, created_at) VALUES ('test_tanks_profile_matches', 'Тест', 'matches_played', 1, 'tanks', 1, ?)").run(Date.now());
  return JSON.stringify(codes(checkAchievements(u1))) === JSON.stringify(['test_tanks_profile_matches']);
})());

console.log('== Другой модуль ==');
const resultsChess = [{ userId: u5, place: 1 }, { userId: u6, place: 2 }];
const mc = newMatch('chess', resultsChess);
const rwc = distributeMatchRewards(mc, 'chess', resultsChess as any);
ok('шахматы: только участие и победа, карьера «Танков» не заводится', same(reasons(rwc[0]), { match_play: 10, match_win: 50 }) && same(reasons(rwc[1]), { match_play: 10 }) && career(u5) === undefined && career(u6) === undefined);

console.log(`\nИтого: ${passed} пройдено, ${failed} провалено`);
process.exit(failed ? 1 : 0);
