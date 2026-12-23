// Тест оценщика триггерных достижений (без БД — чистые чекеры)
import { MATCH_CHECKERS } from '../server/src/achievements/match.ts';

const ctx = (over: any = {}) => ({
  gameModuleId: 'mountain_aul',
  playerCount: 8,
  winner: 'town',
  players: [
    { userId: 1, role: 'doctor', team: 'town', survived: true, deathDay: null, deathCause: null, exiledByVote: false },
    { userId: 2, role: 'commissar', team: 'town', survived: true, deathDay: null, deathCause: null, exiledByVote: false },
    { userId: 3, role: 'mistress', team: 'town', survived: true, deathDay: null, deathCause: null, exiledByVote: false },
    { userId: 4, role: 'tamada', team: 'town', survived: true, deathDay: null, deathCause: null, exiledByVote: false },
    { userId: 5, role: 'civilian', team: 'town', survived: true, deathDay: null, deathCause: null, exiledByVote: false },
    { userId: 6, role: 'civilian', team: 'town', survived: true, deathDay: null, deathCause: null, exiledByVote: false },
    { userId: 7, role: 'mafia', team: 'mafia', survived: true, deathDay: null, deathCause: null, exiledByVote: false },
    { userId: 8, role: 'mafia', team: 'mafia', survived: true, deathDay: null, deathCause: null, exiledByVote: false },
  ],
  nights: [],
  votes: [],
  checks: {},
  ...over,
});

let pass = 0, fail = 0;
function check(code: string, c: any, me: number, expect: boolean, label: string) {
  const got = MATCH_CHECKERS[code](c, c.players.find((p: any) => p.userId === me));
  const ok = got === expect;
  if (ok) pass++; else { fail++; console.log(`FAIL ${label}: expected ${expect}, got ${got}`); }
}

// ─ healer_invisible: 3 разных спасения, без повторов лечений
{
  const c = ctx({
    nights: [
      { dayNumber: 1, mafiaActions: [{ id: 7, target: 5, blocked: false }], doctorActions: [{ id: 1, target: 5, blocked: false }], mistressActions: [], commissarActions: [{ id: 2, target: 7, blocked: false }], killTarget: 5, killed: null, saved: true },
      { dayNumber: 2, mafiaActions: [{ id: 7, target: 6, blocked: false }], doctorActions: [{ id: 1, target: 6, blocked: false }], mistressActions: [], commissarActions: [], killTarget: 6, killed: null, saved: true },
      { dayNumber: 3, mafiaActions: [{ id: 8, target: 1, blocked: false }], doctorActions: [{ id: 1, target: 1, blocked: false }], mistressActions: [], commissarActions: [], killTarget: 1, killed: null, saved: true },
    ],
  });
  check('aul_healer_invisible', c, 1, true, 'healer 3 distinct saves');
  // повтор лечения той же цели
  const c2 = ctx({
    nights: [
      { dayNumber: 1, mafiaActions: [{ id: 7, target: 5, blocked: false }], doctorActions: [{ id: 1, target: 5, blocked: false }], mistressActions: [], commissarActions: [], killTarget: 5, killed: null, saved: true },
      { dayNumber: 2, mafiaActions: [{ id: 7, target: 5, blocked: false }], doctorActions: [{ id: 1, target: 5, blocked: false }], mistressActions: [], commissarActions: [], killTarget: 5, killed: null, saved: true },
      { dayNumber: 3, mafiaActions: [{ id: 8, target: 6, blocked: false }], doctorActions: [{ id: 1, target: 6, blocked: false }], mistressActions: [], commissarActions: [], killTarget: 6, killed: null, saved: true },
    ],
  });
  check('aul_healer_invisible', c2, 1, false, 'healer repeated heal target');
  // 2 спасения — мало
  const c3 = ctx({ nights: c.nights.slice(0, 2) });
  check('aul_healer_invisible', c3, 1, false, 'healer only 2 saves');
}

