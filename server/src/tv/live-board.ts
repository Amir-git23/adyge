import { db } from '../db/db.ts';

export function buildLiveBoard() {
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const fromTs = startOfDay.getTime();

  const topEarners = db.prepare(`
    SELECT u.id, u.nickname, SUM(t.amount) as earned
    FROM transactions t JOIN users u ON u.id = t.user_id
    WHERE t.amount > 0 AND t.created_at >= ?
    GROUP BY u.id ORDER BY earned DESC LIMIT 5
  `).all(fromTs) as any[];

  const latestAch = db.prepare(`
    SELECT ua.unlocked_at, u.nickname, a.name as ach_name
    FROM user_achievements ua
    JOIN users u ON u.id = ua.user_id
    JOIN achievements a ON a.id = ua.achievement_id
    WHERE ua.unlocked_at >= ?
    ORDER BY ua.unlocked_at DESC LIMIT 5
  `).all(fromTs) as any[];

  const tournament = db.prepare(`
    SELECT * FROM tournaments
    WHERE status IN ('draft', 'active')
    ORDER BY (CASE WHEN status = 'active' THEN 0 ELSE 1 END), created_at DESC
    LIMIT 1
  `).get() as any;

  let tournamentOut: any = null;
  if (tournament) {
    const cnt = (db.prepare('SELECT COUNT(*) as c FROM tournament_participants WHERE tournament_id = ?').get(tournament.id) as any).c;
    const topParticipants = db.prepare(`
      SELECT u.nickname, tp.points
      FROM tournament_participants tp JOIN users u ON u.id = tp.user_id
      WHERE tp.tournament_id = ?
      ORDER BY tp.points DESC, tp.wins DESC LIMIT 3
    `).all(tournament.id) as any[];
    tournamentOut = {
      id: tournament.id, name: tournament.name, status: tournament.status,
      gameModuleId: tournament.game_module_id,
      roundsPlanned: tournament.rounds_planned, currentRound: tournament.current_round,
      participantsCount: cnt,
      top: topParticipants.map(p => ({ nickname: p.nickname, points: p.points })),
      startedAt: tournament.started_at,
    };
  }

  const collectiveCases = db.prepare(`
    SELECT cc.*, c.name as case_name, r.join_code as room_code
    FROM collective_cases cc
    JOIN cases c ON c.id = cc.case_id
    JOIN rooms r ON r.id = cc.room_id
    WHERE cc.status = 'collecting'
    ORDER BY cc.created_at DESC LIMIT 3
  `).all() as any[];

  return {
    topEarners: topEarners.map(e => ({ userId: e.id, nickname: e.nickname, earned: e.earned })),
    latestAchievements: latestAch.map(a => ({ nickname: a.nickname, name: a.ach_name, at: a.unlocked_at })),
    tournament: tournamentOut,
    collectiveCases: collectiveCases.map(cc => ({
      id: cc.id, caseName: cc.case_name, roomCode: cc.room_code,
      keysNeeded: cc.keys_needed, keysCollected: cc.keys_collected,
      distribution: cc.distribution,
    })),
  };
}