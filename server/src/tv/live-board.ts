import { db } from '../db/db.ts';

/**
 * Живое табло для ТВ — публичная интересная информация для всех.
 * Считается быстро на маленьких SQLite-выборках, ТВ опрашивает раз в 10с.
 */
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

  // ── Общий рейтинг: топ по всем матчам («Адыгэ ПСОРИ» — по рейтингу) ──────
  const overallTop = db.prepare(`
    SELECT u.id, u.nickname, ps.rating, ps.wins, ps.matches_played
    FROM profile_stats ps JOIN users u ON u.id = ps.user_id
    WHERE ps.game_module_id = 'mountain_aul' AND ps.matches_played > 0
    ORDER BY ps.rating DESC, ps.wins DESC LIMIT 10
  `).all() as any[];

  // ── Рекорды аула ────────────────────────────────────────────────────────
  // Лучший счёт за одну партию
  const bestMatchRow = db.prepare(`
    SELECT u.nickname, mp.score
    FROM match_players mp
    JOIN matches m ON m.id = mp.match_id AND m.finished_at IS NOT NULL AND m.game_module_id = 'mountain_aul'
    JOIN users u ON u.id = mp.user_id
    ORDER BY mp.score DESC LIMIT 1
  `).get() as any;

  // Король побед (больше всех побед в матче)
  const mostWins = db.prepare(`
    SELECT u.nickname, ps.wins
    FROM profile_stats ps JOIN users u ON u.id = ps.user_id
    WHERE ps.game_module_id = 'mountain_aul' AND ps.wins > 0
    ORDER BY ps.wins DESC LIMIT 1
  `).get() as any;

  // MVP-король: чаще всех признавался лучшим игроком матча
  const mvpKing = db.prepare(`
    SELECT u.nickname, COUNT(*) as cnt
    FROM match_awards ma JOIN users u ON u.id = ma.user_id
    WHERE ma.type = 'mvp' AND ma.user_id IS NOT NULL
    GROUP BY ma.user_id ORDER BY cnt DESC LIMIT 1
  `).get() as any;

  // Всего матчей сыграно
  const matchesTotal = (db.prepare(`
    SELECT COUNT(*) as c FROM matches
    WHERE finished_at IS NOT NULL AND game_module_id = 'mountain_aul'
  `).get() as any).c;

  // Доля побед альмастов (по последним 60 завершённым матчам) — забавный публичный факт
  let mafiaWinsPct: number | null = null;
  try {
    const rows = db.prepare(`
      SELECT result_json FROM matches
      WHERE finished_at IS NOT NULL AND game_module_id = 'mountain_aul'
      ORDER BY finished_at DESC LIMIT 60
    `).all() as any[];
    let mafia = 0, total = 0;
    for (const r of rows) {
      const arr = JSON.parse(r.result_json);
      if (!Array.isArray(arr) || !arr.length) continue;
      const first = arr[0]?.stats;
      if (first && typeof first.won === 'boolean') {
        total++;
        if (first.isMafia === first.won) mafia++;
      }
    }
    if (total > 0) mafiaWinsPct = Math.round((mafia / total) * 100);
  } catch { /* нет матчей — пропускаем */ }

  // ── Итоги дня ───────────────────────────────────────────────────────────
  const earnedToday = (db.prepare(`
    SELECT COALESCE(SUM(t.amount), 0) as s FROM transactions t WHERE t.amount > 0 AND t.created_at >= ?
  `).get(fromTs) as any).s;
  const matchesToday = (db.prepare(`
    SELECT COUNT(*) as c FROM matches WHERE finished_at >= ?
  `).get(fromTs) as any).c;

  return {
    topEarners: topEarners.map(e => ({ userId: e.id, nickname: e.nickname, earned: e.earned })),
    latestAchievements: latestAch.map(a => ({ nickname: a.nickname, name: a.ach_name, at: a.unlocked_at })),
    tournament: tournamentOut,
    collectiveCases: collectiveCases.map(cc => ({
      id: cc.id, caseName: cc.case_name, roomCode: cc.room_code,
      keysNeeded: cc.keys_needed, keysCollected: cc.keys_collected,
      distribution: cc.distribution,
    })),
    overallTop: overallTop.map(p => ({
      userId: p.id, nickname: p.nickname,
      rating: p.rating, wins: p.wins, matches: p.matches_played,
    })),
    records: {
      bestMatch: bestMatchRow ? { nickname: bestMatchRow.nickname, score: bestMatchRow.score } : null,
      mostWins: mostWins ? { nickname: mostWins.nickname, wins: mostWins.wins } : null,
      mvpKing: mvpKing ? { nickname: mvpKing.nickname, count: mvpKing.cnt } : null,
      matchesTotal,
      mafiaWinsPct,
    },
    today: { earned: earnedToday, matches: matchesToday },
  };
}