// ─ tracker_no_miss: проверка в 1-ю ночь, не голосовал за чужака, чужак изгнан
{
  const c = ctx({
    nights: [
      { dayNumber: 1, mafiaActions: [{ id: 7, target: 5, blocked: false }], doctorActions: [], mistressActions: [], commissarActions: [{ id: 2, target: 7, blocked: false }], killTarget: 5, killed: 5, saved: false },
    ],
    votes: [
      { dayNumber: 1, cast: { 1: 7, 2: 8, 3: 7, 4: 7, 5: null, 6: 7, 7: 8, 8: 5 }, eliminated: 7, unanimous: false, eliminatedRole: 'mafia', eliminatedTeam: 'mafia' },
      { dayNumber: 2, cast: { 1: 8, 2: 8, 3: 8, 4: 8, 5: 8, 6: 8, 8: 1 }, eliminated: 8, unanimous: false, eliminatedRole: 'mafia', eliminatedTeam: 'mafia' },
    ],
  });
  check('aul_tracker_no_miss', c, 2, true, 'tracker no-miss ok');
  // следопыт голосовал за этого чужака — не даётся
  const c2 = ctx({
    nights: c.nights,
    votes: [
      { dayNumber: 1, cast: { 1: 7, 2: 7, 3: 7, 4: 7, 5: null, 6: 7, 7: 8, 8: 5 }, eliminated: 7, unanimous: false, eliminatedRole: 'mafia', eliminatedTeam: 'mafia' },
    ],
  });
  check('aul_tracker_no_miss', c2, 2, false, 'tracker voted against mafia');
}

// ─ tamada_dictator: два единогласных изгнания подряд, оба чужаки
{
  const c = ctx({
    votes: [
      { dayNumber: 1, cast: { 1: 7, 2: 7, 3: 7, 4: 7, 5: 7, 6: 7, 7: 8, 8: 5 }, eliminated: 7, unanimous: true, eliminatedRole: 'mafia', eliminatedTeam: 'mafia' },
      { dayNumber: 2, cast: { 1: 8, 2: 8, 3: 8, 4: 8, 5: 8, 6: 8, 8: 1 }, eliminated: 8, unanimous: true, eliminatedRole: 'mafia', eliminatedTeam: 'mafia' },
    ],
  });
  check('aul_tamada_dictator', c, 4, true, 'tamada dictator ok');
  // второе изгнание — мирный
  const c2 = ctx({
    votes: [
      { dayNumber: 1, cast: { 1: 7, 2: 7, 3: 7, 4: 7, 5: 7, 6: 7, 7: 8, 8: 5 }, eliminated: 7, unanimous: true, eliminatedRole: 'mafia', eliminatedTeam: 'mafia' },
      { dayNumber: 2, cast: { 1: 5, 2: 5, 3: 5, 4: 5, 5: 1, 6: 5, 8: 1 }, eliminated: 5, unanimous: true, eliminatedRole: 'civilian', eliminatedTeam: 'town' },
    ],
  });
  check('aul_tamada_dictator', c2, 4, false, 'tamada second exile civilian');
}

// ─ plotter_invisible: заговорщик без проверок и голосов, активный, победа
{
  const c = ctx({
    nights: [{ dayNumber: 1, mafiaActions: [{ id: 7, target: 5, blocked: false }], doctorActions: [], mistressActions: [{ id: 3, target: 8 }], commissarActions: [{ id: 2, target: 6, blocked: false }], killTarget: 5, killed: 5, saved: false }],
    votes: [
      { dayNumber: 1, cast: { 1: 7, 2: 7, 3: 7, 4: 7, 5: null, 6: 7, 7: 8, 8: 5 }, eliminated: 7, unanimous: false, eliminatedRole: 'mafia', eliminatedTeam: 'mafia' },
      { dayNumber: 2, cast: { 1: 8, 2: 8, 3: 8, 4: 8, 5: 8, 6: 8, 8: 1 }, eliminated: 8, unanimous: false, eliminatedRole: 'mafia', eliminatedTeam: 'mafia' },
    ],
  });
  check('aul_plotter_invisible', c, 3, true, 'plotter invisible ok');
  const c2 = ctx({ ...c, checks: { 2: [{ targetId: 3, isMafia: false, dayNumber: 1 }] } });
  check('aul_plotter_invisible', c2, 3, false, 'plotter was checked');
}

// ─ no_one_left: ни один мирный не погиб
{
  const c = ctx({ nights: [], votes: [
    { dayNumber: 1, cast: { 1: 7, 2: 7, 3: 7, 4: 7, 5: 7, 6: 7, 7: 8, 8: 5 }, eliminated: 7, unanimous: false, eliminatedRole: 'mafia', eliminatedTeam: 'mafia' },
    { dayNumber: 2, cast: { 1: 8, 2: 8, 3: 8, 4: 8, 5: 8, 6: 8, 8: 1 }, eliminated: 8, unanimous: false, eliminatedRole: 'mafia', eliminatedTeam: 'mafia' },
  ] });
  check('aul_no_one_left', c, 5, true, 'no one left ok');
  const c2 = ctx({ ...c, players: c.players.map((p: any) => p.userId === 5 ? { ...p, deathDay: 1, deathCause: 'mafia', survived: false } : p) });
  check('aul_no_one_left', c2, 5, false, 'civilian died');
}

