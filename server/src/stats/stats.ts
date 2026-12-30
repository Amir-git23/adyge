import { db, now } from '../db/db.ts';
import type { MatchResult } from '../../../shared/src/index.ts';

// Elo-подобная формула для многопользовательских матчей.
// score_i = (N - place_i) / (N - 1)   (1 — первое место, 0 — последнее)
// expected_i = 1 / (1 + 10^((avg_other - rating_i) / 400))
// delta_i = round(K * (score_i - expected_i)), K = 20
export function updateStatsAfterMatch(
  matchId: number,
  gameModuleId: string,
  results: MatchResult[],
): void {
  const ts = now();
  const n = results.length;
  if (n === 0) return;

  const ratings = new Map<number, number>();
  for (const r of results) {
    const row = db.prepare(
      'SELECT rating FROM profile_stats WHERE user_id = ? AND game_module_id = ?',
    ).get(r.userId, gameModuleId) as { rating: number } | undefined;
    ratings.set(r.userId, row?.rating ?? 1000);
  }

  const K = 20;
  const deltas = new Map<number, number>();
  for (const r of results) {
    const myRating = ratings.get(r.userId)!;
    const others = results.filter(o => o.userId !== r.userId).map(o => ratings.get(o.userId)!);
    const avgOther = others.length ? others.reduce((a, b) => a + b, 0) / others.length : myRating;
    const expected = 1 / (1 + Math.pow(10, (avgOther - myRating) / 400));
    // Ничья (флаг draw у результата) — ровно половина очка, независимо от места
    const score = r.draw ? 0.5 : n > 1 ? (n - r.place) / (n - 1) : 1;
    const delta = Math.round(K * (score - expected));
    deltas.set(r.userId, delta);
  }

  for (const r of results) {
    const delta = deltas.get(r.userId)!;
    const newRating = ratings.get(r.userId)! + delta;
    // Ничья не увеличивает счётчик побед (обоим place = 1)
    const isWin = r.place === 1 && !r.draw ? 1 : 0;

    // Статистика по игре
    db.prepare(`
      INSERT INTO profile_stats (user_id, game_module_id, matches_played, wins, rating, updated_at)
      VALUES (?, ?, 1, ?, ?, ?)
      ON CONFLICT(user_id, game_module_id) DO UPDATE SET
        matches_played = matches_played + 1,
        wins = wins + ?,
        rating = ?,
        updated_at = ?
    `).run(r.userId, gameModuleId, isWin, newRating, ts, isWin, newRating, ts);

    // Глобальный счётчик (rating не используется, оставляем 1000)
    db.prepare(`
      INSERT INTO profile_stats (user_id, game_module_id, matches_played, wins, rating, updated_at)
      VALUES (?, 'global', 1, ?, 1000, ?)
      ON CONFLICT(user_id, game_module_id) DO UPDATE SET
        matches_played = matches_played + 1,
        wins = wins + ?,
        updated_at = ?
    `).run(r.userId, isWin, ts, isWin, ts);

    // История рейтинга
    db.prepare(`
      INSERT INTO rating_history (user_id, game_module_id, rating, delta, match_id, recorded_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(r.userId, gameModuleId, newRating, delta, matchId, ts);
  }
}