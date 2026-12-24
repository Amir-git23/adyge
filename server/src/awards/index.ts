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

// ==================== ГОЛОСОВАНИЕ ЗА MVP ====================

export interface MvpSession {
  roomId: number;
  matchId: number;
  moduleId: string;
  endsAt: number;
  candidates: Array<{ userId: number; nickname: string }>;
  votes: Map<number, number>;       // voterId -> targetUserId
  timer: NodeJS.Timeout | null;
}

export const mvpSessions = new Map<number, MvpSession>(); // roomId -> session

export function startMvpVoting(
  roomId: number,
  matchId: number,
  moduleId: string,
  participants: Array<{ userId: number; nickname: string }>,
  broadcast: (event: string, data: any) => void,
): MvpSession | null {
  const cfg = getAwardConfig();
  if (!cfg.enabled || participants.length < 4) return null; // MVP — только в больших компаниях

  const session: MvpSession = {
    roomId, matchId, moduleId,
    endsAt: now() + cfg.mvpVoteSeconds * 1000,
    candidates: participants,
    votes: new Map(),
    timer: null,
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
  return {
    roomId: s.roomId,
    matchId: s.matchId,
    endsAt: s.endsAt,
    candidates: s.candidates,
    counts,
    votedCount: s.votes.size,
    totalVoters: s.candidates.length,
  };
}

export function finishMvpVoting(roomId: number, broadcast: (event: string, data: any) => void): void {
  const s = mvpSessions.get(roomId);
  if (!s) return;
  mvpSessions.delete(roomId);
  if (s.timer) clearTimeout(s.timer);

  const counts: Record<number, number> = {};
  for (const target of s.votes.values()) counts[target] = (counts[target] || 0) + 1;
  let winnerId: number | null = null;
  let maxVotes = 0;
  for (const c of s.candidates) {
    const cnt = counts[c.userId] || 0;
    if (cnt > maxVotes) { maxVotes = cnt; winnerId = c.userId; }
  }

  if (winnerId === null || maxVotes === 0) {
    broadcast('match:mvp-result', { roomId: s.roomId, matchId: s.matchId, mvp: null, message: 'Никто не набрал голосов — MVP не присуждён' });
    return;
  }

  const cfg = getAwardConfig();
  const nickname = s.candidates.find(c => c.userId === winnerId)?.nickname || `#${winnerId}`;

  if (cfg.mvp > 0) {
    try {
      credit(winnerId, cfg.mvp, {
        reason: 'MVP по голосам игроков',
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
      title: `MVP партии — ${nickname} (${maxVotes} гол.)`,
      gameModuleId: s.moduleId,
      roomId: s.roomId,
      matchId: s.matchId,
      actorUserId: winnerId,
      payload: { awardType: 'mvp', votes: maxVotes, prize: cfg.mvp },
    });
  } catch {}

  broadcast('match:mvp-result', {
    roomId: s.roomId,
    matchId: s.matchId,
    mvp: { userId: winnerId, nickname, votes: maxVotes, prize: cfg.mvp },
  });
}
