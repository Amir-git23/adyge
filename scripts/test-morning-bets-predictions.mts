/**
 * Тесты нового поведения:
 *  1. Кинематографичное утро: ночная жертва скрыта до «тёмного субтитра»,
 *     затем раскрывается всем одновременно (morning_reveal).
 *  2. Прогнозы ролей: коэффициенты по дню/концовке.
 *  3. Ставки лобби: resolveBetsConfig (проценты).
 *  4. Настройки ставок в public/private view.
 * Запуск: server/node_modules/.bin/tsx ../scripts/test-morning-bets-predictions.mts
 */
import assert from 'node:assert';
import * as aulMod from '../games/mountain_aul/index.ts';
const game: any = (aulMod as any).default?.default ?? (aulMod as any).default ?? aulMod;

let passed = 0, failed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void | Promise<void>) {
  return Promise.resolve().then(fn)
    .then(() => { passed++; console.log('  OK ' + name); })
    .catch((e) => { failed++; failures.push(name + ': ' + e.message); console.log('  FAIL ' + name + ' -> ' + e.message); });
}

function mkPlayers(n: number): any[] {
  return Array.from({ length: n }, (_, i) => ({ userId: i + 1, nickname: 'Горец' + (i + 1), avatarItemId: null }));
}
function rolesOf(state: any, role: string): number[] {
  return Object.entries(state.assignments).filter(([, r]) => r === role).map(([uid]) => Number(uid));
}
function aliveOf(state: any): number[] {
  const dead = new Set(state.deaths.map((d: any) => d.userId));
  return state.players.map((p: any) => p.userId).filter((uid: number) => !dead.has(uid));
}

/** Безопасная цель ночного действия: не сам игрок и не из avoid (если возможно) */
function targetFor(state: any, actorId: number, avoid: number[] = []): number {
  const avoidSet = new Set<number>([actorId, ...avoid]);
  const a = aliveOf(state).find(u => !avoidSet.has(u));
  if (a !== undefined) return a;
  return aliveOf(state).find(u => u !== actorId) || actorId;
}

function runNight(state: any, decide: (role: string, actorId: number) => number) {
  let guard = 0;
  while (state.phase === 'night' && guard++ < 40) {
    const stage = state.nightStageOrder[state.nightStageIndex];
    if (!stage) break;
    const actors = aliveOf(state).filter(uid => state.assignments[uid] === stage);
    const pending = actors.filter(uid => !state.nightActions[stage][uid]);
    if (pending.length === 0) {
      game.onTick(state, state.phaseEndsAt + 1000);
      continue;
    }
    for (const uid of pending) {
      const t = decide(stage, uid);
      game.onAction(state, uid, 'night_action', { targetId: t });
    }
    if (state.phase !== 'night') break;
  }
  return state;
}

function startGame(mafiaCount = 1, morningRevealSeconds = 6) {
  const players = mkPlayers(9);
  const state = game.createState(players, {
    mafiaCount, doctorCount: 1, commissarCount: 1, mistressCount: 1,
    speechesEnabled: false, morningSeconds: 15, morningRevealSeconds,
  });
  for (const p of players) game.onAction(state, p.userId, 'acknowledge');
  return state;
}

/** Провести ночь с убийством victim (лекарь лечит другого) */
function killNight(state: any, victim: number) {
  const mafia = rolesOf(state, 'mafia');
  const doc = rolesOf(state, 'doctor')[0];
  const com = rolesOf(state, 'commissar')[0];
  const mis = rolesOf(state, 'mistress')[0];
  runNight(state, (role, actorId) => {
    if (role === 'mafia') return victim;
    if (role === 'doctor') return targetFor(state, doc, [victim, mafia[0]]);
    if (role === 'commissar') return targetFor(state, com, [victim]);
    return targetFor(state, mis, [victim, mafia[0]]);
  });
}

/** Провести «мирную» ночь: чужаки бьют healedOne, лекарь успевает */
function healNight(state: any, healedOne: number) {
  const mafia = rolesOf(state, 'mafia');
  const doc = rolesOf(state, 'doctor')[0];
  const com = rolesOf(state, 'commissar')[0];
  const mis = rolesOf(state, 'mistress')[0];
  runNight(state, (role, actorId) => {
    if (role === 'mafia') return healedOne;
    if (role === 'doctor') return healedOne;
    if (role === 'commissar') return targetFor(state, com, [healedOne, doc]);
    return targetFor(state, mis, [healedOne, doc]);
  });
}

