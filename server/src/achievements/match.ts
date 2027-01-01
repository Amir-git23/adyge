// ─── Триггерные достижения за один матч ──────────────────────────────────────
// Оцениваются на сервере при финише матча по контексту модуля игры
// (getMatchContext). Правила по ТЗ:
//  • только один матч, без накопления;
//  • только при 8+ игроках;
//  • только при победе нужной стороны;
//  • условие скрыто до получения;
//  • не засчитывать, если роль была неактивна или игрок выбыл до ключевого события;
//  • не давать за повтор одного и того же действия с одной и той же целью.

import { db, now } from '../db/db.ts';
import { credit } from '../economy/wallet.ts';
import { achRarityByCode } from './defs.ts';

// ─── Контекст матча (построен модулем игры) ─────────────────────────────────

interface CtxPlayer {
  userId: number;
  role: string;
  team: 'town' | 'mafia';
  survived: boolean;
  deathDay: number | null;
  deathCause: 'mafia' | 'vote' | null;
  exiledByVote: boolean;
  // «Танки»: статистика игрока за бой (в контексте аула отсутствует, вместо числа — 0)
  place?: number;
  draw?: boolean;
  kills?: number;
  deaths?: number;
  captures?: number;
  bestStreak?: number;
  firstBlood?: number;
  revenges?: number;
  ricochetKills?: number;
  ramKills?: number;
}

interface NightActionRec { id: number; target: number; blocked: boolean }

interface CtxNight {
  dayNumber: number;
  mafiaActions: NightActionRec[];
  doctorActions: NightActionRec[];
  mistressActions: Array<{ id: number; target: number }>;
  commissarActions: NightActionRec[];
  killTarget: number | null;
  killed: number | null;
  saved: boolean;
}

interface CtxVote {
  dayNumber: number;
  cast: Record<number, number | null>;
  eliminated: number | null;
  unanimous: boolean;
  eliminatedRole: string | null;
  eliminatedTeam: 'town' | 'mafia' | null;
}

export interface MatchContext {
  gameModuleId: string;
  playerCount: number;
  winner: 'town' | 'mafia' | null;
  players: CtxPlayer[];
  nights: CtxNight[];
  votes: CtxVote[];
  checks: Record<number, Array<{ targetId: number; isMafia: boolean; dayNumber: number }>>;
}

export interface MatchAchievementUnlock {
  userId: number;
  achievementId: number;
  code: string;
  name: string;
  description: string | null;
  rarity: string;
  rarityName: string;
  rarityColor: string;
  icon: string | null;
  currency: number;
  matchId: number;
}

type Checker = (ctx: MatchContext, me: CtxPlayer) => boolean;

// ─── Помощники ───────────────────────────────────────────────────────────────

const MIN_PLAYERS = 8;

function roleOf(ctx: MatchContext, uid: number): string | null {
  return ctx.players.find(p => p.userId === uid)?.role ?? null;
}

function teamOf(ctx: MatchContext, uid: number): 'town' | 'mafia' | null {
  return ctx.players.find(p => p.userId === uid)?.team ?? null;
}

/** Жив на начало ночи N (смерть в эту же ночь — ещё жив в её начале) */
function aliveAtNight(ctx: MatchContext, uid: number, day: number): boolean {
  const p = ctx.players.find(x => x.userId === uid);
  if (!p) return false;
  return p.deathDay === null || p.deathDay >= day;
}

/** Жив на дневном голосовании дня N */
function aliveAtVote(ctx: MatchContext, uid: number, day: number): boolean {
  const p = ctx.players.find(x => x.userId === uid);
  if (!p) return false;
  return p.deathDay === null || p.deathDay > day
    || (p.deathDay === day && p.deathCause === 'vote');
}

/** Голоса, отданные игроком: [{day, target}] */
function votesCastBy(ctx: MatchContext, uid: number): Array<{ day: number; target: number }> {
  const out: Array<{ day: number; target: number }> = [];
  for (const v of ctx.votes) {
    const t = v.cast[uid];
    if (t !== null && t !== undefined) out.push({ day: v.dayNumber, target: t });
  }
  return out;
}

/** Получал ли игрок голоса на голосованиях */
function receivedAnyVote(ctx: MatchContext, uid: number): boolean {
  return ctx.votes.some(v =>
    Object.values(v.cast).some(t => t === uid));
}

/** Попадал ли игрок под проверку следопыта */
function wasChecked(ctx: MatchContext, uid: number): boolean {
  for (const list of Object.values(ctx.checks)) {
    if (list.some(c => c.targetId === uid)) return true;
  }
  return false;
}

/** Целевые действия игрока за ночь (лекарь/следопыт): не заблокирован ли он сам */
function myNightActions(n: CtxNight, kind: 'doctorActions' | 'commissarActions', uid: number): NightActionRec[] {
  return n[kind].filter(a => a.id === uid);
}

