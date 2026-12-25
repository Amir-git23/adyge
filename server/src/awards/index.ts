import { db, now } from '../db/db.ts';
import { getSetting, setSetting } from '../db/db.ts';
import { credit } from '../economy/wallet.ts';
import { recordChronicleEvent } from '../chronicle/index.ts';

// ==================== НАГРАДЫ ПАРТИИ (авторасчёт + MVP) ====================

export type AwardType = 'best_detective' | 'best_liar' | 'most_suspicious' | 'best_mafia' | 'best_town' | 'mvp';

export interface AwardConfig {
  bestDetective: number;   // жьгъе за «Лучший детектив»
  bestLiar: number;        // жьгъе за «Лучший лжец»
  mostSuspicious: number;  // жьгъе за «Самый подозрительный»
  bestMafia: number;       // жьгъе за «Чужак матча» (лучшая роль мафии)
  bestTown: number;        // жьгъе за «Горец матча» (лучшая мирная роль)
  mvp: number;             // жьгъе за MVP по голосам игроков
  mvpVoteSeconds: number;  // сколько секунд длится голосование за MVP
  enabled: boolean;
}

export const DEFAULT_AWARD_CONFIG: AwardConfig = {
  bestDetective: 20,
  bestLiar: 20,
  mostSuspicious: 15,
  bestMafia: 20,
  bestTown: 20,
  mvp: 40,
  mvpVoteSeconds: 60,
  enabled: true,
};

export function getAwardConfig(): AwardConfig {
  const raw = getSetting<Partial<AwardConfig>>('awards_config') || {};
  return {
    bestDetective: clampInt(raw.bestDetective, DEFAULT_AWARD_CONFIG.bestDetective, 0, 10000),
    bestLiar: clampInt(raw.bestLiar, DEFAULT_AWARD_CONFIG.bestLiar, 0, 10000),
    mostSuspicious: clampInt(raw.mostSuspicious, DEFAULT_AWARD_CONFIG.mostSuspicious, 0, 10000),
    bestMafia: clampInt(raw.bestMafia, DEFAULT_AWARD_CONFIG.bestMafia, 0, 10000),
    bestTown: clampInt(raw.bestTown, DEFAULT_AWARD_CONFIG.bestTown, 0, 10000),
    mvp: clampInt(raw.mvp, DEFAULT_AWARD_CONFIG.mvp, 0, 10000),
    mvpVoteSeconds: clampInt(raw.mvpVoteSeconds, DEFAULT_AWARD_CONFIG.mvpVoteSeconds, 15, 300),
    enabled: raw.enabled !== false,
  };
}

export function setAwardConfig(patch: Partial<AwardConfig>, adminId: number | null): AwardConfig {
  const merged = { ...getAwardConfig(), ...patch };
  setSetting('awards_config', merged, adminId);
  return merged;
}

function clampInt(v: any, def: number, min: number, max: number): number {
  const n = typeof v === 'number' ? Math.round(v) : parseInt(String(v), 10);
  if (!Number.isFinite(n)) return def;
  return Math.max(min, Math.min(max, n));
}

// ==================== АВТОНАГРАДЫ ПО ИТОГАМ МАТЧА ====================

export interface AutoAward {
  type: AwardType;
  title: string;
  userId: number;
  nickname: string;
  description: string;
  prize: number;
}

interface ResultsRow {
  userId: number;
  place: number;
  score?: number;
  stats?: Record<string, any>;
}

/**
 * Авторасчёт наград по статистике матча (работает для «Тайны горного аула»,
 * для других игр возвращает пустой список — шаблоны появятся вместе с играми).
 *
 *  - «Лучший детектив» — больше всех верных проверок (следопыт)
 *  - «Лучший лжец»     — чужак, который продержался дольше всех и не был раскрыт
 *  - «Самый подозрительный» — больше всех голосов против во всех голосованиях
 */
