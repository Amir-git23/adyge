import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../auth/middleware.ts';
import { db } from '../db/db.ts';
import { getBalance } from '../economy/wallet.ts';
import { AppError } from '../utils/errors.ts';

export const meRouter = Router();

const NicknameRequestSchema = z.string()
  .trim()
  .min(3, 'Ник: минимум 3 символа')
  .max(16, 'Ник: максимум 16 символов')
  .regex(/^[\p{L}\p{N}_]+$/u, 'Ник: буквы, цифры, _');

meRouter.get('/', requireAuth, (req, res) => {
  const userId = req.user!.userId;
  const user = db.prepare(
    'SELECT id, nickname, avatar_item_id, created_at, must_change_pin FROM users WHERE id = ?',
  ).get(userId) as any;

  const eqFull = db.prepare(`
    SELECT ue.slot, i.id, i.code, i.name, i.category, i.preview_config, i.asset_path,
           r.name as rarity_name, r.color as rarity_color
    FROM user_equipped ue
    JOIN items i ON i.id = ue.item_id
    LEFT JOIN rarities r ON r.id = i.rarity_id
    WHERE ue.user_id = ?
  `).all(userId) as any[];

  const equippedDetails: Record<string, any> = {};
  for (const e of eqFull) {
    let cfg: any = null;
    try { cfg = e.preview_config ? JSON.parse(e.preview_config) : null; } catch {}
    equippedDetails[e.slot] = {
      itemId: e.id, code: e.code, name: e.name, category: e.category,
      previewConfig: cfg, assetPath: e.asset_path,
      rarityName: e.rarity_name, rarityColor: e.rarity_color,
    };
  }

  res.json({
    user: {
      id: user.id,
      nickname: user.nickname,
      avatarItemId: user.avatar_item_id,
      createdAt: user.created_at,
      mustChangePin: user.must_change_pin === 1,
      roles: req.user!.roles,
      balance: getBalance(userId),
      equippedDetails,
    },
  });
});

meRouter.get('/stats', requireAuth, (req, res) => {
  const rows = db.prepare(`
    SELECT game_module_id, matches_played, wins, rating, updated_at
    FROM profile_stats WHERE user_id = ?
  `).all(req.user!.userId) as any[];

  res.json({
    stats: rows.map(r => ({
      gameModuleId: r.game_module_id,
      matchesPlayed: r.matches_played,
      wins: r.wins,
      winrate: r.matches_played > 0 ? r.wins / r.matches_played : 0,
      rating: r.rating,
      updatedAt: r.updated_at,
    })),
  });
});

meRouter.get('/matches', requireAuth, (req, res) => {
  const limit = Math.min(Number(req.query.limit || 20), 100);
  const rows = db.prepare(`
    SELECT m.id, m.game_module_id, m.started_at, m.finished_at,
           mp.place, mp.score, r.join_code as room_code
    FROM match_players mp
    JOIN matches m ON m.id = mp.match_id
    LEFT JOIN rooms r ON r.id = m.room_id
    WHERE mp.user_id = ?
    ORDER BY m.started_at DESC
    LIMIT ?
  `).all(req.user!.userId, limit) as any[];

  res.json({
    matches: rows.map(r => ({
      matchId: r.id,
      gameModuleId: r.game_module_id,
      startedAt: r.started_at,
      finishedAt: r.finished_at,
      place: r.place,
      score: r.score,
      roomCode: r.room_code,
    })),
  });
});

meRouter.get('/transactions', requireAuth, (req, res) => {
  const limit = Math.min(Number(req.query.limit || 50), 200);
  const rows = db.prepare(`
    SELECT id, amount, balance_after, reason, source_type, source_id, note, created_at
    FROM transactions WHERE user_id = ?
    ORDER BY created_at DESC LIMIT ?
  `).all(req.user!.userId, limit) as any[];

  res.json({
    transactions: rows.map(r => ({
      id: r.id, amount: r.amount, balanceAfter: r.balance_after,
      reason: r.reason, sourceType: r.source_type, sourceId: r.source_id,
      note: r.note, createdAt: r.created_at,
    })),
  });
});

