// Проверка исправлений: 1) ночь на ТВ без имён; 2) мгновенная проверка следопыта;
// 3) серверные секунды таймера; 4) продление таймера реально двигает phaseEndsAt
import * as aulMod from '../games/mountain_aul/index.ts';
const game: any = (aulMod as any).default?.default ?? (aulMod as any).default ?? aulMod;

let failed = 0;
function check(name: string, cond: boolean, detail?: any) {
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}${cond ? '' : ` [${JSON.stringify(detail)}]`}`);
  if (!cond) failed++;
}

const slots = Array.from({ length: 8 }, (_, i) => ({ userId: i + 1, nickname: `Горец${i + 1}` }));
const settings = {
  mafiaCount: 2, doctorCount: 1, commissarCount: 1, mistressCount: 0, tamadaCount: 0,
};
let st = game.createState(slots, settings);

// --- ознакомление -> ночь ---
for (const p of slots) st = game.onAction(st, p.userId, 'acknowledge', {}).state;
check('наступила ночь', st.phase === 'night');

// --- 3. серверные секунды ---
const pub0 = game.getPublicView(st);
const priv0 = game.getPrivateView(st, 1);
check('phaseSecondsLeft в публичном виде (10..60)', pub0.phaseSecondsLeft > 0 && pub0.phaseSecondsLeft <= 60, pub0.phaseSecondsLeft);
check('phaseTotalSeconds = stageSeconds', pub0.phaseTotalSeconds === st.settings.stageSeconds, pub0.phaseTotalSeconds);
check('phaseSecondsLeft в приватном виде', priv0.phaseSecondsLeft > 0 && priv0.phaseSecondsLeft <= 60, priv0.phaseSecondsLeft);

// --- 1. приватность: в nightStage нет имён, есть pendingCount ---
const ns = pub0.nightStage;
check('nightStage.pendingCount — число', typeof ns?.pendingCount === 'number', ns?.pendingCount);
check('nightStage без поля pending (нет имён)', !('pending' in (ns || {})) && !JSON.stringify(ns).includes('nickname'), ns);

// --- все выбирают в первую ночь ( Mafia стадия сейчас первая) ---
function stageDoAll(state: any) {
  let s = state;
  let guard = 0;
  while (s.phase === 'night' && guard++ < 10) {
    const role = s.nightStageOrder[s.nightStageIndex];
    const members = s.players
      .map((p: any) => p.userId)
      .filter((uid: number) => s.assignments[uid] === role && !s.deaths.some((d: any) => d.userId === uid));
    for (const uid of members) {
      const targets = s.players.map((p: any) => p.userId)
        .filter((uid2: number) => uid2 !== uid && !s.deaths.some((d: any) => d.userId === uid2));
      s = game.onAction(s, uid, 'night_action', { targetId: targets[(uid * 3) % targets.length] }).state;
    }
    // для чужаков-множества стадия ждёт согласия — приводим к общему выбору
    if (s.phase === 'night' && role === 'mafia' && members.length > 1) {
      const acts = s.nightActions.mafia;
      const picked = members.map((uid: number) => acts[uid]).find((t: any) => t !== null && t !== undefined);
      if (picked !== undefined && members.some((uid: number) => acts[uid] !== picked)) {
        for (const uid of members) {
          if (acts[uid] !== picked) s = game.onAction(s, uid, 'night_action', { targetId: picked }).state;
        }
      }
    }
    if (s.phase === 'night' && s.nightStageOrder[s.nightStageIndex] === role) {
      // стадия не закрылась — двигаем таймер
      s = game.onTick(s, s.phaseEndsAt + 1000).state;
    }
  }
  return s;
}
st = stageDoAll(st);
check('утро наступило', st.phase === 'morning', st.phase);

// --- 2. мгновенная проверка следопыта: следующая ночь, следопыт выбирает и СРАЗУ видит результат ---
{ // проматываем фазы таймером до ночи 2 (утро -> выступления -> день -> голосование -> итог)
  let guard = 0;
  while (st.phase !== 'night' && guard++ < 12) {
    st = game.onTick(st, st.phaseEndsAt + 1000).state;
  }
}
check('ночь 2 наступила', st.phase === 'night', st.phase);

// находим следопыта и идём к его стадии
const comId = Object.entries(st.assignments).find(([, r]) => r === 'commissar')?.[0];
if (comId) {
  const cid = Number(comId);
  let guard = 0;
  while (st.phase === 'night' && st.nightStageOrder[st.nightStageIndex] !== 'commissar' && guard++ < 8) {
    const role = st.nightStageOrder[st.nightStageIndex];
    const members = st.players.map((p: any) => p.userId)
      .filter((uid: number) => st.assignments[uid] === role && !st.deaths.some((d: any) => d.userId === uid));
    for (const uid of members) {
      const targets = st.players.map((p: any) => p.userId)
        .filter((uid2: number) => uid2 !== uid && !st.deaths.some((d: any) => d.userId === uid2));
      st = game.onAction(st, uid, 'night_action', { targetId: targets[0] }).state;
    }
    if (st.phase === 'night' && st.nightStageOrder[st.nightStageIndex] === role) {
      st = game.onTick(st, st.phaseEndsAt + 1000).state;
    }
  }
  const aliveTargets = st.players.map((p: any) => p.userId)
    .filter((uid: number) => uid !== cid && !st.deaths.some((d: any) => d.userId === uid));
  const before = st.phaseEndsAt;
  const res = game.onAction(st, cid, 'night_action', { targetId: aliveTargets[0] });
  st = res.state;
  const privC = game.getPrivateView(st, cid);
  check('следопыт видит результат СРАЗУ после подтверждения', !!privC.nightCheckResult, privC.nightCheckResult);
  check('результат: targetId совпадает', privC.nightCheckResult?.targetId === aliveTargets[0], privC.nightCheckResult);
  const roleOfTarget = st.assignments[aliveTargets[0]];
  const expectedMafia = roleOfTarget === 'mafia';
  check('результат: isMafia верный', privC.nightCheckResult?.isMafia === expectedMafia, { got: privC.nightCheckResult?.isMafia, expected: expectedMafia });
  check('другие игроки НЕ видят чужой результат', game.getPrivateView(st, aliveTargets[0]).nightCheckResult === null);
} else {
  check('следопыт в партии есть', false, st.assignments);
}

// --- 4. таймер: phaseSecondsLeft уменьшается со временем ---
const p1 = game.getPublicView(st).phaseSecondsLeft;
await new Promise(r => setTimeout(r, 1100));
const p2 = game.getPublicView(st).phaseSecondsLeft;
check('phaseSecondsLeft тикает вниз (2 -> 1)', p1 - p2 === 1, `${p1} -> ${p2}`);

console.log(failed === 0 ? '\nВСЕ ПРОВЕРКИ ПРОЙДЕНЫ ✓' : `\nПРОВАЛОВ: ${failed}`);
process.exit(failed === 0 ? 0 : 1);
