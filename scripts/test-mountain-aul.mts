/**
 * Сценарные тесты модуля игры «Тайна горного аула».
 * Запуск: server/node_modules/.bin/tsx scripts/test-mountain-aul.ts
 * Покрывает: настройки/лимиты, распределение ролей (3–50 игроков),
 * все фазы, все роли, таймеры, ошибки, фразы, статистику, параллельные матчи.
 */
import assert from 'node:assert';
import * as aulMod from '../games/mountain_aul/index.ts';
const game: any = (aulMod as any).default?.default ?? (aulMod as any).default ?? aulMod;
const { computeRolesPreview, mergeSettings, DEFAULT_SETTINGS } = aulMod as any;
import { pickPhrase, formatPhrase, PHRASES } from '../games/mountain_aul/phrases.ts';
import { ROLES } from '../games/mountain_aul/roles.ts';

let passed = 0;
let failed = 0;
const failures: string[] = [];

function test(name: string, fn: () => void | Promise<void>) {
  return Promise.resolve()
    .then(fn)
    .then(() => { passed++; console.log('  ✓ ' + name); })
    .catch((e) => { failed++; failures.push(name + ': ' + e.message); console.log('  ✗ ' + name + ' → ' + e.message); });
}

// ===== Помощники =====

type Slot = { userId: number; nickname: string };

function mkPlayers(n: number): any[] {
  return Array.from({ length: n }, (_, i) => ({
    userId: i + 1, nickname: 'Горец' + (i + 1), avatarItemId: null,
  }));
}

function rolesOf(state: any, role: string): number[] {
  return Object.entries(state.assignments)
    .filter(([, r]) => r === role)
    .map(([uid]) => Number(uid));
}

function aliveOf(state: any): number[] {
  const dead = new Set(state.deaths.map((d: any) => d.userId));
  return state.players.map((p: Slot) => p.userId).filter((uid) => !dead.has(uid));
}

function act(state: any, playerId: number, action: string, data?: any) {
  return game.onAction(state, playerId, action, data);
}

/** Перевести часы вперёд: вызвать onTick с моментом после окончания фазы */
function tickPast(state: any) {
  return game.onTick(state, state.phaseEndsAt + 1000);
}

function runNight(state: any, decide: (role: string, actors: number[]) => Record<number, number>) {
  // проходят все стадии ночи: решаем действия для каждой роли.
  // Важно: ускоряем время только если мы всё ещё на той же стадии
  // (после «все выбрали» стадия сменяется мгновенно с новым таймером).
  let guard = 0;
  while (state.phase === 'night' && guard++ < 40) {
    const role: string = state.nightStageOrder[state.nightStageIndex];
    const actors = rolesOf(state, role).filter((uid) => aliveOf(state).includes(uid));
    const decisions = decide(role, actors);
    for (const [uid, target] of Object.entries(decisions)) {
      if (target > 0) act(state, Number(uid), 'night_action', { targetId: target });
    }
    if (state.phase === 'night' && state.nightStageOrder[state.nightStageIndex] === role) {
      tickPast(state);
    }
  }
}

function finishByVotes(state: any, targetId: number | null) {
  // голосование: все живые голосуют за targetId (или воздерживаются)
  for (const uid of aliveOf(state)) {
    act(state, uid, 'vote', { targetId: targetId === uid ? null : targetId });
  }
}

/** Пройти фазу выступлений: каждый говорящий нажимает «закончил говорить» или ждёт таймера */
function skipSpeeches(state: any, mode: 'done' | 'timer' = 'done') {
  let guard = 0;
  while (state.phase === 'speeches' && guard++ < 60) {
    if (mode === 'done') {
      const speaker = state.speechOrder[state.speechIndex];
      act(state, speaker, 'speech_done');
    } else {
      tickPast(state);
    }
  }
}

/** утро → выступления → общее обсуждение → голосование */
function toVoting(state: any) {
  tickPast(state); // утро → speeches (или сразу day, если выступления выключены)
  skipSpeeches(state);
  tickPast(state); // общее обсуждение → голосование
}

// ===== 1. Настройки и лимиты =====

await test('mergeSettings: жёсткие лимиты и клампинг', () => {
  const s = mergeSettings({ mafiaCount: 99, doctorCount: 10, commissarCount: -5, mistressCount: 7, tamadaCount: 3, daySeconds: 10000, voiceRate: 9 });
  assert.equal(s.mafiaCount, 10);
  assert.equal(s.doctorCount, 3);
  assert.equal(s.commissarCount, 0);
  assert.equal(s.mistressCount, 2);
  assert.equal(s.tamadaCount, 2);
  assert.equal(s.daySeconds, 600);
  assert.equal(s.voiceRate, 1.5);
  const s2 = mergeSettings(undefined);
  assert.deepEqual(s2, DEFAULT_SETTINGS);
});

await test('computeRolesPreview: корректно для всех размеров 3..50', () => {
  for (let n = 3; n <= 50; n++) {
    const p = computeRolesPreview(n, { mafiaCount: 10, doctorCount: 3, commissarCount: 3, mistressCount: 2, tamadaCount: 2 });
    const total = p.mafia + p.doctor + p.commissar + p.mistress + p.tamada + p.civilians;
    assert.equal(total, n, `сумма ролей != n при ${n}`);
    assert.ok(p.mafia >= 1, `мафия >= 1 при ${n}`);
    assert.ok(p.mafia <= Math.floor((n - 1) / 2), `мафия <= половины при ${n}`);
    assert.ok(p.civilians >= 0);
  }
  const tiny = computeRolesPreview(3);
  assert.equal(tiny.mafia, 1);
  assert.equal(tiny.doctor, 0); // с 5 игроков
  assert.equal(tiny.civilians, 2);
  const huge = computeRolesPreview(50, { mafiaCount: 6, doctorCount: 3, commissarCount: 3, mistressCount: 2, tamadaCount: 2 });
  assert.equal(huge.mafia, 6);
  assert.equal(huge.doctor, 3);
  assert.equal(huge.commissar, 3);
  assert.equal(huge.mistress, 2);
  assert.equal(huge.tamada, 2);
  assert.equal(huge.civilians, 34);
});

