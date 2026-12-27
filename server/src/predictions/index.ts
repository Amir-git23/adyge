import { db, now } from '../db/db.ts';
import { AppError } from '../utils/errors.ts';
import { credit } from '../economy/wallet.ts';
import { ROLES, type RoleId } from '../../../games/mountain_aul/roles.ts';

// ==================== ПРОГНОЗЫ РОЛЕЙ («Амир — мафия») ====================
// Игрок (живой или выбывший) открыто заявляет прогноз: «Игрок X — Альмаст».
// Заявка видна всем (анонс на ТВ) — это часть драмы дня.
// Выплата — по итогам матча, с алгоритмическим контролем:
//  - чем РАНЬШЕ сделан верный прогноз, тем больше коэффициент;
//  - когда исход становится очевидным (мало живых, концовка) — коэффициент падает;
//  - прогнозировать выбывшего нельзя — это уже не прогноз, а факт.

export const PREDICTION_BASE_AMOUNT = 10;      // базовая выплата за верный прогноз
export const MAX_PREDICTIONS_PER_MATCH = 3;    // сколько прогнозов на матч у одного игрока

/**
 * Коэффициент прогноза. Алгоритмический контроль «понятности» исхода:
 *  - день 1: ×3.0 (ничего ещё не известно)
 *  - день 2: ×2.0
 *  - день 3: ×1.5
 *  - день 4+: ×1.0
 *  Концовка (когда всё и так ясно) дополнительно режется:
 *  - живых <= 5: ×0.7
 *  - живых <= 3: ×0.5 (финал — выигрыш почти механический)
 */
export function predictionMultiplier(dayNumber: number, aliveCount: number): number {
  let m: number;
  if (dayNumber <= 1) m = 3.0;
  else if (dayNumber === 2) m = 2.0;
  else if (dayNumber === 3) m = 1.5;
  else m = 1.0;
  if (aliveCount <= 3) m *= 0.5;
  else if (aliveCount <= 5) m *= 0.7;
  return Math.round(m * 100) / 100;
}

export function predictionPayout(base: number, multiplier: number): number {
  return Math.max(0, Math.round(base * multiplier));
}

export interface PredictionRow {
  id: number;
  matchId: number;
  roomId: number | null;
  userId: number;
  targetUserId: number;
  guessedRole: RoleId;
  dayNumber: number;
  multiplier: number;
  baseAmount: number;
  settled: boolean;
  correct: boolean | null;
  payout: number;
}

function mapPrediction(r: any): PredictionRow {
  return {
    id: r.id,
    matchId: r.match_id,
    roomId: r.room_id ?? null,
    userId: r.user_id,
    targetUserId: r.target_user_id,
    guessedRole: r.guessed_role,
    dayNumber: r.day_number,
    multiplier: r.multiplier,
    baseAmount: r.base_amount,
    settled: r.settled === 1,
    correct: r.correct === null || r.correct === undefined ? null : r.correct === 1,
    payout: r.payout,
  };
}

export function listMatchPredictions(matchId: number): PredictionRow[] {
  return (db.prepare('SELECT * FROM role_predictions WHERE match_id = ? ORDER BY id ASC').all(matchId) as any[])
    .map(mapPrediction);
}

export function getUserPredictions(matchId: number, userId: number): PredictionRow[] {
  return (db.prepare('SELECT * FROM role_predictions WHERE match_id = ? AND user_id = ? ORDER BY id ASC')
    .all(matchId, userId) as any[]).map(mapPrediction);
}

function isPlayerAlive(state: any, userId: number): boolean {
  if (!state) return false;
  if (Array.isArray(state.deaths)) return !state.deaths.some((d: any) => d.userId === userId);
  return false;
}

function aliveCountOf(state: any): number {
  if (Array.isArray(state?.players) && Array.isArray(state?.deaths)) {
    return state.players.filter(
      (p: any) => !state.deaths.some((d: any) => d.userId === p.userId),
    ).length;
  }
  return 10;
}

/**
 * Сделать прогноз «Игрок X — роль». Прогноз публичный: анонс уходит в комнату.
 * Разрешён в активном матче «Тайны горного аула» и только про живого игрока.
 */