async function main() {
  console.log('\n== Кинематографичное утро ==');

  await test('ночная жертва скрыта до revealAt (public view)', async () => {
    const state = startGame();
    const mafia = rolesOf(state, 'mafia');
    const doc = rolesOf(state, 'doctor')[0];
    const victim = aliveOf(state).find(u => !mafia.includes(u) && u !== doc)!
      || aliveOf(state).find(u => !mafia.includes(u))!;
    assert.equal(state.phase, 'night');
    killNight(state, victim);
    assert.equal(state.phase, 'morning', 'должно перейти в утро');
    assert.ok(state.morningReveal, 'morningReveal установлен');
    const pub = game.getPublicView(state);
    assert.ok(pub.morningReveal, 'public view содержит morningReveal');
    assert.ok(pub.alive.some((p: any) => p.userId === victim), 'жертва публично ещё «жива»');
    assert.ok(!pub.dead.some((d: any) => d.userId === victim), 'жертвы нет в списке мёртвых');
    const nick = state.players.find((p: any) => p.userId === victim).nickname;
    assert.ok(!pub.phrase.includes(nick), 'имя жертвы не в публичной фразе');
  });

  await test('после revealAt имя раскрывается всем одновременно', async () => {
    const state = startGame();
    const mafia = rolesOf(state, 'mafia');
    const doc = rolesOf(state, 'doctor')[0];
    const victim = aliveOf(state).find(u => !mafia.includes(u) && u !== doc)!
      || aliveOf(state).find(u => !mafia.includes(u))!;
    killNight(state, victim);
    assert.ok(state.morningReveal, 'morningReveal установлен');
    // раскрытие привязано к серверным часам — ждём реального момента revealAt
    const waitMs = state.morningReveal.revealAt - Date.now() + 100;
    if (waitMs > 0) await new Promise(r => setTimeout(r, waitMs));
    const res = game.onTick(state, Date.now());
    assert.ok(res.events.some((e: any) => e.type === 'morning_reveal'), 'событие morning_reveal');
    assert.equal(state.morningReveal, null, 'morningReveal сброшен');
    const pub = game.getPublicView(state);
    const nick = state.players.find((p: any) => p.userId === victim).nickname;
    assert.ok(pub.phrase.includes(nick), 'имя жертвы теперь публично');
    assert.ok(!pub.alive.some((p: any) => p.userId === victim), 'жертва теперь мертва публично');
  });

  await test('мирное утро без убийств не ставит загадку', async () => {
    const state = startGame();
    const mafia = rolesOf(state, 'mafia');
    const doc = rolesOf(state, 'doctor')[0];
    const healedOne = aliveOf(state).find(u => u !== mafia[0])!;
    healNight(state, healedOne);
    assert.equal(state.phase, 'morning');
    assert.equal(state.morningReveal, null, 'загадки нет — все живы');
    const pub = game.getPublicView(state);
    assert.equal(pub.morningReveal, null);
  });

  console.log('\n== Прогнозы ролей ==');

  await test('коэффициент убывает к концовке', async () => {
    const { predictionMultiplier } = await import('../server/src/predictions/index.ts');
    assert.equal(predictionMultiplier(1, 9), 3);
    assert.equal(predictionMultiplier(2, 9), 2);
    assert.equal(predictionMultiplier(3, 9), 1.5);
    assert.equal(predictionMultiplier(4, 9), 1);
    assert.equal(predictionMultiplier(1, 5), 2.1); // мало живых — режем
    assert.equal(predictionMultiplier(1, 3), 1.5); // финал — режем вдвое
  });

  await test('ставки лобби: проценты -> множитель', async () => {
    const { resolveBetsConfig } = await import('../server/src/bets/index.ts');
    const cfg = resolveBetsConfig({ betsEnabled: true, betsMinStake: 5, betsMaxStake: 300, betsPayoutPct: 150 });
    assert.equal(cfg.enabled, true);
    assert.equal(cfg.minStake, 5);
    assert.equal(cfg.maxStake, 300);
    assert.equal(cfg.multiplier, 2.5); // 100% + 150% = 2.5x
    assert.equal(cfg.payoutPct, 150);
    const off = resolveBetsConfig({ betsEnabled: false });
    assert.equal(off.enabled, false);
    const fallback = resolveBetsConfig({});
    assert.ok(fallback.payoutPct === null, 'нет лобби-настроек — глобальный конфиг');
  });

  await test('public view содержит настройки ставок лобби', () => {
    const state = startGame();
    const pub = game.getPublicView(state);
    assert.ok(pub.settings.bets, 'settings.bets есть');
    assert.equal(pub.settings.bets.enabled, true);
    assert.equal(pub.settings.bets.payoutPct, 100);
    const priv = game.getPrivateView(state, state.players[0].userId);
    assert.ok(priv.bets, 'private view содержит bets');
  });

  await test('фраза night_mystery существует и не содержит имён', async () => {
    const { PHRASES } = await import('../games/mountain_aul/phrases.ts');
    assert.ok(Array.isArray(PHRASES.night_mystery) && PHRASES.night_mystery.length >= 5);
    for (const p of PHRASES.night_mystery) assert.ok(!p.includes('{name}'));
  });

  // Серия прогонов: скрытие/раскрытие стабильно при любых ролях
  await test('стабильность: 30 случайных ночей — жертва скрыта, потом раскрыта', async () => {
    for (let iter = 0; iter < 30; iter++) {
      const state = startGame(1, 1); // задержка раскрытия 1с — быстрый прогон
      const mafia = rolesOf(state, 'mafia');
      const doc = rolesOf(state, 'doctor')[0];
      const victim = aliveOf(state).find(u => !mafia.includes(u) && u !== doc)!
        || aliveOf(state).find(u => !mafia.includes(u))!;
      killNight(state, victim);
      assert.ok(state.morningReveal, 'iter ' + iter + ': загадка установлена');
      const pubBefore = game.getPublicView(state);
      assert.ok(!pubBefore.dead.some((d: any) => d.userId === victim), 'iter ' + iter + ': жертва скрыта');
      const waitMs = state.morningReveal.revealAt - Date.now() + 60;
      if (waitMs > 0) await new Promise(r => setTimeout(r, waitMs));
      game.onTick(state, Date.now());
      const pubAfter = game.getPublicView(state);
      assert.ok(!pubAfter.alive.some((p: any) => p.userId === victim), 'iter ' + iter + ': жертва раскрыта');
    }
  });

  console.log(`\nИтог: ${passed} passed, ${failed} failed`);
  if (failures.length) { console.log(failures.join('\n')); process.exit(1); }
}

main().catch(e => { console.error(e); process.exit(1); });