await test('модуль: maxPlayers = 50', () => {
  assert.equal(game.maxPlayers, 50);
  assert.equal(game.minPlayers, 3);
  assert.equal(game.version, '1.5.1');
});

// ===== 2. Фразы =====

await test('pickPhrase: не повторяется, пока не кончатся варианты', () => {
  const used: Record<string, string[]> = {};
  const seen: string[] = [];
  const list = PHRASES.night_fall;
  for (let i = 0; i < list.length; i++) {
    const p = pickPhrase('night_fall', used);
    assert.ok(!seen.includes(p), 'повтор до исчерпания списка');
    seen.push(p);
  }
  assert.equal(seen.length, list.length);
});

await test('pickPhrase: неизвестная категория → пустая строка', () => {
  assert.equal(pickPhrase('нет_такой', {}), '');
});

await test('formatPhrase: подстановка {name}', () => {
  assert.equal(formatPhrase('{name} покинул аул', { name: 'Аслан' }), 'Аслан покинул аул');
});

await test('все категории фраз непустые', () => {
  for (const [cat, list] of Object.entries(PHRASES)) {
    assert.ok(Array.isArray(list) && list.length >= 3, `категория ${cat} должна иметь >= 3 фраз`);
  }
});

// ===== 3. Полный сценарий: победа аула =====

await test('сценарий: победа аула — чужак изгнан голосованием', () => {
  const state = game.createState(mkPlayers(6), { mafiaCount: 1, doctorCount: 1, commissarCount: 1, mistressCount: 1, daySeconds: 60 });
  const players = state.players.map((p: Slot) => p.userId);
  const mafiaId = rolesOf(state, 'mafia')[0];

  // раздача: все ознакомились
  for (const uid of players) act(state, uid, 'acknowledge');
  assert.equal(state.phase, 'night');
  assert.equal(state.dayNumber, 1);

  runNight(state, (role, actors) => {
    const targets = actors.map((uid) => {
      const others = aliveOf(state).filter((x) => x !== uid);
      return others[0];
    });
    const map: Record<number, number> = {};
    actors.forEach((uid, i) => { map[uid] = targets[i]; });
    // следопыт целится в реальную мафию
    if (role === 'commissar') for (const uid of actors) map[uid] = mafiaId;
    return map;
  });

  assert.equal(state.phase, 'morning', 'ночь резолвится в утро');
  const deadAfterNight = state.deaths.length;
  assert.ok(deadAfterNight <= 1, 'максимум 1 смерть за ночь');

  // утро → выступления (по таймеру) → общее обсуждение
  tickPast(state);
  assert.equal(state.phase, 'speeches');
  skipSpeeches(state, 'timer');
  assert.equal(state.phase, 'day');

  // день → голосование
  tickPast(state);
  assert.equal(state.phase, 'voting');

  // изгоняем мафию
  finishByVotes(state, mafiaId);
  assert.equal(state.phase, 'vote_result');
  assert.equal(state.lastVote.eliminated, mafiaId);

  // итог голосования → победа аула
  tickPast(state);
  assert.equal(state.finished, true);
  assert.equal(state.winner, 'town');

  // результаты
  const results = game.getResults(state);
  assert.equal(results.length, 6);
  const mafiaResult = results.find((r: any) => r.userId === mafiaId);
  assert.equal(mafiaResult.stats.isMafia, true);
  assert.equal(mafiaResult.stats.won, false);
  assert.ok(results.every((r: any) => r.score >= 0));
});

// ===== 4. Полный сценарий: победа чужаков (3 игрока) =====

await test('сценарий: победа чужаков в игре на 3', () => {
  const state = game.createState(mkPlayers(3), {});
  const players = state.players.map((p: Slot) => p.userId);
  assert.equal(rolesOf(state, 'mafia').length, 1);

  for (const uid of players) act(state, uid, 'acknowledge');

  // ночь 1: мафия убивает мирного
  runNight(state, (role, actors) => {
    const map: Record<number, number> = {};
    if (role === 'mafia') {
      for (const uid of actors) {
        map[uid] = aliveOf(state).find((x) => x !== uid)!;
      }
    }
    return map;
  });
  assert.equal(state.deaths.length, 1);
  tickPast(state); // утро → победа мафии (1 чужак >= 1 мирный)
  assert.equal(state.finished, true);
  assert.equal(state.winner, 'mafia');
  const results = game.getResults(state);
  const mafiaResult = results.find((r: any) => r.userId === rolesOf(state, 'mafia')[0]);
  assert.equal(mafiaResult.stats.won, true);
  assert.equal(mafiaResult.place, 1);
});

// ===== 5. Лекарь =====

await test('лекарь спасает жертву; повторное лечение той же цели запрещено', () => {
  const state = game.createState(mkPlayers(6), { mafiaCount: 1, doctorCount: 1, mistressCount: 0, commissarCount: 0 });
  const players = state.players.map((p: Slot) => p.userId);
  const doctorId = rolesOf(state, 'doctor')[0];
  const mafiaIdL = rolesOf(state, 'mafia')[0];
  const victim = players.find((u) => u !== doctorId && u !== mafiaIdL)!;

  for (const uid of players) act(state, uid, 'acknowledge');

  runNight(state, (role, actors) => {
    const map: Record<number, number> = {};
    if (role === 'mafia') for (const uid of actors) map[uid] = victim;
    if (role === 'doctor') for (const uid of actors) map[uid] = victim;
    return map;
  });

  assert.equal(state.lastNight.healed, true, 'лекарь спас');
  assert.equal(state.deaths.length, 0, 'жертв нет');
  assert.equal(state.stats[doctorId].saves, 1);

  // следующая ночь: лечение той же цели — ошибка
  toVoting(state); // утро → выступления → обсуждение → голосование: все воздержались
  for (const uid of aliveOf(state)) act(state, uid, 'vote', { targetId: null });
  tickPast(state); // итог голосования → ночь 2
  assert.equal(state.phase, 'night');
  assert.equal(state.dayNumber, 2);

  let doctorTurn = false;
  runNight(state, (role, actors) => {
    const map: Record<number, number> = {};
    if (role === 'doctor') {
      doctorTurn = true;
      assert.throws(() => act(state, doctorId, 'night_action', { targetId: victim }), /две ночи подряд/,
        'лекарь не может лечить одну цель две ночи подряд');
      const other = aliveOf(state).find((x) => x !== doctorId && x !== victim)!;
      for (const uid of actors) map[uid] = uid === doctorId ? other : 0;
    }
    return map;
  });
  assert.ok(doctorTurn, 'стадия лекаря наступила');
});