export function computeAutoAwards(
  moduleId: string,
  matchId: number,
  roomId: number | null,
  results: ResultsRow[],
  ctx: any,
): AutoAward[] {
  if (!results.length) return [];
  const cfg = getAwardConfig();
  if (!cfg.enabled) return [];

  const nickOf = (userId: number): string =>
    (db.prepare('SELECT nickname FROM users WHERE id = ?').get(userId) as any)?.nickname || `#${userId}`;

  const awards: AutoAward[] = [];

  if (moduleId === 'mountain_aul') {
    // — Лучший детектив —
    let detective: ResultsRow | null = null;
    for (const r of results) {
      const cc = r.stats?.correctChecks ?? 0;
      if (cc <= 0) continue;
      if (!detective || cc > (detective.stats?.correctChecks ?? 0)) detective = r;
    }
    if (detective) {
      awards.push({
        type: 'best_detective',
        title: 'Лучший детектив',
        userId: detective.userId,
        nickname: nickOf(detective.userId),
        description: `Верных проверок: ${detective.stats?.correctChecks ?? 0}`,
        prize: cfg.bestDetective,
      });
    }

    // — Лучший лжец (чужак, продержавшийся дольше всех) —
    const mafiaRows = results.filter(r => r.stats?.isMafia);
    if (mafiaRows.length) {
      let liar: ResultsRow | null = null;
      for (const r of mafiaRows) {
        if (r.stats?.exiledByVote) continue; // раскрыт голосованием — лжец слаб
        const days = r.stats?.deathDay ?? 999;
        if (!liar || days > (liar.stats?.deathDay ?? 999)) liar = r;
      }
      if (liar) {
        const survived = liar.stats?.survived ? 'прожил весь матч' : `продержался ${liar.stats?.deathDay ?? '?'} дн.`;
        awards.push({
          type: 'best_liar',
          title: 'Лучший лжец',
          userId: liar.userId,
          nickname: nickOf(liar.userId),
          description: `Чужак, который ${survived} и не был раскрыт`,
          prize: cfg.bestLiar,
        });
      }
    }

    // — Чужак матча (лучшая роль мафии): больше всего успешных ночных убийств,
    //     при равенстве — кто дольше продержался —
    const bestMafiaRow = mafiaRows
      .filter(r => (r.stats?.kills ?? 0) > 0)
      .sort((a, b) => {
        const ka = (a.stats?.kills ?? 0) * 1000 + (a.stats?.deathDay ?? 999) + (a.stats?.survived ? 1000 : 0);
        const kb = (b.stats?.kills ?? 0) * 1000 + (b.stats?.deathDay ?? 999) + (b.stats?.survived ? 1000 : 0);
        return kb - ka;
      })[0] || null;
    if (bestMafiaRow) {
      awards.push({
        type: 'best_mafia',
        title: 'Чужак матча',
        userId: bestMafiaRow.userId,
        nickname: nickOf(bestMafiaRow.userId),
        description: `Успешных ночных ударов: ${bestMafiaRow.stats?.kills ?? 0}`,
        prize: cfg.bestMafia,
      });
    }

    // — Горец матча (лучшая мирная роль): верные проверки ×2 + спасения ×2 —
    const townScore = (r: ResultsRow): number =>
      ((r.stats?.correctChecks ?? 0) + (r.stats?.saves ?? 0)) * 2 + (r.stats?.blocks ?? 0);
    const bestTownRow = results
      .filter(r => !r.stats?.isMafia)
      .sort((a, b) => townScore(b) - townScore(a))[0] || null;
    if (bestTownRow && townScore(bestTownRow) > 0) {
      const st = bestTownRow.stats || {};
      const parts: string[] = [];
      if ((st.correctChecks ?? 0) > 0) parts.push(`верных проверок: ${st.correctChecks}`);
      if ((st.saves ?? 0) > 0) parts.push(`спасений: ${st.saves}`);
      if ((st.blocks ?? 0) > 0) parts.push(`блокировок: ${st.blocks}`);
      awards.push({
        type: 'best_town',
        title: 'Горец матча',
        userId: bestTownRow.userId,
        nickname: nickOf(bestTownRow.userId),
        description: parts.join(', ') || 'польза аулу',
        prize: cfg.bestTown,
      });
    }

    // — Самый подозрительный (по голосам из истории голосований) —
    const votesAgainst: Record<number, number> = {};
    if (ctx && Array.isArray(ctx.votes)) {
      for (const v of ctx.votes) {
        for (const targetId of Object.values(v.cast || {})) {
          const t = targetId as number | null;
          if (t !== null && t !== undefined) votesAgainst[t] = (votesAgainst[t] || 0) + 1;
        }
      }
    }
    let suspiciousId: number | null = null;
    let suspiciousMax = 0;
    for (const [uid, cnt] of Object.entries(votesAgainst)) {
      if (cnt > suspiciousMax) { suspiciousMax = cnt; suspiciousId = Number(uid); }
    }
    if (suspiciousId !== null && suspiciousMax >= 2) {
      awards.push({
        type: 'most_suspicious',
        title: 'Самый подозрительный',
        userId: suspiciousId,
        nickname: nickOf(suspiciousId),
        description: `Против него голосовали ${suspiciousMax} раз`,
        prize: cfg.mostSuspicious,
      });
    }
  }

  // Начисление и запись в БД
  for (const a of awards) {
    if (a.prize > 0) {
      try {
        credit(a.userId, a.prize, {
          reason: `Награда партии: ${a.title}`,
          sourceType: 'award',
          sourceId: matchId,
        });
      } catch (e) { console.error('[awards] credit failed', e); }
    }
    try {
      db.prepare(`
        INSERT INTO match_awards (match_id, room_id, type, title, user_id, prize, auto, created_at)
        VALUES (?, ?, ?, ?, ?, ?, 1, ?)
      `).run(matchId, roomId, a.type, a.title, a.userId, a.prize, now());
    } catch (e) { console.error('[awards] insert failed', e); }

    try {
      recordChronicleEvent({
        type: 'award',
        title: `${a.title} — ${a.nickname}`,
        gameModuleId: moduleId,
        roomId,
        matchId,
        actorUserId: a.userId,
        payload: { awardType: a.type, prize: a.prize, description: a.description },
      });
    } catch {}
  }

  return awards;
}