export function placePrediction(
  roomId: number,
  userId: number,
  targetUserId: number,
  guessedRole: string,
  match: { matchId: number; moduleId: string; state: any },
): PredictionRow {
  if (match.moduleId !== 'mountain_aul') {
    throw new AppError('FORBIDDEN', 'Прогнозы доступны в «Тайне горного аула»', 403);
  }
  const role = String(guessedRole) as RoleId;
  if (!ROLES[role]) throw new AppError('VALIDATION', 'Неизвестная роль', 422);

  const participated = db.prepare(
    'SELECT 1 FROM match_players WHERE match_id = ? AND user_id = ?',
  ).get(match.matchId, userId);
  if (!participated) throw new AppError('FORBIDDEN', 'Прогнозировать могут только участники матча', 403);

  if (targetUserId === userId) {
    throw new AppError('VALIDATION', 'Себя прогнозировать нельзя', 422);
  }
  const targetParticipated = db.prepare(
    'SELECT 1 FROM match_players WHERE match_id = ? AND user_id = ?',
  ).get(match.matchId, targetUserId);
  if (!targetParticipated) throw new AppError('VALIDATION', 'Этого игрока нет в матче', 422);

  // Алгоритмический контроль: прогноз только про живого игрока
  if (!isPlayerAlive(match.state, targetUserId)) {
    throw new AppError('VALIDATION', 'Игрок уже выбыл — его роль станет известна сама', 422);
  }

  // Не больше N прогнозов на матч, один прогноз на цель
  const mine = getUserPredictions(match.matchId, userId);
  if (mine.length >= MAX_PREDICTIONS_PER_MATCH) {
    throw new AppError('FORBIDDEN', `Больше ${MAX_PREDICTIONS_PER_MATCH} прогнозов на матч нельзя`, 403);
  }
  if (mine.some(p => p.targetUserId === targetUserId)) {
    throw new AppError('CONFLICT', 'Прогноз на этого игрока уже сделан', 409);
  }

  const dayNumber = Number(match.state?.dayNumber) || 1;
  const multiplier = predictionMultiplier(dayNumber, aliveCountOf(match.state));

  const info = db.prepare(`
    INSERT INTO role_predictions
      (match_id, room_id, user_id, target_user_id, guessed_role, day_number, multiplier, base_amount, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(match.matchId, roomId, userId, targetUserId, role, dayNumber, multiplier, PREDICTION_BASE_AMOUNT, now());

  return mapPrediction(db.prepare('SELECT * FROM role_predictions WHERE id = ?').get(Number(info.lastInsertRowid)));
}

/**
 * Расчёт прогнозов по завершении матча (роли не меняются — сверяем с финальным состоянием).
 */
export function settlePredictions(
  matchId: number,
  roomId: number | null,
  state: any,
): Array<PredictionRow & { nickname: string; targetNickname: string; roleName: string }> {
  const preds = listMatchPredictions(matchId).filter(p => !p.settled);
  const assignments: Record<number, string> = state?.assignments || {};
  const out: Array<PredictionRow & { nickname: string; targetNickname: string; roleName: string }> = [];

  for (const p of preds) {
    const actualRole = assignments[p.targetUserId];
    const correct = actualRole === p.guessedRole ? 1 : 0;
    const payout = correct === 1 ? predictionPayout(p.baseAmount, p.multiplier) : 0;
    if (payout > 0) {
      try {
        credit(p.userId, payout, {
          reason: 'Верный прогноз роли',
          sourceType: 'prediction_win',
          sourceId: matchId,
        });
      } catch (e) { console.error('[predictions] credit failed', e); }
    }
    db.prepare('UPDATE role_predictions SET settled = 1, correct = ?, payout = ?, settled_at = ? WHERE id = ?')
      .run(correct, payout, now(), p.id);
    const nickname = (db.prepare('SELECT nickname FROM users WHERE id = ?').get(p.userId) as any)?.nickname || `#${p.userId}`;
    const targetNickname = (db.prepare('SELECT nickname FROM users WHERE id = ?').get(p.targetUserId) as any)?.nickname || `#${p.targetUserId}`;
    out.push({
      ...p, settled: true, correct: correct === 1, payout,
      nickname, targetNickname,
      roleName: ROLES[p.guessedRole as RoleId]?.name || p.guessedRole,
    });
  }
  void roomId;
  return out;
}

/** Публичный анонс прогноза (для ТВ и всех клиентов комнаты) */
export function predictionAnnouncement(p: PredictionRow): {
  matchId: number; userId: number; nickname: string;
  targetUserId: number; targetNickname: string;
  guessedRole: string; roleName: string; roleIcon: string;
  multiplier: number; dayNumber: number; seq: number;
} {
  const nickname = (db.prepare('SELECT nickname FROM users WHERE id = ?').get(p.userId) as any)?.nickname || '?';
  const targetNickname = (db.prepare('SELECT nickname FROM users WHERE id = ?').get(p.targetUserId) as any)?.nickname || '?';
  const cnt = db.prepare('SELECT COUNT(*) AS c FROM role_predictions WHERE room_id = ?').get(p.roomId ?? -1) as any;
  return {
    matchId: p.matchId,
    userId: p.userId,
    nickname,
    targetUserId: p.targetUserId,
    targetNickname,
    guessedRole: p.guessedRole,
    roleName: ROLES[p.guessedRole]?.name || p.guessedRole,
    roleIcon: ROLES[p.guessedRole]?.icon || 'person',
    multiplier: p.multiplier,
    dayNumber: p.dayNumber,
    seq: Number(cnt?.c || 0),
  };
}