/**
 * Ночь, в которой заговорщик перехватил руку альмаста:
 * все альмасты, выбравшие жертву, были заблокированы (убийство не прошло),
 * и среди них есть заблокированный.
 */
function killPreventedByBlock(n: CtxNight): boolean {
  const picking = n.mafiaActions;
  if (picking.length === 0) return false;
  const anyBlocked = picking.some(m => m.blocked);
  const anyFree = picking.some(m => !m.blocked);
  return anyBlocked && !anyFree;
}

/** Блок конкретного заговорщика перехватил убийство в эту ночь */
function mistressBlockedKill(ctx: MatchContext, n: CtxNight, mistId: number): boolean {
  if (!killPreventedByBlock(n)) return false;
  return n.mistressActions.some(a =>
    a.id === mistId
    && n.mafiaActions.some(m => m.blocked && m.id === a.target)
    && teamOf(ctx, a.target) === 'mafia'
    && aliveAtNight(ctx, a.target, n.dayNumber));
}

/** Эффективные лечения лекаря (сам лекарь не был заблокирован) */
function effectiveHeals(ctx: MatchContext, docId: number): Array<{ day: number; target: number }> {
  const out: Array<{ day: number; target: number }> = [];
  for (const n of ctx.nights) {
    for (const a of myNightActions(n, 'doctorActions', docId)) {
      if (!a.blocked) out.push({ day: n.dayNumber, target: a.target });
    }
  }
  return out;
}

/** Спасения лекаря: цель альмастов была излечена */
function doctorSaves(ctx: MatchContext, docId: number): Array<{ day: number; target: number }> {
  const out: Array<{ day: number; target: number }> = [];
  for (const n of ctx.nights) {
    if (!n.saved || n.killTarget === null) continue;
    const savedIt = myNightActions(n, 'doctorActions', docId)
      .some(a => !a.blocked && a.target === n.killTarget);
    if (savedIt) out.push({ day: n.dayNumber, target: n.killTarget });
  }
  return out;
}