// ==================== MVP-РЕЙТИНГ (многофакторный алгоритм) ====================
//
// Объективный рейтинг игрока за матч по множеству факторов:
//   1. Результат команды (победа/поражение)
//   2. Выживаемость (прожил весь матч / дольше продержался — больше очков)
//   3. Польза роли: убийства чужаков, верные проверки следопыта, спасения лекаря,
//      блокировки заговорщика
//   4. Точность голосований: голосовал за чужака, которого изгнали — плюс;
//      изгнали невиновного с твоим голосом — минус
//   5. Участие в голосованиях (не сидел молча)
//   6. Умение уходить от подозрения (чужак): против тебя голосовали, но выстоял — плюс
//   7. Коэффициент сложности роли (играть следопытом/лекарем сложнее — вес выше)
//
// Итоговый MVP = 60% объективного рейтинга + 40% народного голосования.

export interface MvpFactor { label: string; points: number; }

export interface MvpRating {
  userId: number;
  rating: number;
  role: string | null;
  factors: MvpFactor[];
}

export function computeMvpRatings(
  moduleId: string,
  results: ResultsRow[],
  ctx: any,
): MvpRating[] {
  if (moduleId !== 'mountain_aul' || !results.length || !ctx?.players) return [];

  const ROLE_MULTIPLIER: Record<string, number> = {
    civilian: 1.0,
    tamada: 1.1,
    mistress: 1.1,
    mafia: 1.05,
    commissar: 1.15,
    doctor: 1.15,
  };

  const statsByUser = new Map<number, Record<string, any>>();
  for (const r of results) statsByUser.set(r.userId, r.stats || {});

  // Сколько голосов было подано против каждого игрока по всем раундам
  const votesAgainst: Record<number, number> = {};
  if (Array.isArray(ctx.votes)) {
    for (const v of ctx.votes) {
      for (const targetId of Object.values(v.cast || {})) {
        if (targetId !== null && targetId !== undefined) {
          votesAgainst[targetId as number] = (votesAgainst[targetId as number] || 0) + 1;
        }
      }
    }
  }

  const maxDeathDay = Math.max(
    1,
    ...ctx.players.map((p: any) => p.deathDay || 0),
    ctx.dayNumber || 1,
  );

  const out: MvpRating[] = [];

  for (const p of ctx.players) {
    const st = statsByUser.get(p.userId) || {};
    const factors: MvpFactor[] = [];
    let base = 0;
    const add = (label: string, points: number) => {
      if (points === 0) return;
      base += points;
      factors.push({ label, points: Math.round(points * 10) / 10 });
    };

    // 1. Результат команды
    if (ctx.winner === 'town' || ctx.winner === 'mafia') {
      add(ctx.winner === p.team ? 'Победа команды' : 'Поражение команды', ctx.winner === p.team ? 25 : 0);
    }

    // 2. Выживаемость
    if (p.survived) add('Прожил весь матч', 10);
    else if (p.deathDay) add('Продержался до дня ' + p.deathDay, Math.round((p.deathDay / maxDeathDay) * 7 * 10) / 10);

    // 3. Польза роли
    if (p.team === 'mafia') {
      add('Успешные ночные удары', (st.kills ?? 0) * 8);
      if (p.survived && !p.exiledByVote) add('Ни разу не раскрыт', 6);
    } else {
      add('Верные проверки следопыта', (st.correctChecks ?? 0) * 9);
      add('Спасения лекаря', (st.saves ?? 0) * 10);
      add('Блокировки заговорщика', (st.blocks ?? 0) * 6);
    }

    // 4. Точность голосований
    if (Array.isArray(ctx.votes)) {
      let correctLynch = 0;
      let wrongLynch = 0;
      let castCount = 0;
      for (const v of ctx.votes) {
        const myVote = (v.cast || {})[p.userId];
        if (myVote === null || myVote === undefined) continue;
        castCount++;
        if (v.eliminated !== null && v.eliminated !== undefined) {
          if (myVote === v.eliminated) {
            if (v.eliminatedTeam === 'mafia') correctLynch++;
            else wrongLynch++;
          }
        }
      }
      add('Точный голос (изгнал чужака)', correctLynch * 5);
      if (wrongLynch > 0) add('Голосовал на изгнание невиновного', -wrongLynch * 3);
      add('Участие в голосованиях', Math.min(castCount * 1, 5));
    }

    // 6. Уход от подозрения / давление на игрока
    const suspicion = votesAgainst[p.userId] || 0;
    if (suspicion > 0) {
      if (p.team === 'mafia' && !p.exiledByVote) add('Выстоял под подозрением (блеф)', suspicion * 1.5);
      else if (p.team === 'town' && !p.exiledByVote) add('Под подозрением аула', -suspicion * 1);
    }

    // 7. Коэффициент сложности роли
    const mult = ROLE_MULTIPLIER[p.role] ?? 1.0;
    const rating = Math.round(base * mult * 10) / 10;

    out.push({
      userId: p.userId,
      rating: Math.max(0, rating),
      role: p.role ?? null,
      factors: factors.sort((a, b) => Math.abs(b.points) - Math.abs(a.points)),
    });
  }

  return out.sort((a, b) => b.rating - a.rating);
}