meRouter.get('/achievements', requireAuth, (req, res) => {
  const all = db.prepare(`
    SELECT a.*, ua.unlocked_at
    FROM achievements a
    LEFT JOIN user_achievements ua ON ua.achievement_id = a.id AND ua.user_id = ?
    WHERE a.active = 1
    ORDER BY
      CASE a.rarity
        WHEN 'mythic' THEN 5 WHEN 'legendary' THEN 4 WHEN 'epic' THEN 3
        WHEN 'rare' THEN 2 ELSE 1
      END DESC, a.id
  `).all(req.user!.userId) as any[];

  const rewards = db.prepare(`
    SELECT achievement_id, reward_type, currency_amount, item_id, item_quantity
    FROM achievement_rewards
  `).all() as any[];

  const rewardsByAch = new Map<number, any[]>();
  for (const r of rewards) {
    if (!rewardsByAch.has(r.achievement_id)) rewardsByAch.set(r.achievement_id, []);
    rewardsByAch.get(r.achievement_id)!.push({
      type: r.reward_type,
      amount: r.currency_amount || undefined,
      itemId: r.item_id || undefined,
      quantity: r.item_quantity || undefined,
    });
  }

  res.json({
    achievements: all.map(a => {
      const unlocked = !!a.unlocked_at;
      const hidden = a.hidden === 1 && !unlocked;
      return {
        id: a.id, code: a.code, name: a.name,
        // скрытое условие: описание показываем только после разблокировки
        description: hidden ? null : a.description,
        hint: hidden ? `Подсказка: ${a.hint ?? 'условие скрыто до получения'}` : null,
        hidden: a.hidden === 1,
        rarity: a.rarity || 'common',
        icon: a.icon,
        conditionType: hidden ? null : a.condition_type,
        conditionValue: hidden ? null : a.condition_value,
        gameModuleId: a.condition_game_module_id,
        unlocked, unlockedAt: a.unlocked_at,
        rewards: rewardsByAch.get(a.id) || [],
      };
    }),
  });
});

meRouter.post('/nickname/request', requireAuth, (req, res, next) => {
  try {
    const body = z.object({
      newNickname: NicknameRequestSchema,
    }).parse(req.body);
    const userId = req.user!.userId;

    const current = db.prepare('SELECT nickname FROM users WHERE id = ?').get(userId) as any;
    if (current.nickname === body.newNickname) {
      throw new AppError('VALIDATION', 'Это уже ваш текущий ник', 422);
    }

    const pending = db.prepare(
      "SELECT 1 FROM nickname_requests WHERE user_id = ? AND status = 'pending'",
    ).get(userId);
    if (pending) throw new AppError('CONFLICT', 'У вас уже есть заявка на рассмотрении', 409);

    const last = db.prepare(
      'SELECT created_at FROM nickname_requests WHERE user_id = ? ORDER BY id DESC LIMIT 1',
    ).get(userId) as any;
    if (last && Date.now() - last.created_at < 24 * 3600 * 1000) {
      throw new AppError('VALIDATION', 'Можно подавать одну заявку в сутки', 422);
    }

    const taken = db.prepare('SELECT id FROM users WHERE nickname = ?').get(body.newNickname);
    if (taken) throw new AppError('CONFLICT', 'Этот ник уже занят', 409);

    db.prepare(`
      INSERT INTO nickname_requests (user_id, old_nickname, new_nickname, status, created_at)
      VALUES (?, ?, ?, 'pending', ?)
    `).run(userId, current.nickname, body.newNickname, Date.now());

    res.json({ ok: true });
  } catch (e) { next(e); }
});

meRouter.get('/nickname/request', requireAuth, (req, res) => {
  const row = db.prepare(`
    SELECT id, old_nickname, new_nickname, status, created_at, reviewed_at, reject_reason
    FROM nickname_requests WHERE user_id = ? ORDER BY id DESC LIMIT 1
  `).get(req.user!.userId) as any;
  if (!row) return res.json({ request: null });
  res.json({
    request: {
      id: row.id, oldNickname: row.old_nickname, newNickname: row.new_nickname,
      status: row.status, createdAt: row.created_at,
      reviewedAt: row.reviewed_at, rejectReason: row.reject_reason,
    },
  });
});

/**
 * Детальная личная статистика для графиков:
 * тренд винрейта, тренд рейтинга, средняя длительность, любимые роли,
 * активность по часам (личная тепловая карта).
 */