/** Число из контекста «Танков»: отсутствующее поле = 0 */
function tNum(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

// ─── Правила достижений ──────────────────────────────────────────────────────

export const MATCH_CHECKERS: Record<string, Checker> = {
  // «Лекарь-невидимка»: 3 разных спасения, ни одного повторного лечения, победа
  aul_healer_invisible: (ctx, me) => {
    if (ctx.playerCount < MIN_PLAYERS) return false;
    if (me.role !== 'doctor' || ctx.winner !== 'town') return false;
    const heals = effectiveHeals(ctx, me.userId);
    const targets = heals.map(h => h.target);
    if (new Set(targets).size !== targets.length) return false; // никого не лечил дважды
    const saves = doctorSaves(ctx, me.userId);
    const distinctSaved = new Set(saves.map(s => s.target));
    if (distinctSaved.size < 3) return false;
    // жив на момент каждого ключевого спасения
    return saves.every(s => aliveAtNight(ctx, me.userId, s.day));
  },

  // «Следопыт без права на ошибку»: проверил альмаста в 1-ю ночь, не голосовал против
  // него до изгнания, альмаст изгнан голосованием
  aul_tracker_no_miss: (ctx, me) => {
    if (ctx.playerCount < MIN_PLAYERS) return false;
    if (me.role !== 'commissar' || ctx.winner !== 'town') return false;
    const n1 = ctx.nights.find(n => n.dayNumber === 1);
    if (!n1) return false;
    const check = myNightActions(n1, 'commissarActions', me.userId)
      .find(a => !a.blocked && teamOf(ctx, a.target) === 'mafia');
    if (!check) return false;
    const exile = ctx.votes.find(v => v.eliminated === check.target && v.eliminatedTeam === 'mafia');
    if (!exile) return false; // альмаст не изгнан голосованием
    if (!aliveAtVote(ctx, me.userId, exile.dayNumber)) return false;
    // ни разу не проголосовал против этого альмаста до его изгнания
    return votesCastBy(ctx, me.userId)
      .every(v => !(v.target === check.target && v.day <= exile.dayNumber));
  },

  // «Тхамада-диктатор»: два единогласных изгнания подряд (оба — альмасты),
  // сам ни разу не голосовал против мирного
  aul_tamada_dictator: (ctx, me) => {
    if (ctx.playerCount < MIN_PLAYERS) return false;
    if (me.role !== 'tamada' || ctx.winner !== 'town') return false;
    const exiles = ctx.votes.filter(v => v.eliminated !== null);
    for (let i = 0; i + 1 < exiles.length; i++) {
      const a = exiles[i], b = exiles[i + 1];
      const adjacent = ctx.votes.findIndex(v => v === b) - ctx.votes.findIndex(v => v === a) === 1;
      if (!adjacent) continue;
      if (a.unanimous && b.unanimous
        && a.eliminatedTeam === 'mafia' && b.eliminatedTeam === 'mafia'
        && aliveAtVote(ctx, me.userId, b.dayNumber)) {
        // два подряд найдены — проверяем голоса против мирных
        const neverAgainstTown = votesCastBy(ctx, me.userId)
          .every(v => teamOf(ctx, v.target) !== 'town');
        if (neverAgainstTown) return true;
        return false; // единогласия были, но голосовал против мирного
      }
    }
    return false;
  },

  // «Заговорщик-невидимка»: победа, ни одной проверки, ни одного голоса
  aul_plotter_invisible: (ctx, me) => {
    if (ctx.playerCount < MIN_PLAYERS) return false;
    if (me.role !== 'mistress' || ctx.winner !== 'town') return false;
    if (!me.survived) return false;
    if (wasChecked(ctx, me.userId)) return false;
    if (receivedAnyVote(ctx, me.userId)) return false;
    // роль была активна: хотя бы один блок
    return ctx.nights.some(n => n.mistressActions.some(a => a.id === me.userId));
  },

  // «Идеальная ночь»: в одну ночь спасение+проверка+блок альмаста, все живы,
  // днём альмаст изгнан
  aul_perfect_night: (ctx, me) => {
    if (ctx.playerCount < MIN_PLAYERS) return false;
    if (me.team !== 'town' || ctx.winner !== 'town') return false;
    for (const n of ctx.nights) {
      if (!n.saved || n.killTarget === null) continue;
      // лекарь спас именно цель альмастов
      const healOk = n.doctorActions.some(a => !a.blocked && a.target === n.killTarget);
      if (!healOk) continue;
      // следопыт проверил альмаста
      const checkOk = n.commissarActions.some(a =>
        !a.blocked && teamOf(ctx, a.target) === 'mafia');
      // заговорщик заблокировал альмаста
      const blockOk = n.mistressActions.some(a =>
        teamOf(ctx, a.target) === 'mafia' && aliveAtNight(ctx, a.target, n.dayNumber));
      if (!checkOk || !blockOk) continue;
      // все выживают этой ночью (killed === null при спасении)
      if (n.killed !== null) continue;
      // днём альмаст изгнан
      const exile = ctx.votes.find(v =>
        v.dayNumber === n.dayNumber && v.eliminated !== null && v.eliminatedTeam === 'mafia');
      if (!exile) continue;
      // я был жив и ночью, и на голосовании
      if (!aliveAtNight(ctx, me.userId, n.dayNumber)) continue;
      if (!aliveAtVote(ctx, me.userId, exile.dayNumber)) continue;
      return true;
    }
    return false;
  },

  // «Никто не ушёл»: мирные победили, ни один мирный не погиб
  aul_no_one_left: (ctx, me) => {
    if (ctx.playerCount < MIN_PLAYERS) return false;
    if (me.team !== 'town' || ctx.winner !== 'town') return false;
    return ctx.players.every(p => p.team !== 'town' || p.deathDay === null);
  },

  // «Чистая работа»: альмасты победили, никого не изгнали, ни одно убийство не заблокировано
  aul_clean_job: (ctx, me) => {
    if (ctx.playerCount < MIN_PLAYERS) return false;
    if (me.team !== 'mafia' || ctx.winner !== 'mafia') return false;
    if (!me.survived) return false;
    // ни один альмаст не изгнан голосованием
    if (ctx.votes.some(v => v.eliminated !== null && v.eliminatedTeam === 'mafia')) return false;
    // ни одно ночное убийство не заблокировано заговорщиком
    if (ctx.nights.some(n => killPreventedByBlock(n))) return false;
    return true;
  },

  // «Синхронный залп»: убили того, кого лекарь лечил, но лекарь был заблокирован
  aul_sync_volley: (ctx, me) => {
    if (ctx.playerCount < MIN_PLAYERS) return false;
    if (me.team !== 'mafia' || ctx.winner !== 'mafia') return false;
    for (const n of ctx.nights) {
      if (n.killed === null || n.saved || n.killTarget === null) continue;
      const doc = n.doctorActions.find(a => a.blocked && a.target === n.killTarget);
      if (!doc) continue;
      // лекарь был заблокирован именно заговорщиком
      const blockedByMistress = n.mistressActions.some(m => m.target === doc.id);
      if (!blockedByMistress) continue;
      if (!aliveAtNight(ctx, me.userId, n.dayNumber)) continue;
      return true;
    }
    return false;
  },

  // «Ночь без шума»: дважды перехватил убийство альмастов, не попав под проверку
  aul_silent_night: (ctx, me) => {
    if (ctx.playerCount < MIN_PLAYERS) return false;
    if (me.role !== 'mistress' || ctx.winner !== 'town') return false;
    if (!me.survived) return false;
    if (wasChecked(ctx, me.userId)) return false;
    const nights = ctx.nights.filter(n => mistressBlockedKill(ctx, n, me.userId));
    if (nights.length < 2) return false;
    return nights.every(n => aliveAtNight(ctx, me.userId, n.dayNumber));
  },

  // «Последняя ночь»: в финальную ночь блок убийства, днём альмаст изгнан
  aul_last_night: (ctx, me) => {
    if (ctx.playerCount < MIN_PLAYERS) return false;
    if (me.role !== 'mistress' || ctx.winner !== 'town') return false;
    if (ctx.nights.length === 0) return false;
    const last = ctx.nights[ctx.nights.length - 1];
    if (!mistressBlockedKill(ctx, last, me.userId)) return false;
    const exile = ctx.votes.find(v =>
      v.dayNumber === last.dayNumber && v.eliminated !== null && v.eliminatedTeam === 'mafia');
    if (!exile) return false;
    return aliveAtNight(ctx, me.userId, last.dayNumber)
      && aliveAtVote(ctx, me.userId, exile.dayNumber);
  },

  // ─── «Танки»: условия по статистике одного боя (без минимума игроков) ───

  // «Пять подряд»: серия из 5 уничтожений за бой
  tanks_five_streak: (_ctx, me) => tNum(me.bestStreak) >= 5,

  // «Отражённый»: уничтожить танк рикошетом
  tanks_reflected: (_ctx, me) => tNum(me.ricochetKills) >= 1,

  // «Первая кровь — и победа»: первое уничтожение боя и первое место
  tanks_first_blood_win: (_ctx, me) => tNum(me.firstBlood) >= 1 && tNum(me.place) === 1 && !me.draw,

  // «Неприкосновенный»: 3 и больше уничтожений, ни одной смерти
  tanks_untouchable: (_ctx, me) => tNum(me.kills) >= 3 && tNum(me.deaths) === 0,

  // «Хозяин турелей»: захватить 3 турели за бой
  tanks_turret_lord: (_ctx, me) => tNum(me.captures) >= 3,

  // «Мститель»: две мести за бой
  tanks_avenger: (_ctx, me) => tNum(me.revenges) >= 2,

  // «Таранщик»: два уничтожения тараном за бой
  tanks_rammer: (_ctx, me) => tNum(me.ramKills) >= 2,
};

// ─── Оценка и выдача ─────────────────────────────────────────────────────────

/**
 * Прогоняет триггерные достижения модуля по контексту матча.
 * Возвращает список разблокировок по игрокам (с редкостью и наградой).
 */
export function evaluateMatchAchievements(
  gameModuleId: string,
  ctx: MatchContext,
  matchId: number,
): MatchAchievementUnlock[] {
  const rows = db.prepare(`
    SELECT * FROM achievements
    WHERE active = 1 AND condition_type = 'match_event' AND condition_game_module_id = ?
  `).all(gameModuleId) as any[];

  const unlocks: MatchAchievementUnlock[] = [];
  const ts = now();

  for (const a of rows) {
    const checker = MATCH_CHECKERS[a.code];
    if (!checker) continue;
    const rewardRow = db.prepare(`
      SELECT currency_amount FROM achievement_rewards
      WHERE achievement_id = ? AND reward_type = 'currency'
    `).get(a.id) as { currency_amount: number | null } | undefined;
    const currency = Math.max(0, rewardRow?.currency_amount ?? 0);
    const rarity = achRarityByCode(a.rarity);

    for (const me of ctx.players) {
      const already = db.prepare(
        'SELECT 1 FROM user_achievements WHERE user_id = ? AND achievement_id = ?',
      ).get(me.userId, a.id);
      if (already) continue;

      let ok = false;
      try { ok = checker(ctx, me); } catch (e) { console.error('[ach-check]', a.code, e); }
      if (!ok) continue;

      db.prepare(`
        INSERT INTO user_achievements (user_id, achievement_id, unlocked_at, match_id)
        VALUES (?, ?, ?, ?)
      `).run(me.userId, a.id, ts, matchId);

      if (currency > 0) {
        try {
          credit(me.userId, currency, {
            reason: 'achievement',
            sourceType: 'achievement',
            sourceId: a.id,
          });
        } catch (e) { console.error('[ach-credit]', e); }
      }

      unlocks.push({
        userId: me.userId,
        achievementId: a.id,
        code: a.code,
        name: a.name,
        description: a.description,
        rarity: rarity.code,
        rarityName: rarity.name,
        rarityColor: rarity.color,
        icon: a.icon || null,
        currency,
        matchId,
      });
    }
  }

  return unlocks;
}
