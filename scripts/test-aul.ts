// Смоук-тест игровой логики mountain_aul (запуск: pnpm --filter server exec tsx ../../scripts/test-aul.ts)
// Простой сценарий: роли, приватные виды, ночь, запрет повторного лечения, двойной голос тхамады.
import mountainAul from '../games/mountain_aul/index.ts';

let fails = 0;
function check(name: string, cond: boolean) {
  console.log((cond ? 'OK  ' : 'FAIL') + ' ' + name);
  if (!cond) fails++;
}

const players = Array.from({ length: 8 }, (_, i) => ({ userId: i + 1, nickname: 'P' + (i + 1) }));

// 1. Роли с тхамадой
const state0 = mountainAul.createState(players, { tamadaCount: 1, mafiaCount: 2, revealSeconds: 5, daySeconds: 999, nightSeconds: 999 } as any);
// раздача ролей -> ночь
const state = mountainAul.onTick(state0, Date.now() + 999_000).state;
check('после раздачи настала ночь', state.phase === 'night' && state.dayNumber === 1);
const roles = Object.values(state.assignments);
check('тхамада назначен ровно 1', roles.filter(r => r === 'tamada').length === 1);
check('чужаков 2', roles.filter(r => r === 'mafia').length === 2);
check('всего ролей = 8', roles.length === 8);
check('версия 1.1.0', (mountainAul as any).version === '1.1.0');

const tamadaId = Number(Object.entries(state.assignments).find(([, r]) => r === 'tamada')![0]);
const doctorId = Number(Object.entries(state.assignments).find(([, r]) => r === 'doctor')![0]);
const mafiaIds = Object.entries(state.assignments).filter(([, r]) => r === 'mafia').map(([id]) => Number(id));

// 2. Private view: тхамада видит двойной голос
const tvPriv: any = mountainAul.getPrivateView(state, tamadaId);
check('тхамада видит вес голоса 2', tvPriv.voteWeight === 2);

// 3. Мафия видит напарника
const mPriv: any = mountainAul.getPrivateView(state, mafiaIds[0]);
check('мафия видит напарников', mPriv.mafiaTeammates.length === 1 && mPriv.mafiaTeammates[0].userId === mafiaIds[1]);

// 4. Ночь: лекарь лечит P1, мафия бьёт P2
mountainAul.onAction(state, doctorId, 'night_action', { targetId: 1 });
for (const m of mafiaIds) mountainAul.onAction(state, m, 'night_action', { targetId: 2 });

let st = mountainAul.onTick(state, Date.now() + 999_000).state;
check('утро после первой ночи', st.phase === 'morning' && st.dayNumber === 1);
check('P2 убит ночью', st.deaths.some((d: any) => d.userId === 2));
check('лекарь запомнил цель', st.lastHeal[doctorId] === 1);

// 5. Следующая ночь: повторное лечение отклонено
let cur = st;
for (let i = 0; i < 4; i++) cur = mountainAul.onTick(cur, Date.now() + 999_000).state;
check('после дня наступила ночь', cur.phase === 'night' && cur.dayNumber === 2);
let threw = false;
try {
  mountainAul.onAction(cur, doctorId, 'night_action', { targetId: 1 });
} catch (e: any) {
  threw = /две ночи подряд/.test(e.message);
}
check('повторное лечение той же цели отклонено', threw);

// 6. Двойной голос тхамады на голосовании
// от ночи №2 прокручиваем: ночь -> утро -> день -> голосование
let cur2 = cur;
for (let i = 0; i < 3; i++) cur2 = mountainAul.onTick(cur2, Date.now() + 999_000).state;
check('дошли до голосования', cur2.phase === 'voting');
const alive = cur2.players.map((p: any) => p.userId).filter((u: number) => !cur2.deaths.some((d: any) => d.userId === u));
// проголосуем все живые против P4 (P4 воздержался)
for (const u of alive) {
  if (u === 4) continue;
  mountainAul.onAction(cur2, u, 'vote', { targetId: 4 });
}
mountainAul.onAction(cur2, 4, 'vote', { targetId: null });
check('фаза итога голосования', cur2.phase === 'vote_result');
const votesFor4 = cur2.lastVote?.votesByTarget[4] ?? 0;
const voters = alive.filter((u: number) => u !== 4).length;
const bonus = alive.includes(tamadaId) && tamadaId !== 4 ? 1 : 0;
check(`двойной голос тхамады учтён (${votesFor4} = ${voters} голосов + ${bonus} бонус)`, votesFor4 === voters + bonus);

// 7. getResults: survived проставлен
const results = mountainAul.getResults(cur2);
check('results содержат survived/daysPlayed', results.every(r => typeof (r.stats as any).survived === 'boolean'));

console.log(fails === 0 ? '\nALL PASSED' : `\n${fails} FAILED`);
process.exit(fails === 0 ? 0 : 1);