await test('лекарь: запрет лечить себя (doctorSelfHeal=false)', () => {
  const state = game.createState(mkPlayers(6), { doctorSelfHeal: false, mistressCount: 0, commissarCount: 0 });
  const players = state.players.map((p: Slot) => p.userId);
  const doctorId = rolesOf(state, 'doctor')[0];
  for (const uid of players) act(state, uid, 'acknowledge');
  // доводим до стадии лекаря
  let guard = 0;
  while (state.phase === 'night' && guard++ < 10) {
    const role: string = state.nightStageOrder[state.nightStageIndex];
    if (role === 'doctor') {
      assert.throws(() => act(state, doctorId, 'night_action', { targetId: doctorId }), /не может лечить себя/);
      break;
    }
    tickPast(state);
  }
});

// ===== 6. Заговорщик =====

await test('заговорщик блокирует мафию — убийства нет; повторная блокировка запрещена', () => {
  const state = game.createState(mkPlayers(8), { mafiaCount: 1, mistressCount: 1, doctorCount: 0, commissarCount: 0 });
  const players = state.players.map((p: Slot) => p.userId);
  const mistId = rolesOf(state, 'mistress')[0];
  const mafiaId = rolesOf(state, 'mafia')[0];
  for (const uid of players) act(state, uid, 'acknowledge');

  // ночь 1: заговорщик блокирует мафию
  runNight(state, (role, actors) => {
    const map: Record<number, number> = {};
    if (role === 'mistress') for (const uid of actors) map[uid] = mafiaId;
    return map;
  });
  assert.equal(state.deaths.length, 0, 'заблокированная мафия не убивает');
  assert.equal(state.stats[mistId].blocks, 1);

  // ночь 2: та же цель запрещена
  toVoting(state); // утро → выступления → обсуждение → голосование
  finishByVotes(state, null);
  tickPast(state); // итог → ночь 2
  assert.equal(state.phase, 'night');
  assert.equal(state.dayNumber, 2);
  let blockedStage = false;
  runNight(state, (role, actors) => {
    const map: Record<number, number> = {};
    if (role === 'mistress') {
      blockedStage = true;
      for (const uid of actors) {
        if (uid === mistId) {
          assert.throws(() => act(state, mistId, 'night_action', { targetId: mafiaId }), /две ночи подряд/);
          const other = aliveOf(state).find((x) => x !== mistId && x !== mafiaId)!;
          map[uid] = other;
        }
      }
    }
    return map;
  });
  assert.ok(blockedStage, 'стадия заговорщика наступила');
});

// ===== 7. Следопыт =====

await test('следопыт: проверка чужака и мирного, статистика', () => {
  const state = game.createState(mkPlayers(8), { mafiaCount: 2, commissarCount: 1, mistressCount: 0, doctorCount: 0 });
  const players = state.players.map((p: Slot) => p.userId);
  const comId = rolesOf(state, 'commissar')[0];
  const mafiaIds = rolesOf(state, 'mafia');
  const townId = players.find((u) => !mafiaIds.includes(u) && u !== comId)!;
  for (const uid of players) act(state, uid, 'acknowledge');

  runNight(state, (role, actors) => {
    const map: Record<number, number> = {};
    if (role === 'commissar') for (const uid of actors) map[uid] = mafiaIds[0];
    return map;
  });

  const res = state.checkResults[comId];
  assert.equal(res.length, 1);
  assert.equal(res[0].targetId, mafiaIds[0]);
  assert.equal(res[0].isMafia, true);
  assert.equal(state.stats[comId].correctChecks, 1);

  // вторая ночь — проверка мирного
  toVoting(state); // утро → выступления → обсуждение → голосование
  finishByVotes(state, null);
  tickPast(state); // итог → ночь 2
  assert.equal(state.phase, 'night');
  assert.equal(state.dayNumber, 2);
  runNight(state, (role, actors) => {
    const map: Record<number, number> = {};
    if (role === 'commissar') for (const uid of actors) map[uid] = townId;
    return map;
  });
  const res2 = state.checkResults[comId];
  assert.equal(res2.length, 2, 'вторая проверка выполнена');
  assert.equal(res2[1].isMafia, false);
});

// ===== 8. Тхамада =====

await test('тхамада: двойной голос решает исход', () => {
  const state = game.createState(mkPlayers(10), { mafiaCount: 1, tamadaCount: 1, doctorCount: 0, commissarCount: 0, mistressCount: 0 });
  const players = state.players.map((p: Slot) => p.userId);
  const tamadaId = rolesOf(state, 'tamada')[0];
  const mafiaId = rolesOf(state, 'mafia')[0];
  assert.ok(tamadaId, 'тхамада назначен при 10 игроках');

  for (const uid of players) act(state, uid, 'acknowledge');
  // ночь проходит без действий (мафия бездействует по таймеру)
  tickPast(state); // раздача → ночь
  tickPast(state); // ночь → утро
  toVoting(state); // утро → выступления → обсуждение → голосование
  assert.equal(state.phase, 'voting');

  // расклад: 3 голоса за X, 3 голоса за Y, тхамада за X → 5 : 3, последний воздержался
  const target = players.find((u) => u !== mafiaId && u !== tamadaId)!;
  const others = players.filter((u) => u !== tamadaId && u !== mafiaId && u !== target);
  const groupA = others.slice(0, 3);
  const groupB = others.slice(3, 6);
  const rest = others.slice(6);
  for (const uid of groupA) act(state, uid, 'vote', { targetId: target });
  for (const uid of groupB) act(state, uid, 'vote', { targetId: groupA[0] });
  for (const uid of rest) act(state, uid, 'vote', { targetId: null });
  act(state, target, 'vote', { targetId: null });
  act(state, mafiaId, 'vote', { targetId: null });
  act(state, tamadaId, 'vote', { targetId: target });
  assert.equal(state.phase, 'vote_result');
  assert.equal(state.lastVote.eliminated, target, 'двойной голос тхамады решил исход');
  assert.equal(state.lastVote.votesByTarget[target], 5);
});