meRouter.get('/stats-detail', requireAuth, (req, res) => {
  const userId = req.user!.userId;
  const game = req.query.game ? String(req.query.game) : null;

  const gameFilter = game ? 'AND m.game_module_id = ?' : '';
  const params: any[] = game ? [userId, game] : [userId];

  const rows = db.prepare(`
    SELECT m.id, m.game_module_id, m.started_at, m.finished_at,
           mp.place, mp.score, mp.stats_json
    FROM match_players mp
    JOIN matches m ON m.id = mp.match_id
    WHERE mp.user_id = ? AND m.finished_at IS NOT NULL ${gameFilter}
    ORDER BY m.started_at ASC
    LIMIT 300
  `).all(...params) as any[];

  // Тренд винрейта (кумулятивный) + длительности
  const winrateTrend: Array<{ ts: number; matchId: number; place: number; winrate: number; won: boolean }> = [];
  const durations: Array<{ matchId: number; ts: number; durationMin: number }> = [];
  const hourActivity = Array.from({ length: 24 }, () => 0);
  const roleCounts = new Map<string, number>();
  let wins = 0;

  for (const r of rows) {
    const won = r.place === 1;
    if (won) wins++;
    winrateTrend.push({
      ts: r.started_at, matchId: r.id, place: r.place,
      winrate: wins / winrateTrend.length, won,
    });
    if (r.finished_at) {
      durations.push({
        matchId: r.id, ts: r.started_at,
        durationMin: Math.max(1, Math.round((r.finished_at - r.started_at) / 60000)),
      });
    }
    const d = new Date(r.started_at);
    hourActivity[d.getHours()]++;
    try {
      const st = r.stats_json ? JSON.parse(r.stats_json) : null;
      if (st?.role) roleCounts.set(st.role, (roleCounts.get(st.role) || 0) + 1);
    } catch {}
  }

  const avgDurationMin = durations.length
    ? durations.reduce((s, d) => s + d.durationMin, 0) / durations.length
    : null;

  // Тренд рейтинга ELO
  const ratingParams: any[] = [userId];
  let ratingWhere = 'user_id = ?';
  if (game) { ratingWhere += ' AND game_module_id = ?'; ratingParams.push(game); }
  const ratingRows = db.prepare(`
    SELECT rating, delta, recorded_at FROM rating_history
    WHERE ${ratingWhere} ORDER BY recorded_at ASC LIMIT 300
  `).all(...ratingParams) as any[];

  res.json({
    game: game || 'all',
    totalMatches: rows.length,
    wins,
    winrate: rows.length ? wins / rows.length : 0,
    avgDurationMin,
    medianDurationMin: durations.length
      ? [...durations.map(d => d.durationMin)].sort((a, b) => a - b)[Math.floor(durations.length / 2)]
      : null,
    winrateTrend: winrateTrend.slice(-100),
    ratingTrend: ratingRows.map(r => ({ ts: r.recorded_at, rating: r.rating, delta: r.delta })),
    durations: durations.slice(-50),
    favoriteRoles: [...roleCounts.entries()].sort((a, b) => b[1] - a[1]).map(([role, count]) => ({ role, count })),
    activityByHour: hourActivity,
  });
});

meRouter.get('/rating-history', requireAuth, (req, res) => {
  const game = req.query.game ? String(req.query.game) : null;
  const limit = Math.min(Number(req.query.limit || 100), 300);
  let rows;
  if (game) {
    rows = db.prepare(`
      SELECT game_module_id, rating, delta, recorded_at
      FROM rating_history WHERE user_id = ? AND game_module_id = ?
      ORDER BY recorded_at ASC LIMIT ?
    `).all(req.user!.userId, game, limit);
  } else {
    rows = db.prepare(`
      SELECT game_module_id, rating, delta, recorded_at
      FROM rating_history WHERE user_id = ?
      ORDER BY recorded_at ASC LIMIT ?
    `).all(req.user!.userId, limit);
  }
  res.json({
    history: (rows as any[]).map(r => ({
      gameModuleId: r.game_module_id,
      rating: r.rating,
      delta: r.delta,
      recordedAt: r.recorded_at,
    })),
  });
});