// ─ clean_job: чужаки победили, никто не изгнан, убийства не блокированы
{
  const c = ctx({
    winner: 'mafia',
    nights: [
      { dayNumber: 1, mafiaActions: [{ id: 7, target: 5, blocked: false }], doctorActions: [], mistressActions: [{ id: 3, target: 4 }], commissarActions: [], killTarget: 5, killed: 5, saved: false },
      { dayNumber: 2, mafiaActions: [{ id: 7, target: 6, blocked: false }], doctorActions: [], mistressActions: [{ id: 3, target: 4 }], commissarActions: [], killTarget: 6, killed: 6, saved: false },
    ],
    votes: [
      { dayNumber: 1, cast: { 1: 4, 2: 4, 3: 4, 4: 1, 5: null, 6: 4 }, eliminated: 4, unanimous: false, eliminatedRole: 'mistress', eliminatedTeam: 'town' },
    ],
    players: [
      { userId: 1, role: 'doctor', team: 'town', survived: false, deathDay: 2, deathCause: 'mafia', exiledByVote: false },
      { userId: 2, role: 'commissar', team: 'town', survived: false, deathDay: 3, deathCause: 'mafia', exiledByVote: false },
      { userId: 3, role: 'mistress', team: 'town', survived: false, deathDay: 1, deathCause: 'vote', exiledByVote: true },
      { userId: 4, role: 'tamada', team: 'town', survived: false, deathDay: 1, deathCause: 'vote', exiledByVote: true },
      { userId: 5, role: 'civilian', team: 'town', survived: false, deathDay: 1, deathCause: 'mafia', exiledByVote: false },
      { userId: 6, role: 'civilian', team: 'town', survived: false, deathDay: 2, deathCause: 'mafia', exiledByVote: false },
      { userId: 7, role: 'mafia', team: 'mafia', survived: true, deathDay: null, deathCause: null, exiledByVote: false },
      { userId: 8, role: 'mafia', team: 'mafia', survived: true, deathDay: null, deathCause: null, exiledByVote: false },
    ],
  });
  check('aul_clean_job', c, 7, true, 'clean job ok');
  // заговорщик перехватил убийство (все чужаки с выбором заблокированы)
  const c2 = ctx({
    ...c,
    nights: [
      { dayNumber: 1, mafiaActions: [{ id: 7, target: 5, blocked: true }], doctorActions: [], mistressActions: [{ id: 3, target: 7 }], commissarActions: [], killTarget: null, killed: null, saved: false },
      { dayNumber: 2, mafiaActions: [{ id: 7, target: 6, blocked: false }], doctorActions: [], mistressActions: [{ id: 3, target: 4 }], commissarActions: [], killTarget: 6, killed: 6, saved: false },
    ],
  });
  check('aul_clean_job', c2, 7, false, 'kill was blocked');
}

// ─ sync_volley: убили лечимого, лекарь был заблокирован заговорщиком
{
  const c = ctx({
    winner: 'mafia',
    nights: [
      { dayNumber: 1, mafiaActions: [{ id: 7, target: 5, blocked: false }], doctorActions: [{ id: 1, target: 5, blocked: true }], mistressActions: [{ id: 3, target: 1 }], commissarActions: [], killTarget: 5, killed: 5, saved: false },
    ],
    players: [
      { userId: 1, role: 'doctor', team: 'town', survived: false, deathDay: 3, deathCause: 'mafia', exiledByVote: false },
      { userId: 2, role: 'commissar', team: 'town', survived: false, deathDay: 2, deathCause: 'mafia', exiledByVote: false },
      { userId: 3, role: 'mistress', team: 'town', survived: false, deathDay: 3, deathCause: 'vote', exiledByVote: true },
      { userId: 4, role: 'tamada', team: 'town', survived: false, deathDay: 2, deathCause: 'mafia', exiledByVote: false },
      { userId: 5, role: 'civilian', team: 'town', survived: false, deathDay: 1, deathCause: 'mafia', exiledByVote: false },
      { userId: 6, role: 'civilian', team: 'town', survived: false, deathDay: 2, deathCause: 'mafia', exiledByVote: false },
      { userId: 7, role: 'mafia', team: 'mafia', survived: true, deathDay: null, deathCause: null, exiledByVote: false },
      { userId: 8, role: 'mafia', team: 'mafia', survived: true, deathDay: null, deathCause: null, exiledByVote: false },
    ],
    votes: [
      { dayNumber: 3, cast: { 7: 3, 8: 3, 1: 3, 2: 3, 4: 3, 3: 7, 5: 3, 6: 3 }, eliminated: 3, unanimous: false, eliminatedRole: 'mistress', eliminatedTeam: 'town' },
    ],
  });
  check('aul_sync_volley', c, 7, true, 'sync volley ok');
}

