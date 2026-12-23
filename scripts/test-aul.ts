// Смоук-тест игровой логики mountain_aul (v1.5.0): карты-переворашки, стадии ночи, выступления, двойной голос тхамады.
// Запуск: npx tsx scripts/test-aul.ts
import * as aulMod from '../games/mountain_aul/index.ts';
const mountainAul: any = (aulMod as any).default?.default ?? (aulMod as any).default ?? aulMod;

let fails = 0;
function check(name: string, cond: boolean, extra = '') {
  console.log((cond ? 'OK  ' : 'FAIL') + ' ' + name + (extra ? ` [${extra}]` : ''));
  if (!cond) fails++;
}

/** Тикать по таймерам, пока фаза не станет целевой (проходит выступления по одному тику) */
function tickTo(state: any, phase: string, maxSteps = 200) {
  let steps = 0;
  while (state.phase !== phase && steps++ < maxSteps) {
    state = mountainAul.onTick(state, Date.now() + 999_000).state;
  }
  return state;
}

const players = Array.from({ length: 10 }, (_, i) => ({ userId: i + 1, nickname: 'P' + (i + 1) }));

// 1. Раздача ролей: фаза reveal, ознакомление
const state0 = mountainAul.createState(players, { tamadaCount: 1, mafiaCount: 2, revealSeconds: 30, stageSeconds: 20, daySeconds: 999 } as any);
check('старт в фазе раздачи', state0.phase === 'reveal' && state0.dayNumber === 0);

const pub0: any = mountainAul.getPublicView(state0);
check('ТВ: все ещё не ознакомились', pub0.ack?.readyCount === 0 && pub0.ack?.totalCount === 10);
check('ТВ: список не ознакомившихся = 10', pub0.ack?.waiting.length === 10);

const priv1: any = mountainAul.getPrivateView(state0, 1);
check('телефон: карта закрыта (ackSelf=false)', priv1.ackSelf === false);

// часть игроков ознакомилась — ночь ещё не началась
mountainAul.onAction(state0, 1, 'acknowledge');
mountainAul.onAction(state0, 2, 'acknowledge');
mountainAul.onAction(state0, 3, 'acknowledge');
check('после 3 из 10 — всё ещё раздача', state0.phase === 'reveal');

const roles = Object.values(state0.assignments);
check('тхамада назначен ровно 1', roles.filter(r => r === 'tamada').length === 1);
check('чужаков 2', roles.filter(r => r === 'mafia').length === 2);
check('всего ролей = 10', roles.length === 10);

const tamadaId = Number(Object.entries(state0.assignments).find(([, r]) => r === 'tamada')![0]);
const doctorId = Number(Object.entries(state0.assignments).find(([, r]) => r === 'doctor')![0]);
const commissarId = Number(Object.entries(state0.assignments).find(([, r]) => r === 'commissar')![0]);
const mistressId = Number(Object.entries(state0.assignments).find(([, r]) => r === 'mistress')![0]);
const mafiaIds = Object.entries(state0.assignments).filter(([, r]) => r === 'mafia').map(([id]) => Number(id));

// 2. Все ознакомились — ночь стартует мгновенно
for (const p of players) mountainAul.onAction(state0, p.userId, 'acknowledge');
check('после всех «Ознакомился» — ночь', state0.phase === 'night' && state0.dayNumber === 1);
check('первая стадия — чужаки', state0.nightStageOrder[0] === 'mafia');
check('порядок стадий: чужак,лекарь,следопыт,заговорщик', state0.nightStageOrder.join(',') === 'mafia,doctor,commissar,mistress');

const pubN: any = mountainAul.getPublicView(state0);
check('ТВ: стадия ночи с ожидающими', pubN.nightStage?.role === 'mafia' && pubN.nightStage?.pending.length === 2);

// чужак не может ходить вне своей стадии
let wrongTurn = false;
try { mountainAul.onAction(state0, doctorId, 'night_action', { targetId: 5 }); } catch (e: any) {
  wrongTurn = /не твой ход/.test(e.message);
}
check('ход вне очереди отклонён', wrongTurn);

// 3. Чужаки выбрали жертву — стадия завершилась мгновенно (без ожидания таймера)
// жертва — гарантированно мирный (не спец-роль), чтобы спец-роли дожили до второй ночи
const ids = players.map(p => p.userId);
const killTarget = ids.find(u =>
  ![...mafiaIds, doctorId, commissarId, mistressId, tamadaId].includes(u)
  && u !== doctorId && u !== commissarId && u !== mistressId)!;
mountainAul.onAction(state0, mafiaIds[0], 'night_action', { targetId: killTarget });
check('после первого чужака — стадия ещё активна', state0.phase === 'night' && state0.nightStageOrder[state0.nightStageIndex] === 'mafia');
mountainAul.onAction(state0, mafiaIds[1], 'night_action', { targetId: killTarget });
check('после второго чужака — стадия лекаря', state0.nightStageOrder[state0.nightStageIndex] === 'doctor');

