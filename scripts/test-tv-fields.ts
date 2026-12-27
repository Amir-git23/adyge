// Проверка новых полей ТВ: phraseCategory, phraseSeq, night_last_call, speech_last, роли выбывших
import * as aulMod from '../games/mountain_aul/index.ts';
const game: any = (aulMod as any).default?.default ?? (aulMod as any).default ?? aulMod;

let fails = 0;
function check(name: string, cond: boolean, extra = '') {
  console.log((cond ? 'OK  ' : 'FAIL') + ' ' + name + (extra ? ` [${extra}]` : ''));
  if (!cond) fails++;
}

const players = Array.from({ length: 6 }, (_, i) => ({ userId: i + 1, nickname: 'Горец' + (i + 1) }));

// 1. Старт: phraseCategory + phraseSeq в public view
let st = game.createState(players, { revealSeconds: 10, stageSeconds: 5, morningSeconds: 5, speechSeconds: 10, daySeconds: 10, votingSeconds: 10, voteResultSeconds: 5 } as any);
let pub = game.getPublicView(st);
check('phraseCategory на старте', pub.phraseCategory === 'reveal_start', pub.phraseCategory);
check('phraseSeq растёт', typeof pub.phraseSeq === 'number' && pub.phraseSeq >= 0, String(pub.phraseSeq));

// 2. Ознакомились все -> ночь; night_fall категория
for (const p of players) st = game.onAction(st, p.userId, 'acknowledge', {}).state;
check('после ознакомления — ночь', st.phase === 'night');
pub = game.getPublicView(st);
check('категория night_fall/stage_mafia', ['night_fall', 'stage_mafia'].includes(pub.phraseCategory), pub.phraseCategory);
const seqBefore = pub.phraseSeq;

// 3. night_last_call: стадия чужаков, цель не выбрана, осталось <=5с
check('стадия ночи активна', st.nightStageIndex >= 0, `idx=${st.nightStageIndex}`);
// не выполняем ночное действие: ждём lastCallKey
const phaseEndsAt = st.phaseEndsAt;
const t5 = phaseEndsAt - 4900; // 4.9 сек осталось
const r = game.onTick(st, t5);
st = r.state;
pub = game.getPublicView(st);
check('night_last_call сработал', pub.phraseCategory === 'night_last_call', pub.phraseCategory);
check('phraseSeq вырос после предупреждения', pub.phraseSeq > seqBefore, `${seqBefore} -> ${pub.phraseSeq}`);
// Приватность: фраза-предупреждение обращается к РОЛИ, а не к именам игроков
// (имя отставшего ночью раскрыло бы его роль всем зрителям ТВ)
check('фраза-предупреждение без имён — только роль', !/Горец/.test(pub.phrase) && /альмасты/i.test(pub.phrase), pub.phrase);

// 4. Выполняем действия ночи всех ролей -> утро: смерть/roles выбывших
function stageDo(state: any, role: string): any {
  const stage = state.nightStageOrder[state.nightStageIndex];
  if (stage !== role) return state;
  const members = state.players
    .map(p => p.userId)
    .filter(uid => state.assignments[uid] === role && !state.deaths.some(d => d.userId === uid));
  for (const uid of members) {
    const target = state.players.map(p => p.userId).find(x => x !== uid && !state.deaths.some(d => d.userId === x));
    const res = game.onAction(state, uid, 'night_action', { targetId: target });
    state = res.state;
  }
  return state;
}
for (const role of ['mafia', 'doctor', 'commissar', 'mistress']) st = stageDo(st, role);
// остаток ночи — тикаем дальше
let guard = 0;
while (st.phase === 'night' && guard++ < 10) st = game.onTick(st, Date.now() + 999_000).state;
check('утро наступило', st.phase === 'morning');
pub = game.getPublicView(st);
if (st.lastNight && st.lastNight.deaths.length > 0) {
  // Тёмный субтитр: смерть раскрывается всем одновременно через ~2.5с — ждём (синхронно)
  const until = Date.now() + 2800;
  while (Date.now() < until) {}
  pub = game.getPublicView(st);
  const d = pub.dead[0];
  check('выбывший несёт roleName/roleEmoji/isMafia', d && typeof d.roleName === 'string' && typeof d.roleEmoji === 'string' && typeof d.isMafia === 'boolean', JSON.stringify(d));
} else {
  console.log('OK   мирная ночь — роли выбывших проверяются позже');
}

// 5. Выступления: последнему — категория speech_last
//    прогоняем выступления через onAction speech_done
guard = 0;
while (st.phase === 'morning' && guard++ < 10) st = game.onTick(st, Date.now() + 999_000).state;
check('фаза выступлений', st.phase === 'speeches' || st.phase === 'day', st.phase);
if (st.phase === 'speeches') {
  let idx = 0;
  while (st.phase === 'speeches' && idx++ < 20) {
    const speakerId = st.speechOrder[st.speechIndex];
    const res = game.onAction(st, speakerId, 'speech_done', {});
    st = res.state;
  }
  check('выступления завершились -> день', st.phase === 'day', st.phase);
  pub = game.getPublicView(st);
  check('последняя фраза — speech_last или day_start', ['speech_last', 'day_start'].includes(pub.phraseCategory), pub.phraseCategory);
}

// 6. Голосование: фраза voting_start, голосование до конца, роли выбывшего
guard = 0;
while (st.phase === 'day' && guard++ < 10) st = game.onTick(st, Date.now() + 999_000).state;
check('фаза голосования', st.phase === 'voting', st.phase);
pub = game.getPublicView(st);
check('категория voting_start', pub.phraseCategory === 'voting_start', pub.phraseCategory);
// голосуем все за первого живого (кроме него самого)
const alive = st.players.map(p => p.userId).filter(uid => !st.deaths.some(d => d.userId === uid));
guard = 0;
for (const uid of alive) {
  if (!(uid in st.votes)) {
    const target = alive.find(x => x !== uid);
    const res = game.onAction(st, uid, 'vote', { targetId: target });
    st = res.state;
  }
}
check('голосование разрешено -> итог', st.phase === 'vote_result', st.phase);
pub = game.getPublicView(st);
if (pub.dead.length > 0) {
  const d = pub.dead.find((x: any) => x.cause === 'vote') || pub.dead[0];
  check('роль выбывшего в итоговом экране', typeof d.roleName === 'string' && typeof d.roleEmoji === 'string', JSON.stringify(d));
}

console.log(fails === 0 ? '\nВСЕ НОВЫЕ ПОЛЯ РАБОТАЮТ ✓' : `\nПРОВАЛОВ: ${fails}`);
process.exit(fails === 0 ? 0 : 1);