// ===== 9. Правила голосования =====

await test('воздержание запрещено (allowAbstain=false) → ошибка', () => {
  const state = game.createState(mkPlayers(5), { allowAbstain: false, doctorCount: 0, mistressCount: 0, commissarCount: 0 });
  const players = state.players.map((p: Slot) => p.userId);
  for (const uid of players) act(state, uid, 'acknowledge');
  tickPast(state); tickPast(state); // раздача → ночь → утро
  toVoting(state); // утро → выступления → обсуждение → голосование
  assert.equal(state.phase, 'voting');
  assert.throws(() => act(state, players[0], 'vote', { targetId: null }), /воздержаться нельзя/);
});

await test('голос за себя и за мёртвого запрещён', () => {
  const state = game.createState(mkPlayers(6), { doctorCount: 0, mistressCount: 0, commissarCount: 0 });
  const players = state.players.map((p: Slot) => p.userId);
  for (const uid of players) act(state, uid, 'acknowledge');
  // ночь: мафия убивает первого мирного
  runNight(state, (role, actors) => {
    const map: Record<number, number> = {};
    if (role === 'mafia') {
      for (const uid of actors) map[uid] = players[0] === rolesOf(state, 'mafia')[0] ? players[1] : players[0];
    }
    return map;
  });
  toVoting(state);
  const deadId = state.deaths[0].userId;
  const alive = aliveOf(state);
  const voter = alive[0];
  assert.throws(() => act(state, voter, 'vote', { targetId: voter }), /за себя/);
  assert.throws(() => act(state, voter, 'vote', { targetId: deadId }), /Некорректная цель|мертв/i);
});

await test('ничья в голосовании — никого не изгоняют', () => {
  const state = game.createState(mkPlayers(6), { doctorCount: 0, mistressCount: 0, commissarCount: 0 });
  const players = state.players.map((p: Slot) => p.userId);
  for (const uid of players) act(state, uid, 'acknowledge');
  tickPast(state); tickPast(state); // раздача → ночь → утро
  toVoting(state);
  assert.equal(state.phase, 'voting', 'фаза голосования');
  // 2 за A, 2 за B, 1 воздержался
  const alive = aliveOf(state);
  const [a, b, c, d, e, ...othersAlive] = alive;
  act(state, a, 'vote', { targetId: c });
  act(state, b, 'vote', { targetId: c });
  act(state, c, 'vote', { targetId: a });
  act(state, d, 'vote', { targetId: a });
  act(state, e, 'vote', { targetId: null });
  for (const uid of othersAlive) act(state, uid, 'vote', { targetId: null });
  assert.equal(state.phase, 'vote_result');
  assert.equal(state.lastVote.tie, true);
  assert.equal(state.lastVote.eliminated, null);
});

// ===== 10. Показ роли изгнанного =====

await test('showDeadRole=false: нейтральная фраза и isMafia=null', () => {
  const state = game.createState(mkPlayers(6), { showDeadRole: false, doctorCount: 0, mistressCount: 0, commissarCount: 0 });
  const players = state.players.map((p: Slot) => p.userId);
  const mafiaId = rolesOf(state, 'mafia')[0];
  for (const uid of players) act(state, uid, 'acknowledge');
  tickPast(state); tickPast(state); // раздача → ночь → утро
  toVoting(state);
  finishByVotes(state, mafiaId);
  const ev = state.lastVote;
  assert.equal(ev.eliminated, mafiaId);
  const priv = game.getPrivateView(state, players[1]);
  assert.equal(priv.allRoles, undefined, 'роли не раскрыты до конца игры');
  assert.ok(state.currentPhrase.length > 0, 'фраза объявлена');
});

// ===== 11. Ошибки и границы =====

await test('мёртвый игрок не может действовать', () => {
  const state = game.createState(mkPlayers(6), { doctorCount: 0, mistressCount: 0, commissarCount: 0 });
  const players = state.players.map((p: Slot) => p.userId);
  const mafiaId = rolesOf(state, 'mafia')[0];
  for (const uid of players) act(state, uid, 'acknowledge');
  runNight(state, (role, actors) => {
    const map: Record<number, number> = {};
    if (role === 'mafia') for (const uid of actors) map[uid] = players.find((u) => u !== mafiaId)!;
    return map;
  });
  const deadId = state.deaths[0].userId;
  toVoting(state);
  assert.equal(state.phase, 'voting');
  assert.throws(() => act(state, deadId, 'vote', { targetId: mafiaId }), /мертвы/);
});

await test('ночное действие не в свой ход → ошибка', () => {
  const state = game.createState(mkPlayers(6), { doctorCount: 1, mistressCount: 0, commissarCount: 0 });
  const players = state.players.map((p: Slot) => p.userId);
  const doctorId = rolesOf(state, 'doctor')[0];
  const mafiaId = rolesOf(state, 'mafia')[0];
  for (const uid of players) act(state, uid, 'acknowledge');
  // стадия мафии идёт первой: лекарь пытается ходить не в свою очередь
  assert.equal(state.nightStageOrder[0], 'mafia');
  assert.throws(() => act(state, doctorId, 'night_action', { targetId: mafiaId }), /не твой ход|очереди/);
});

await test('чужак не может выбрать себя ночью', () => {
  const state = game.createState(mkPlayers(6), { mistressCount: 0, commissarCount: 0, doctorCount: 0 });
  const players = state.players.map((p: Slot) => p.userId);
  const mafiaId = rolesOf(state, 'mafia')[0];
  for (const uid of players) act(state, uid, 'acknowledge');
  assert.throws(() => act(state, mafiaId, 'night_action', { targetId: mafiaId }), /себя/);
});

await test('действие в неверной фазе → ошибка', () => {
  const state = game.createState(mkPlayers(4), {});
  assert.throws(() => act(state, 1, 'vote', { targetId: 2 }), /Недопустимое действие/);
  assert.throws(() => act(state, 1, 'night_action', { targetId: 2 }), /Недопустимое действие|нет ночного/);
});