// ==================== ГОЛОСОВАНИЕ ЗА MVP ====================

export interface MvpSession {
  roomId: number;
  matchId: number;
  moduleId: string;
  endsAt: number;
  candidates: Array<{ userId: number; nickname: string }>;
  votes: Map<number, number>;       // voterId -> targetUserId
  timer: NodeJS.Timeout | null;
  ratings: MvpRating[];             // объективный рейтинг по многофакторному алгоритму
}

export const mvpSessions = new Map<number, MvpSession>(); // roomId -> session

export function startMvpVoting(
  roomId: number,
  matchId: number,
  moduleId: string,
  participants: Array<{ userId: number; nickname: string }>,
  broadcast: (event: string, data: any) => void,
  performance?: { results: ResultsRow[]; ctx: any } | null,
): MvpSession | null {
  const cfg = getAwardConfig();
  if (!cfg.enabled || participants.length < 4) return null; // MVP — только в больших компаниях

  // Объективный рейтинг каждого игрока (многофакторный алгоритм)
  let ratings: MvpRating[] = [];
  try {
    ratings = computeMvpRatings(moduleId, performance?.results || [], performance?.ctx || null);
  } catch (e) { console.error('[mvp-rating]', e); }

  const session: MvpSession = {
    roomId, matchId, moduleId,
    endsAt: now() + cfg.mvpVoteSeconds * 1000,
    candidates: participants,
    votes: new Map(),
    timer: null,
    ratings,
  };
  mvpSessions.set(roomId, session);

  broadcast('match:awards:update', mvpView(session));

  session.timer = setTimeout(() => finishMvpVoting(roomId, broadcast), cfg.mvpVoteSeconds * 1000);
  return session;
}

export function castMvpVote(roomId: number, voterId: number, targetUserId: number): { ok: boolean; error?: string } {
  const s = mvpSessions.get(roomId);
  if (!s) return { ok: false, error: 'Голосование за MVP не активно' };
  if (now() > s.endsAt) return { ok: false, error: 'Время голосования истекло' };
  if (!s.candidates.some(c => c.userId === targetUserId)) return { ok: false, error: 'Такого кандидата нет' };
  if (voterId === targetUserId) return { ok: false, error: 'За себя голосовать нельзя' };
  // голосовать могут только участники матча
  if (!s.candidates.some(c => c.userId === voterId)) return { ok: false, error: 'Ты не участвовал в этом матче' };
  s.votes.set(voterId, targetUserId);
  return { ok: true };
}

