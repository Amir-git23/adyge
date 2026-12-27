import { db, now } from '../db/db.ts';
import { getSetting, setSetting } from '../db/db.ts';
import { credit } from '../economy/wallet.ts';
import { recordChronicleEvent } from '../chronicle/index.ts';

// ==================== НАГРАДЫ ПАРТИИ (авторасчёт + MVP) ====================

export type AwardType = 'best_detective' | 'best_liar' | 'most_suspicious' | 'best_mafia' | 'best_town' | 'mvp';

// ==================== MVP ПО АЛГОРИТМАМ (без голосования) ====================
// MVP вычисляет сервер по нескольким независимым алгоритмам — людям не нужно
// голосовать. Итог = сумма баллов каждого алгоритма, у кого больше — тот MVP.

export interface MvpPart { key: string; label: string; value: number }

export interface MvpScore {
  userId: number;
  nickname: string;
  total: number;
  parts: MvpPart[];
  prize: number;
}

/**
 * Мультиалгоритмический подсчёт MVP для «Тайны горного аула».
 * Алгоритмы:
 *  1. «Вклад в итог»     — очки модуля (победа, выживание, бонусы ролей)
 *  2. «Раскрыватель»     — верные проверки следопыта ×4
 *  3. «Спаситель»        — спасения лекаря ×5
 *  4. «Ночные удары»     — успешные убийства альмастов ×3
 *  5. «Блокировщик»      — блокировки заговорщика ×2
 *  6. «Мишень дня»       — давление на него голосами (внимание аула) ×1
 *  7. «Живучесть»        — 3 за выживание, +1 за каждую прожитую ночь после 1-й
 */
export function computeMvpRanking(
  moduleId: string,
  results: ResultsRow[],
  ctx: any,
): MvpScore[] {
  if (moduleId !== 'mountain_aul' || !results.length) return [];
  const nickOf = (userId: number): string =>
    (db.prepare('SELECT nickname FROM users WHERE id = ?').get(userId) as any)?.nickname || `#${userId}`;

  // Давление голосами: сколько раз голосовали против игрока за весь матч
  const votesAgainst: Record<number, number> = {};
  if (ctx && Array.isArray(ctx.votes)) {
    for (const v of ctx.votes) {
      for (const targetId of Object.values(v.cast || {})) {
        const t = targetId as number | null;
        if (t !== null && t !== undefined) votesAgainst[t] = (votesAgainst[t] || 0) + 1;
      }
    }
  }

  const ranking: MvpScore[] = results.map(r => {
    const st = r.stats || {};
    const days = Number(st.deathDay) || (st.survived ? Math.max(1, Number(st.daysPlayed) || 1) : 1);
    const parts: MvpPart[] = [
      { key: 'score', label: 'Вклад в итог', value: Math.round(r.score || 0) },
      { key: 'checks', label: 'Верные проверки', value: (st.correctChecks || 0) * 4 },
      { key: 'saves', label: 'Спасения', value: (st.saves || 0) * 5 },
      { key: 'kills', label: 'Ночные удары', value: Math.min(st.kills || 0, 6) * 3 },
      { key: 'blocks', label: 'Блокировки', value: (st.blocks || 0) * 2 },
      { key: 'pressure', label: 'Внимание аула', value: Math.min(votesAgainst[r.userId] || 0, 8) },
      { key: 'survival', label: 'Живучесть', value: (st.survived ? 3 : 0) + Math.max(0, days - 1) },
    ];
    return {
      userId: r.userId,
      nickname: nickOf(r.userId),
      total: parts.reduce((s, p) => s + p.value, 0),
      parts,
      prize: 0,
    };
  });

  ranking.sort((a, b) => b.total - a.total || b.userId - a.userId);
  return ranking;
}

/**
 * Итоговый MVP: выбирает лучшего по алгоритмам, начисляет жьгъэ,
 * пишет в match_awards и в хронику. Возвращает итог (или null).
 */
export function settleMvp(
  moduleId: string,
  matchId: number,
  roomId: number | null,
  results: ResultsRow[],
  ctx: any,
): MvpScore | null {
  const cfg = getAwardConfig();
  if (!cfg.enabled || results.length < 4) return null;
  const ranking = computeMvpRanking(moduleId, results, ctx);
  const best = ranking[0];
  if (!best || best.total <= 0) return null;
  best.prize = cfg.mvp;

  if (cfg.mvp > 0) {
    try {
      credit(best.userId, cfg.mvp, {
        reason: 'MVP партии (по алгоритму)',
        sourceType: 'award_mvp',
        sourceId: matchId,
      });
    } catch (e) { console.error('[mvp] credit failed', e); }
  }

  try {
    db.prepare(`
      INSERT INTO match_awards (match_id, room_id, type, title, user_id, prize, auto, created_at)
      VALUES (?, ?, 'mvp', 'MVP партии', ?, ?, 1, ?)
    `).run(matchId, roomId, best.userId, cfg.mvp, now());
  } catch (e) { console.error('[mvp] insert failed', e); }

  try {
    recordChronicleEvent({
      type: 'award',
      title: `MVP партии — ${best.nickname} (${best.total} баллов)`,
      gameModuleId: moduleId,
      roomId,
      matchId,
      actorUserId: best.userId,
      payload: { awardType: 'mvp', total: best.total, prize: cfg.mvp, parts: best.parts },
    });
  } catch {}

  return best;
}

export interface AwardConfig {
  bestDetective: number;   // жьгъе за «Лучший детектив»
  bestLiar: number;        // жьгъе за «Лучший лжец»
  mostSuspicious: number;  // жьгъе за «Самый подозрительный»
  bestMafia: number;       // жьгъе за «Альмаст матча» (лучшая роль мафии)
  bestTown: number;        // жьгъе за «Горец матча» (лучшая мирная роль)
  mvp: number;             // жьгъе за MVP (вычисляется алгоритмами)
  enabled: boolean;
}

export const DEFAULT_AWARD_CONFIG: AwardConfig = {
  bestDetective: 20,
  bestLiar: 20,
  mostSuspicious: 15,
  bestMafia: 20,
  bestTown: 20,
  mvp: 40,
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
 *  - «Лучший лжец»     — альмаст, который продержался дольше всех и не был раскрыт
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

    // — Лучший лжец (альмаст, продержавшийся дольше всех) —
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
          description: `Альмаст, который ${survived} и не был раскрыт`,
          prize: cfg.bestLiar,
        });
      }
    }

    // — Альмаст матча (лучшая роль мафии): больше всего успешных ночных убийств,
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
        title: 'Альмаст матча',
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