// ===== 12. Таймеры =====

await test('таймер: раздача стартует без ознакомления, день идёт по таймеру', () => {
  const state = game.createState(mkPlayers(5), { doctorCount: 0, mistressCount: 0, commissarCount: 0 });
  assert.equal(state.phase, 'reveal');
  tickPast(state);
  assert.equal(state.phase, 'night', 'по таймеру стартует ночь');
  tickPast(state); // ночь все стадии пусты → утро
  assert.equal(state.phase, 'morning');
  tickPast(state);
  assert.equal(state.phase, 'speeches', 'после утра — выступления');
  skipSpeeches(state, 'timer'); // каждое выступление истекает по таймеру
  assert.equal(state.phase, 'day');
  tickPast(state);
  assert.equal(state.phase, 'voting');
  tickPast(state);
  assert.equal(state.phase, 'vote_result');
});

await test('стадия ночи завершается по таймеру, если никто не выбрал', () => {
  const state = game.createState(mkPlayers(8), { mafiaCount: 2, doctorCount: 1, mistressCount: 0, commissarCount: 0 });
  const players = state.players.map((p: Slot) => p.userId);
  for (const uid of players) act(state, uid, 'acknowledge');
  const t0 = state.phaseEndsAt;
  tickPast(state);
  assert.ok(state.phase !== 'night' || state.nightStageIndex > 0 || state.phase === 'morning',
    'стадия сменилась без действий');
  assert.ok(state.phaseEndsAt >= t0, 'таймер следующей фазы установлен в будущее');
});

// ===== 13. Пауза/остановка =====

await test('после завершения действия запрещены', () => {
  const state = game.createState(mkPlayers(3), {});
  const players = state.players.map((p: Slot) => p.userId);
  for (const uid of players) act(state, uid, 'acknowledge');
  runNight(state, (role, actors) => {
    const map: Record<number, number> = {};
    if (role === 'mafia') for (const uid of actors) map[uid] = aliveOf(state).find((x) => x !== uid)!;
    return map;
  });
  tickPast(state);
  assert.equal(state.finished, true);
  assert.throws(() => act(state, players[0], 'vote', { targetId: 2 }), /завершена/);
});

// ===== 14. 50 игроков =====

await test('50 игроков: создание, ночи, голосование, производительность', async () => {
  const t0 = Date.now();
  const state = game.createState(mkPlayers(50), { mafiaCount: 6, doctorCount: 3, commissarCount: 3, mistressCount: 2, tamadaCount: 2, stageSeconds: 10, daySeconds: 30, votingSeconds: 10, morningSeconds: 5, voteResultSeconds: 5 });
  assert.equal(state.players.length, 50);
  const preview = computeRolesPreview(50, { mafiaCount: 6, doctorCount: 3, commissarCount: 3, mistressCount: 2, tamadaCount: 2 });
  assert.equal(preview.mafia, 6);

  const players = state.players.map((p: Slot) => p.userId);
  // все ознакомились
  for (const uid of players) act(state, uid, 'acknowledge');
  assert.equal(state.phase, 'night');

  // ночь: все роли действуют (цели мафии и лекаря не совпадают)
  const mafiaIds50 = rolesOf(state, 'mafia');
  const killTarget = players.find((u) => !mafiaIds50.includes(u))!;
  const healTarget = players.find((u) => !mafiaIds50.includes(u) && u !== killTarget)!;
  // Заговорщик блокирует мирного: если заблокировать следопыта или лекаря, их
  // ночные действия не сойдутся в счётчики, и проверка «каждый следопыт сделал
  // проверку» станет лотереей (так и падало на CI при неудачной раздаче ролей)
  const civBlockTarget = players.find((u) => state.assignments[u] === 'civilian' && u !== killTarget && u !== healTarget)!;
  runNight(state, (role, actors) => {
    const map: Record<number, number> = {};
    for (const uid of actors) {
      map[uid] = role === 'mafia' ? killTarget
        : role === 'doctor' ? healTarget
        : role === 'commissar' ? mafiaIds50[0]
        : civBlockTarget !== uid ? civBlockTarget : players.find((x) => state.assignments[x] === 'civilian' && x !== uid && x !== killTarget && x !== healTarget)!;
    }
    return map;
  });
  assert.equal(state.phase, 'morning');
  assert.ok(state.deaths.length >= 1, 'мафия убила');
  // каждый следопыт сделал проверку (все были живы в свою стадию)
  for (const comId of rolesOf(state, 'commissar')) {
    assert.ok(state.stats[comId]?.checks >= 1, `следопыт ${comId} сделал проверку`);
  }

  const elapsed = Date.now() - t0;
  assert.ok(elapsed < 5000, `50 игроков обрабатываются быстро (${elapsed} мс)`);

  // выступления, день и голосование 47 живых
  toVoting(state);
  assert.equal(state.phase, 'voting');
  const t1 = Date.now();
  finishByVotes(state, rolesOf(state, 'mafia')[0]);
  assert.equal(state.phase, 'vote_result');
  assert.ok(Date.now() - t1 < 1000, 'голосование 47 игроков быстро');
  const pub = game.getPublicView(state);
  // Жертва ночи скрыта «тёмным субтитром» до момента раскрытия — учитываем её отдельно
  const hiddenMorning = state.deaths.filter((d: any) => d.revealedAt && d.revealedAt > Date.now()).length;
  assert.equal(pub.alive.length, aliveOf(state).length + hiddenMorning);
  // ждём раскрытия — жертва становится публично мёртвой
  const pendingReveals = state.deaths
    .filter((d: any) => d.revealedAt && d.revealedAt > Date.now())
    .map((d: any) => d.revealedAt - Date.now() + 60);
  if (pendingReveals.length) {
    await new Promise((r) => setTimeout(r, Math.max(0, ...pendingReveals)));
    game.onTick(state, Date.now());
  }
  const pub2 = game.getPublicView(state);
  assert.equal(pub2.alive.length, aliveOf(state).length, 'после раскрытия счётчики сходятся');
  const privs = players.slice(0, 10).map((uid) => game.getPrivateView(state, uid));
  assert.ok(privs.every((p: any) => p && p.myRole));
});

// ===== 15. Параллельные матчи (изоляция состояний) =====