export function mvpView(s: MvpSession) {
  const counts: Record<number, number> = {};
  for (const target of s.votes.values()) counts[target] = (counts[target] || 0) + 1;
  const ratingByUser = new Map(s.ratings.map(r => [r.userId, r.rating]));
  return {
    roomId: s.roomId,
    matchId: s.matchId,
    endsAt: s.endsAt,
    candidates: s.candidates
      .map(c => ({ ...c, rating: ratingByUser.get(c.userId) ?? null }))
      .sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1)),
    counts,
    votedCount: s.votes.size,
    totalVoters: s.candidates.length,
  };
}

/**
 * Итог MVP: 60% объективного рейтинга (многофакторный алгоритм) + 40% голосов игроков.
 * Если никто не голосовал, но алгоритм доступен — MVP присуждается по алгоритму.
 */
export function finishMvpVoting(roomId: number, broadcast: (event: string, data: any) => void): void {
  const s = mvpSessions.get(roomId);
  if (!s) return;
  mvpSessions.delete(roomId);
  if (s.timer) clearTimeout(s.timer);

  const counts: Record<number, number> = {};
  for (const target of s.votes.values()) counts[target] = (counts[target] || 0) + 1;
  const maxVotes = Math.max(0, ...s.candidates.map(c => counts[c.userId] || 0));
  const maxRating = Math.max(0, ...s.ratings.map(r => r.rating), 1);
  const ratingByUser = new Map(s.ratings.map(r => [r.userId, r.rating]));

  let winnerId: number | null = null;
  let bestScore = -1;
  let bestVotes = 0;
  for (const c of s.candidates) {
    const v = counts[c.userId] || 0;
    const r = ratingByUser.get(c.userId) ?? 0;
    const voteShare = maxVotes > 0 ? v / maxVotes : 0;
    const ratingShare = s.ratings.length > 0 ? r / maxRating : 0;
    const score = s.ratings.length > 0
      ? Math.round(ratingShare * 60 + voteShare * 40)
      : v * 100; // нет алгоритма (другая игра) — считаем только по голосам
    if (score > bestScore || (score === bestScore && v > bestVotes)) {
      bestScore = score; bestVotes = v; winnerId = c.userId;
    }
  }

  if (winnerId === null || (maxVotes === 0 && s.ratings.length === 0)) {
    broadcast('match:mvp-result', { roomId: s.roomId, matchId: s.matchId, mvp: null, message: 'Никто не набрал голосов — MVP не присуждён' });
    return;
  }

  const cfg = getAwardConfig();
  const nickname = s.candidates.find(c => c.userId === winnerId)?.nickname || `#${winnerId}`;
  const rating = ratingByUser.get(winnerId) ?? null;
  const topFactors = (s.ratings.find(r => r.userId === winnerId)?.factors || [])
    .filter(f => f.points > 0).slice(0, 3).map(f => `${f.label}: +${f.points}`);

  if (cfg.mvp > 0) {
    try {
      credit(winnerId, cfg.mvp, {
        reason: 'MVP партии (алгоритм + голоса)',
        sourceType: 'award_mvp',
        sourceId: s.matchId,
      });
    } catch (e) { console.error('[mvp] credit failed', e); }
  }

  try {
    db.prepare(`
      INSERT INTO match_awards (match_id, room_id, type, title, user_id, votes, prize, auto, created_at)
      VALUES (?, ?, 'mvp', 'MVP партии', ?, ?, ?, 0, ?)
    `).run(s.matchId, s.roomId, winnerId, maxVotes, cfg.mvp, now());
  } catch (e) { console.error('[mvp] insert failed', e); }

  try {
    recordChronicleEvent({
      type: 'award',
      title: `MVP партии — ${nickname}` + (rating !== null ? ` (рейтинг ${rating}, ${maxVotes} гол.)` : ` (${maxVotes} гол.)`),
      gameModuleId: s.moduleId,
      roomId: s.roomId,
      matchId: s.matchId,
      actorUserId: winnerId,
      payload: {
        awardType: 'mvp', votes: maxVotes, prize: cfg.mvp,
        rating, topFactors,
      },
    });
  } catch {}

  broadcast('match:mvp-result', {
    roomId: s.roomId,
    matchId: s.matchId,
    mvp: { userId: winnerId, nickname, votes: maxVotes, prize: cfg.mvp, rating, topFactors },
  });
}
