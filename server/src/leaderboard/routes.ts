import { Router } from 'express';
import { db } from '../db/db.ts';

export const leaderboardRouter = Router();

leaderboardRouter.get('/', (req, res) => {
  const game = String(req.query.game || 'global');
  const limit = Math.min(Number(req.query.limit || 50), 200);
  const q = String(req.query.q || '').trim();

  let rows;
  if (q) {
    rows = db.prepare(`
      SELECT ps.user_id, u.nickname, ps.rating, ps.matches_played, ps.wins
      FROM profile_stats ps JOIN users u ON u.id = ps.user_id
      WHERE ps.game_module_id = ? AND u.nickname LIKE ?
      ORDER BY ps.rating DESC LIMIT ?
    `).all(game, `%${q}%`, limit);
  } else {
    rows = db.prepare(`
      SELECT ps.user_id, u.nickname, ps.rating, ps.matches_played, ps.wins
      FROM profile_stats ps JOIN users u ON u.id = ps.user_id
      WHERE ps.game_module_id = ?
      ORDER BY ps.rating DESC LIMIT ?
    `).all(game, limit);
  }

  res.json({
    game,
    leaderboard: (rows as any[]).map((r, idx) => ({
      rank: idx + 1,
      userId: r.user_id,
      nickname: r.nickname,
      rating: r.rating,
      matchesPlayed: r.matches_played,
      wins: r.wins,
    })),
  });
});