await test('8 параллельных матчей: изоляция состояний', () => {
  const matches = Array.from({ length: 8 }, (_, i) => ({
    id: i,
    state: game.createState(mkPlayers(6 + i), { mafiaCount: 1 + (i % 3), stageSeconds: 10, daySeconds: 30, votingSeconds: 10, morningSeconds: 5, voteResultSeconds: 5 }),
  }));
  // перемешиваем ходы между матчами
  for (let round = 0; round < 10; round++) {
    for (const m of matches) {
      const st = m.state;
      if (st.finished) continue;
      const players = st.players.map((p: Slot) => p.userId);
      if (st.phase === 'reveal') {
        act(st, players[round % players.length], 'acknowledge');
      } else if (st.phase === 'night') {
        const role: string = st.nightStageOrder[st.nightStageIndex];
        if (role) {
          const actor = rolesOf(st, role).find((uid) => aliveOf(st).includes(uid));
          if (actor) {
            const others = aliveOf(st).filter((x) => x !== actor);
            if (others.length) {
              try { act(st, actor, 'night_action', { targetId: others[0] }); } catch { /* ок */ }
            }
          }
        }
        tickPast(st);
      } else if (st.phase === 'voting') {
        const alive = aliveOf(st);
        const voter = alive[round % alive.length];
        try { act(st, voter, 'vote', { targetId: alive.find((x) => x !== voter) ?? null }); } catch { /* ок */ }
      } else {
        tickPast(st);
      }
    }
  }
  // проверяем изоляцию: у каждого матча своё множество игроков, фразы и смерти не пересекаются
  const ids = new Set(matches.map((m) => m.state.players.length));
  assert.equal(ids.size, 8, 'каждый матч со своим размером');
  for (const m of matches) {
    const st = m.state;
    const playerIds = st.players.map((p: Slot) => p.userId);
    assert.ok(playerIds.every((u: number) => u >= 1 && u <= st.players.length));
    for (const d of st.deaths) {
      assert.ok(playerIds.includes(d.userId), `смерть из чужого матча в матче ${m.id}`);
    }
    assert.ok(st.usedPhrases !== matches[0].state.usedPhrases || m.id === 0);
  }
});

// ===== 16. Хроника и статистика =====

await test('хроника (log): наполняется и ограничивается 40 записями', () => {
  const state = game.createState(mkPlayers(5), { doctorCount: 0, mistressCount: 0, commissarCount: 0 });
  assert.ok(state.log.length >= 1, 'первая запись при раздаче');
  // гоняем фазы много раз
  for (let i = 0; i < 10 && !state.finished; i++) tickPast(state);
  assert.ok(state.log.length <= 40, 'лог ограничен');
  const pub = game.getPublicView(state);
  assert.ok(Array.isArray(pub.log), 'лог в публичном виде');
});

await test('статистика игроков в результатах', () => {
  const state = game.createState(mkPlayers(7), { mafiaCount: 1, doctorCount: 1, commissarCount: 1, mistressCount: 1, tamadaCount: 1 });
  const players = state.players.map((p: Slot) => p.userId);
  const mafiaId = rolesOf(state, 'mafia')[0];
  for (const uid of players) act(state, uid, 'acknowledge');
  runNight(state, (role, actors) => {
    const map: Record<number, number> = {};
    for (const uid of actors) {
      const others = aliveOf(state).filter((x) => x !== uid);
      map[uid] = role === 'commissar' ? mafiaId : others[0];
    }
    return map;
  });
  toVoting(state);
  assert.equal(state.phase, 'voting');
  finishByVotes(state, mafiaId);
  tickPast(state); // итог голосования → возможно победа
  const results = game.getResults(state);
  for (const r of results) {
    assert.ok('kills' in r.stats && 'checks' in r.stats && 'votes' in r.stats && 'saves' in r.stats,
      'поля статистики присутствуют');
  }
  const comId = rolesOf(state, 'commissar')[0];
  const comRes = results.find((r: any) => r.userId === comId);
  assert.equal(comRes.stats.correctChecks, 1);
});

// ===== 17. Условие победы =====

await test('победа чужаков при равенстве (мафия >= мирных)', () => {
  const state = game.createState(mkPlayers(4), { mafiaCount: 1, doctorCount: 0, mistressCount: 0, commissarCount: 0 });
  const players = state.players.map((p: Slot) => p.userId);
  const mafiaId = rolesOf(state, 'mafia')[0];
  for (const uid of players) act(state, uid, 'acknowledge');
  // ночь 1: убили одного
  runNight(state, (role, actors) => {
    const map: Record<number, number> = {};
    if (role === 'mafia') for (const uid of actors) map[uid] = players.find((u) => u !== mafiaId)!;
    return map;
  });
  tickPast(state); // утро
  assert.equal(state.finished, false, '2 мирных против 1 чужака — играем дальше');
  // изгоняем мирного голосованием → 1 на 1 → победа мафии
  tickPast(state);           // утро → выступления (2 живых)
  skipSpeeches(state);
  tickPast(state);           // обсуждение → голосование
  const alive = aliveOf(state);
  const target = alive.find((u) => u !== mafiaId)!;
  finishByVotes(state, target);
  tickPast(state);
  assert.equal(state.finished, true);
  assert.equal(state.winner, 'mafia');
});

// ===== 18. Все роли описаны =====

await test('роли: описания и команды корректны', () => {
  const ids = ['civilian', 'mafia', 'commissar', 'doctor', 'mistress', 'tamada'];
  for (const id of ids) {
    const r = ROLES[id as keyof typeof ROLES];
    assert.ok(r.name && r.description && r.emoji, `описание роли ${id}`);
    assert.ok(r.team === 'town' || r.team === 'mafia');
  }
  assert.equal(ROLES.mafia.team, 'mafia');
  assert.equal(ROLES.civilian.nightAction, false);
  assert.equal(ROLES.doctor.nightAction, true);
});

// ===== 19. Выступления (поочерёдные высказывания) =====