meRouter.get('/dashboard', requireAuth, (req, res) => {
  const userId = req.user!.userId;
  const days: Array<{ key: string; label: string; start: number; end: number }> = [];
  const nowDate = new Date();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() - i);
    const start = d.getTime();
    const end = start + 24 * 3600 * 1000;
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const label = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'][d.getDay()];
    days.push({ key, label, start, end });
  }
  const fromTs = days[0].start;

  const user = db.prepare('SELECT id, nickname, avatar_item_id, created_at FROM users WHERE id = ?').get(userId) as any;
  const globalStat = db.prepare("SELECT matches_played, wins, rating FROM profile_stats WHERE user_id = ? AND game_module_id = 'global'").get(userId) as any;
  const gameStats = db.prepare(`SELECT game_module_id, matches_played, wins, rating FROM profile_stats WHERE user_id = ? AND game_module_id != 'global' ORDER BY matches_played DESC`).all(userId) as any[];
  const matches = db.prepare(`SELECT m.id, m.game_module_id, m.started_at, m.finished_at, mp.place, mp.score FROM match_players mp JOIN matches m ON m.id = mp.match_id WHERE mp.user_id = ? ORDER BY m.started_at DESC LIMIT 5`).all(userId) as any[];
  const matchDays = db.prepare(`SELECT m.started_at FROM match_players mp JOIN matches m ON m.id = mp.match_id WHERE mp.user_id = ? AND m.started_at >= ?`).all(userId, fromTs) as any[];
  const txDays = db.prepare(`SELECT amount, created_at FROM transactions WHERE user_id = ? AND created_at >= ?`).all(userId, fromTs) as any[];
  const caseDays = db.prepare(`SELECT created_at FROM case_openings WHERE user_id = ? AND created_at >= ? AND revoked_at IS NULL`).all(userId, fromTs) as any[];

  const caseOpensTotal = (db.prepare('SELECT COUNT(*) as c FROM case_openings WHERE user_id = ? AND revoked_at IS NULL').get(userId) as any).c;
  const itemsOwned = (db.prepare('SELECT COALESCE(SUM(quantity),0) as c FROM user_inventory WHERE user_id = ?').get(userId) as any).c;
  const achievementsUnlocked = (db.prepare('SELECT COUNT(*) as c FROM user_achievements WHERE user_id = ?').get(userId) as any).c;
  const txRecent = db.prepare(`SELECT amount, balance_after, created_at FROM transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 10`).all(userId) as any[];

  const activity7d = days.map(d => ({
    day: d.key, label: d.label,
    matches: matchDays.filter(x => x.started_at >= d.start && x.started_at < d.end).length,
    caseOpens: caseDays.filter(x => x.created_at >= d.start && x.created_at < d.end).length,
    earned: txDays.filter(x => x.created_at >= d.start && x.created_at < d.end && x.amount > 0).reduce((s, x) => s + x.amount, 0),
  }));

  const todayKey = days[days.length - 1].key;
  const todayOpens = activity7d.find(d => d.day === todayKey)?.caseOpens ?? 0;
  const totalMatches = globalStat?.matches_played ?? 0;
  const totalWins = globalStat?.wins ?? 0;

  const nextAch = db.prepare(`
    SELECT a.id, a.name, a.condition_type, a.condition_value,
           CASE WHEN a.condition_type = 'matches_played'
                THEN (SELECT COALESCE(matches_played,0) FROM profile_stats WHERE user_id = ? AND game_module_id = COALESCE(a.condition_game_module_id, 'global'))
                WHEN a.condition_type = 'wins'
                THEN (SELECT COALESCE(wins,0) FROM profile_stats WHERE user_id = ? AND game_module_id = COALESCE(a.condition_game_module_id, 'global'))
                WHEN a.condition_type LIKE 'tanks_%'
                THEN (SELECT COALESCE(CASE a.condition_type
                        WHEN 'tanks_kills' THEN kills WHEN 'tanks_captures' THEN captures WHEN 'tanks_turrets' THEN turrets_destroyed
                        WHEN 'tanks_ricochet_kills' THEN ricochet_kills WHEN 'tanks_mine_kills' THEN mine_kills WHEN 'tanks_ram_kills' THEN ram_kills
                        WHEN 'tanks_wins' THEN wins WHEN 'tanks_matches' THEN matches ELSE 0 END, 0)
                      FROM tank_career WHERE user_id = ?)
                ELSE 0 END as progress
    FROM achievements a
    LEFT JOIN user_achievements ua ON ua.achievement_id = a.id AND ua.user_id = ?
    WHERE a.active = 1 AND ua.achievement_id IS NULL
    ORDER BY a.id LIMIT 1
  `).get(userId, userId, userId, userId) as any;

  const allUsersRatings = db.prepare(`SELECT user_id, AVG(rating) as r FROM profile_stats WHERE game_module_id != 'global' GROUP BY user_id ORDER BY r DESC`).all() as any[];
  const myIdx = allUsersRatings.findIndex(x => x.user_id === userId);
  const rank = myIdx >= 0 ? myIdx + 1 : null;

  res.json({
    user: { id: user.id, nickname: user.nickname, avatarItemId: user.avatar_item_id, createdAt: user.created_at },
    balance: getBalance(userId),
    summary: {
      matchesPlayed: totalMatches, wins: totalWins,
      winrate: totalMatches > 0 ? totalWins / totalMatches : 0,
      rating: globalStat?.rating ?? 1000,
      caseOpensTotal, todayCaseOpens: todayOpens, itemsOwned, achievementsUnlocked, rank,
    },
    activity7d,
    balanceSpark: txRecent.slice().reverse().map(t => t.balance_after),
    games: gameStats.map(g => ({
      gameModuleId: g.game_module_id, matchesPlayed: g.matches_played, wins: g.wins,
      winrate: g.matches_played > 0 ? g.wins / g.matches_played : 0, rating: g.rating,
    })),
    recentMatches: matches.map(m => ({
      matchId: m.id, gameModuleId: m.game_module_id, startedAt: m.started_at, place: m.place, score: m.score,
    })),
    nextAchievement: nextAch ? {
      id: nextAch.id, name: nextAch.name,
      progress: Math.min(nextAch.progress || 0, nextAch.condition_value),
      target: nextAch.condition_value,
    } : null,
  });
});