// ─ silent_night: два перехвата убийств, не проверен, мирные победили
{
  const c = ctx({
    nights: [
      { dayNumber: 1, mafiaActions: [{ id: 7, target: 5, blocked: true }], doctorActions: [], mistressActions: [{ id: 3, target: 7 }], commissarActions: [{ id: 2, target: 6, blocked: false }], killTarget: null, killed: null, saved: false },
      { dayNumber: 2, mafiaActions: [{ id: 8, target: 6, blocked: true }], doctorActions: [], mistressActions: [{ id: 3, target: 8 }], commissarActions: [], killTarget: null, killed: null, saved: false },
    ],
    votes: [
      { dayNumber: 1, cast: { 1: 7, 2: 7, 3: 7, 4: 7, 5: 7, 6: 7, 7: 8, 8: 5 }, eliminated: 7, unanimous: false, eliminatedRole: 'mafia', eliminatedTeam: 'mafia' },
      { dayNumber: 2, cast: { 1: 8, 2: 8, 3: 8, 4: 8, 5: 8, 6: 8, 8: 1 }, eliminated: 8, unanimous: false, eliminatedRole: 'mafia', eliminatedTeam: 'mafia' },
    ],
  });
  check('aul_silent_night', c, 3, true, 'silent night ok');
  const c2 = ctx({ ...c, nights: [c.nights[0]] });
  check('aul_silent_night', c2, 3, false, 'silent night only one block');
}

// ─ last_night: финальная ночь с блоком + изгнание на след. день
{
  const c = ctx({
    nights: [
      { dayNumber: 1, mafiaActions: [{ id: 7, target: 5, blocked: false }], doctorActions: [], mistressActions: [{ id: 3, target: 4 }], commissarActions: [], killTarget: 5, killed: 5, saved: false },
      { dayNumber: 2, mafiaActions: [{ id: 8, target: 6, blocked: true }], doctorActions: [], mistressActions: [{ id: 3, target: 8 }], commissarActions: [], killTarget: null, killed: null, saved: false },
    ],
    votes: [
      { dayNumber: 1, cast: { 1: 7, 2: 7, 3: 7, 4: 7, 5: null, 6: 7, 7: 8, 8: 5 }, eliminated: 7, unanimous: false, eliminatedRole: 'mafia', eliminatedTeam: 'mafia' },
      { dayNumber: 2, cast: { 1: 8, 2: 8, 3: 8, 4: 8, 5: 8, 6: 8, 8: 1 }, eliminated: 8, unanimous: false, eliminatedRole: 'mafia', eliminatedTeam: 'mafia' },
    ],
  });
  check('aul_last_night', c, 3, true, 'last night ok');
  check('aul_last_night', c, 2, false, 'commissar not mistress');
}

// ─ perfect_night
{
  const c = ctx({
    nights: [
      { dayNumber: 1, mafiaActions: [{ id: 7, target: 5, blocked: false }, { id: 8, target: 5, blocked: true }], doctorActions: [{ id: 1, target: 5, blocked: false }], mistressActions: [{ id: 3, target: 8 }], commissarActions: [{ id: 2, target: 7, blocked: false }], killTarget: 5, killed: null, saved: true },
    ],
    votes: [
      { dayNumber: 1, cast: { 1: 7, 2: 7, 3: 7, 4: 7, 5: 7, 6: 7, 7: 8, 8: 5 }, eliminated: 7, unanimous: false, eliminatedRole: 'mafia', eliminatedTeam: 'mafia' },
    ],
  });
  check('aul_perfect_night', c, 5, true, 'perfect night civilian ok');
}

// ─ минимальный порог игроков: 7 < 8 — ничего не выдаётся
{
  const c = ctx({
    playerCount: 7,
    nights: [
      { dayNumber: 1, mafiaActions: [{ id: 7, target: 5, blocked: false }], doctorActions: [{ id: 1, target: 5, blocked: false }], mistressActions: [], commissarActions: [], killTarget: 5, killed: null, saved: true },
      { dayNumber: 2, mafiaActions: [{ id: 7, target: 6, blocked: false }], doctorActions: [{ id: 1, target: 6, blocked: false }], mistressActions: [], commissarActions: [], killTarget: 6, killed: null, saved: true },
      { dayNumber: 3, mafiaActions: [{ id: 8, target: 1, blocked: false }], doctorActions: [{ id: 1, target: 1, blocked: false }], mistressActions: [], commissarActions: [], killTarget: 1, killed: null, saved: true },
    ],
  });
  check('aul_healer_invisible', c, 1, false, 'min players guard');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