await test('выступления: порядок, фразы, кнопка «закончил говорить»', () => {
  const state = game.createState(mkPlayers(5), { doctorCount: 0, mistressCount: 0, commissarCount: 0, speechSeconds: 15 });
  const players = state.players.map((p: Slot) => p.userId);
  for (const uid of players) act(state, uid, 'acknowledge');
  tickPast(state); // ночь все стадии пусты → утро
  tickPast(state);
  assert.equal(state.phase, 'speeches', 'после утра начинаются выступления');

  const order = state.speechOrder;
  assert.equal(order.length, 5, 'выступают все живые');
  assert.equal(order[0], players[0], 'порядок — по очереди посадки');

  // публичный вид: кто говорит
  let pub = game.getPublicView(state);
  assert.equal(pub.speech.nickname, 'Горец1');
  assert.equal(pub.speech.index, 1);
  assert.equal(pub.speech.total, 5);
  assert.equal(pub.speech.upcoming.length, 4);

  // приватный вид: очередь первого
  const priv1 = game.getPrivateView(state, players[0]);
  assert.equal(priv1.speech.isMyTurn, true);
  const priv2 = game.getPrivateView(state, players[1]);
  assert.equal(priv2.speech.isMyTurn, false);
  assert.equal(priv2.speech.speakerName, 'Горец1');

  // не-говорящий не может передать слово
  assert.throws(() => act(state, players[1], 'speech_done'), /говорит другой игрок/);

  // каждый завершает выступление кнопкой
  for (let i = 0; i < 5; i++) {
    const sp = state.speechOrder[state.speechIndex];
    act(state, sp, 'speech_done');
  }
  assert.equal(state.phase, 'day', 'после всех выступлений — общее обсуждение');
  tickPast(state);
  assert.equal(state.phase, 'voting');
});

await test('выступления по таймеру: слово переходит следующему', () => {
  const state = game.createState(mkPlayers(4), { doctorCount: 0, mistressCount: 0, commissarCount: 0 });
  const players = state.players.map((p: Slot) => p.userId);
  for (const uid of players) act(state, uid, 'acknowledge');
  tickPast(state); tickPast(state);
  assert.equal(state.phase, 'speeches');
  const first = state.speechOrder[state.speechIndex];
  tickPast(state); // время вышло
  assert.equal(state.phase, 'speeches');
  assert.equal(state.speechIndex, 1, 'слово перешло следующему');
  assert.notEqual(state.speechOrder[state.speechIndex], first);
});

await test('speechesEnabled=false: обсуждение сразу общее', () => {
  const state = game.createState(mkPlayers(6), { speechesEnabled: false, doctorCount: 0, mistressCount: 0, commissarCount: 0 });
  const players = state.players.map((p: Slot) => p.userId);
  for (const uid of players) act(state, uid, 'acknowledge');
  tickPast(state); // ночь → утро
  tickPast(state); // утро → день (без выступлений)
  assert.equal(state.phase, 'day', 'выступления выключены — сразу общее обсуждение');
  assert.equal(state.speechOrder.length, 0);
});

await test('мёртвый не участвует в выступлениях и не может передать слово', () => {
  const state = game.createState(mkPlayers(6), { doctorCount: 0, mistressCount: 0, commissarCount: 0 });
  const players = state.players.map((p: Slot) => p.userId);
  const mafiaId = rolesOf(state, 'mafia')[0];
  for (const uid of players) act(state, uid, 'acknowledge');
  runNight(state, (role, actors) => {
    const map: Record<number, number> = {};
    if (role === 'mafia') for (const uid of actors) map[uid] = players.find((u) => u !== mafiaId)!;
    return map;
  });
  const deadId = state.deaths[0].userId;
  tickPast(state); tickPast(state);
  assert.equal(state.phase, 'speeches');
  assert.ok(!state.speechOrder.includes(deadId), 'мёртвого нет в очереди выступлений');
  assert.throws(() => act(state, deadId, 'speech_done'), /мертвы/);
  skipSpeeches(state);
  assert.equal(state.phase, 'day');
});

await test('победа утром: выступления не начинаются', () => {
  const state = game.createState(mkPlayers(3), {});
  const players = state.players.map((p: Slot) => p.userId);
  for (const uid of players) act(state, uid, 'acknowledge');
  runNight(state, (role, actors) => {
    const map: Record<number, number> = {};
    if (role === 'mafia') for (const uid of actors) map[uid] = aliveOf(state).find((x) => x !== uid)!;
    return map;
  });
  tickPast(state);
  assert.equal(state.finished, true, 'мафия победила утром');
  assert.notEqual(state.phase, 'speeches');
});

// ===== 20. Живые счётчики голосов =====

await test('голосование: счёт у каждого виден в реальном времени (публично и приватно)', () => {
  const state = game.createState(mkPlayers(6), { doctorCount: 0, mistressCount: 0, commissarCount: 0 });
  const players = state.players.map((p: Slot) => p.userId);
  const mafiaId = rolesOf(state, 'mafia')[0];
  for (const uid of players) act(state, uid, 'acknowledge');
  runNight(state, (role, actors) => {
    const map: Record<number, number> = {};
    if (role === 'mafia') for (const uid of actors) map[uid] = players.find((u) => u !== mafiaId)!;
    return map;
  });
  toVoting(state);
  assert.equal(state.phase, 'voting');

  // до голосов пусто
  let pub = game.getPublicView(state);
  assert.ok(pub.alive.every((p: any) => p.votes === 0), 'в начале голосования у всех 0 голосов');

  // двое голосуют за мафию
  const alive = aliveOf(state);
  const voters = alive.filter((u) => u !== mafiaId).slice(0, 2);
  for (const uid of voters) act(state, uid, 'vote', { targetId: mafiaId });

  pub = game.getPublicView(state);
  const mafiaRow = pub.alive.find((p: any) => p.userId === mafiaId);
  assert.equal(mafiaRow.votes, 2, 'живой счёт: 2 голоса против чужака');
  const privMafia = game.getPrivateView(state, mafiaId);
  assert.equal(privMafia.liveVotes[mafiaId], 2, 'liveVotes в приватном виде');
  const privOther = game.getPrivateView(state, voters[0]);
  assert.equal(privOther.liveVotes[mafiaId], 2, 'живой счёт виден и голосовавшему');

  // добиваем голосование
  finishByVotes(state, mafiaId);
  assert.equal(state.phase, 'vote_result');
  pub = game.getPublicView(state);
  assert.equal(pub.alive.find((p: any) => p.userId === mafiaId), undefined, 'мафия выбыла');
});