// 4. Лекарь лечит (не жертву чужаков, иначе ночь «спокойная»), следопыт проверяет, заговорщик блокирует
const healTarget = ids.find(u => u !== killTarget)!;
mountainAul.onAction(state0, doctorId, 'night_action', { targetId: healTarget });
const checkTarget = ids.find(u => u !== commissarId && u !== doctorId)!;
mountainAul.onAction(state0, commissarId, 'night_action', { targetId: checkTarget });
// заговорщик не блокирует лекаря и следопыта (иначе срывёт их действия в тесте)
const blockTarget = ids.find(u => u !== mistressId && u !== doctorId && u !== commissarId)!;
mountainAul.onAction(state0, mistressId, 'night_action', { targetId: blockTarget });
check('после всех стадий — утро', state0.phase === 'morning' && state0.dayNumber === 1);
check('мирная жертва убита ночью', state0.deaths.some((d: any) => d.userId === killTarget));
check('лекарь запомнил цель', state0.lastHeal[doctorId] === healTarget);
const comRes = state0.checkResults[commissarId];
check('следопыт получил результат проверки', comRes?.length === 1 && comRes[0].targetId === checkTarget);

const privCom: any = mountainAul.getPrivateView(state0, commissarId);
check('телефон следопыта: результат проверки', privCom.checkResults?.length === 1 && privCom.checkResults[0].targetId === checkTarget);
const privM: any = mountainAul.getPrivateView(state0, mafiaIds[0]);
check('мафия видит напарника', privM.mafiaTeammates.length === 1 && privM.mafiaTeammates[0].userId === mafiaIds[1]);

// 5. Вторая ночь: повторное лечение той же цели отклонено
let cur = tickTo(state0, 'night');
// morning -> speeches -> day -> voting -> vote_result -> night
check('наступила вторая ночь', cur.phase === 'night' && cur.dayNumber === 2 && cur.nightStageOrder[cur.nightStageIndex] === 'mafia');
// чужаки пропускают ход (таймер стадии), лекарь ходит вторым
cur = mountainAul.onTick(cur, Date.now() + 999_000).state;
check('стадия лекаря во вторую ночь', cur.nightStageOrder[cur.nightStageIndex] === 'doctor');
let threw = false;
try { mountainAul.onAction(cur, doctorId, 'night_action', { targetId: healTarget }); } catch (e: any) {
  threw = /две ночи подряд/.test(e.message);
}
check('повторное лечение отклонено', threw);
const deadIds = cur.deaths.map((d: any) => d.userId);
const healTarget2 = cur.players.map((p: any) => p.userId)
  .filter((u: number) => u !== healTarget && !deadIds.includes(u))[0];
mountainAul.onAction(cur, doctorId, 'night_action', { targetId: healTarget2 });

// 6. Двойной голос тхамады: дойдём до голосования и проголосуем
let cur2 = tickTo(cur, 'voting');
// после лекаря: стадия следопыта -> заговорщика -> утро -> выступления -> день -> голосование
check('дошли до голосования', cur2.phase === 'voting');
const pubV: any = mountainAul.getPublicView(cur2);
check('ТВ видит не проголосовавших', Array.isArray(pubV.pendingVoters) && pubV.pendingVoters.length > 0);

const tamPriv: any = mountainAul.getPrivateView(cur2, tamadaId);
check('тхамада видит вес голоса 2', tamPriv.voteWeight === 2);

const alive = cur2.players.map((p: any) => p.userId).filter((u: number) => !cur2.deaths.some((d: any) => d.userId === u));
const voteTarget = alive.find((u: number) => u !== tamadaId)!;
for (const u of alive) {
  if (u === voteTarget) continue;
  mountainAul.onAction(cur2, u, 'vote', { targetId: voteTarget });
}
mountainAul.onAction(cur2, voteTarget, 'vote', { targetId: null });
check('фаза итога голосования', cur2.phase === 'vote_result');
const votesFor4 = cur2.lastVote?.votesByTarget[voteTarget] ?? 0;
const voters = alive.filter((u: number) => u !== voteTarget).length;
const bonus = alive.includes(tamadaId) && tamadaId !== voteTarget ? 1 : 0;
check(`двойной голос тхамады учтён (${votesFor4} = ${voters} + ${bonus})`, votesFor4 === voters + bonus);

// 7. Принудительный старт по таймеру: не все ознакомились
const st2 = mountainAul.createState(players.slice(0, 5), { revealSeconds: 10, stageSeconds: 15 } as any);
const forced = mountainAul.onTick(st2, Date.now() + 999_999).state;
check('таймер вышел — ночь стартует без отставших', forced.phase === 'night');

// 8. Результаты
const results = mountainAul.getResults(cur2);
check('results содержат survived/daysPlayed', results.every(r => typeof (r.stats as any).survived === 'boolean'));
check('версия 1.5.1', (mountainAul as any).version === '1.5.1');

console.log(fails === 0 ? '\nALL PASSED' : `\n${fails} FAILED`);
process.exit(fails === 0 ? 0 : 1);