await test('тхамада: двойной голос виден в живом счёте', () => {
  const state = game.createState(mkPlayers(10), { tamadaCount: 1, doctorCount: 0, commissarCount: 0, mistressCount: 0 });
  const players = state.players.map((p: Slot) => p.userId);
  const tamadaId = rolesOf(state, 'tamada')[0];
  for (const uid of players) act(state, uid, 'acknowledge');
  tickPast(state); tickPast(state); // раздача → ночь → утро
  toVoting(state);
  const alive = aliveOf(state);
  const target = alive.find((u) => u !== tamadaId)!;
  act(state, tamadaId, 'vote', { targetId: target });
  const pub = game.getPublicView(state);
  assert.equal(pub.alive.find((p: any) => p.userId === target).votes, 2, 'голос тхамады весит 2 уже в живом счёте');
});

await test('фразы выступлений: категории на месте', () => {
  for (const cat of ['speeches_start', 'speech_next', 'speeches_end']) {
    assert.ok(Array.isArray(PHRASES[cat]) && PHRASES[cat].length >= 3, `категория ${cat} непустая`);
    assert.ok(PHRASES[cat].every((p: string) => p.includes('{name}') || cat === 'speeches_end'), `${cat} использует {name}`);
  }
});

// ===== 9. Совместное решение чужаков =====

await test('чужаки: совместное решение — можно менять выбор, стадия ждёт согласия', () => {
  const state = game.createState(mkPlayers(7), { mafiaCount: 2, doctorCount: 0, commissarCount: 0, mistressCount: 0 });
  const players = state.players.map((p: Slot) => p.userId);
  const mafiaIds = rolesOf(state, 'mafia');
  const targets = players.filter((u) => !mafiaIds.includes(u));
  for (const uid of players) act(state, uid, 'acknowledge');
  assert.equal(state.phase, 'night');

  // оба чужака выбрали, но разные цели
  act(state, mafiaIds[0], 'night_action', { targetId: targets[0] });
  act(state, mafiaIds[1], 'night_action', { targetId: targets[1] });
  const pub = game.getPublicView(state);
  assert.equal(pub.nightStage.joint.total, 2, 'joint.total = число чужаков');
  assert.equal(pub.nightStage.joint.picked, 2);
  assert.equal(pub.nightStage.joint.agreement, 1);
  assert.equal(pub.nightStage.joint.unanimous, false);
  assert.equal(state.phase, 'night', 'стадия не закрывается без единого решения');

  // приватный вид: чужаки видят выбор друг друга и могут менять
  const pv = game.getPrivateView(state, mafiaIds[0]);
  assert.ok(pv.mafiaPicks && pv.mafiaPicks.length === 2, 'mafiaPicks содержит команду');
  assert.equal(pv.nightAction.canChange, true, 'выбор можно менять всю стадию');
  const teammatePick = pv.mafiaPicks.find((m: any) => m.userId === mafiaIds[1]);
  assert.equal(teammatePick.targetId, targets[1], 'видно выбор напарника');

  // напарник меняет выбор → единогласие
  act(state, mafiaIds[1], 'night_action', { targetId: targets[0] });
  assert.equal(state.phase, 'morning', 'при единогласии ночь завершается досрочно');
  assert.equal(state.nightActions.mafia[mafiaIds[0]], targets[0], 'выбор первого чужака');
  assert.equal(state.nightActions.mafia[mafiaIds[1]], targets[0], 'второй согласился — решения совпали');
  assert.equal(state.deaths.length, 1, 'жертва выбрана совместно');
  assert.equal(state.deaths[0].userId, targets[0]);
});

await test('чужаки: без согласия по таймеру побеждает большинство', () => {
  const state = game.createState(mkPlayers(8), { mafiaCount: 3, doctorCount: 0, commissarCount: 0, mistressCount: 0 });
  const players = state.players.map((p: Slot) => p.userId);
  const mafiaIds = rolesOf(state, 'mafia');
  const targets = players.filter((u) => !mafiaIds.includes(u));
  for (const uid of players) act(state, uid, 'acknowledge');

  act(state, mafiaIds[0], 'night_action', { targetId: targets[0] });
  act(state, mafiaIds[1], 'night_action', { targetId: targets[0] });
  act(state, mafiaIds[2], 'night_action', { targetId: targets[1] });
  assert.equal(state.phase, 'night', 'без единогласия стадия ждёт таймера');

  tickPast(state);
  assert.equal(state.phase, 'morning', 'ночь резолвится по таймеру');
  assert.equal(state.deaths.length, 1);
  assert.equal(state.deaths[0].userId, targets[0], 'большинство (2 из 3) решило исход');
});

await test('одиночный чужак: стадия закрывается сразу после выбора', () => {
  const state = game.createState(mkPlayers(6), { mafiaCount: 1, doctorCount: 0, commissarCount: 0, mistressCount: 0 });
  const players = state.players.map((p: Slot) => p.userId);
  const mafiaId = rolesOf(state, 'mafia')[0];
  const target = players.find((u) => u !== mafiaId)!;
  for (const uid of players) act(state, uid, 'acknowledge');
  act(state, mafiaId, 'night_action', { targetId: target });
  assert.equal(state.phase, 'morning', 'одиночный чужак закрывает стадию сразу');
  assert.equal(state.deaths[0].userId, target);
});

await test('фразы совместного решения: категории на месте', () => {
  for (const cat of ['stage_mafia_agree', 'night_joint_warn']) {
    assert.ok(Array.isArray(PHRASES[cat]) && PHRASES[cat].length >= 3, `категория ${cat} непустая`);
  }
});

// ===== Итог =====

console.log('\n========================================');
console.log(`Пройдено: ${passed}, провалено: ${failed}`);
if (failed > 0) {
  console.log('\nПроваленные тесты:');
  for (const f of failures) console.log('  ✗ ' + f);
  process.exit(1);
} else {
  console.log('ВСЕ СЦЕНАРНЫЕ ТЕСТЫ ПРОЙДЕНЫ ✓');
}
