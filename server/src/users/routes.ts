import { Router } from 'express';
import { requireAuth } from '../auth/middleware.ts';
import { db } from '../db/db.ts';
import { AppError } from '../utils/errors.ts';

export const usersRouter = Router();

/**
 * Публичный профиль игрока: косметика, звания, статистика, любимые роли,
 * история матчей, достижения. Виден другим игрокам.
 */
usersRouter.get('/:id/profile', requireAuth, (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const user = db.prepare('SELECT id, nickname, avatar_item_id, created_at, last_seen_at FROM users WHERE id = ? AND status = ?')
      .get(id, 'active') as any;
    if (!user) throw new AppError('NOT_FOUND', 'Игрок не найден', 404);

    // Кастомизация (аватар/титул/анимации из магазина)
    const eqFull = db.prepare(`
      SELECT ue.slot, i.id, i.code, i.name, i.category, i.preview_config, i.asset_path,
             r.name as rarity_name, r.color as rarity_color
      FROM user_equipped ue
      JOIN items i ON i.id = ue.item_id
      LEFT JOIN rarities r ON r.id = i.rarity_id
      WHERE ue.user_id = ?
    `).all(id) as any[];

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

    // Статистика по играм (рейтинг ELO, винрейт)
    const statsRows = db.prepare(`
      SELECT game_module_id, matches_played, wins, rating, updated_at
      FROM profile_stats WHERE user_id = ? AND game_module_id != 'global'
      ORDER BY matches_played DESC
    `).all(id) as any[];

    const games = statsRows.map(s => {
      // Место в глобальном рейтинге этой игры
      const higher = (db.prepare(`
        SELECT COUNT(*) as c FROM profile_stats
        WHERE game_module_id = ? AND rating > ? AND user_id != ?
      `).get(s.game_module_id, s.rating, id) as any).c;
      return {
        gameModuleId: s.game_module_id,
        matchesPlayed: s.matches_played,
        wins: s.wins,
        winrate: s.matches_played > 0 ? s.wins / s.matches_played : 0,
        rating: s.rating,
        rank: higher + 1,
      };
    });

    const globalStat = db.prepare(`
      SELECT matches_played, wins FROM profile_stats WHERE user_id = ? AND game_module_id = 'global'
    `).get(id) as any;

    // Любимые роли (по последним матчам mountain_aul)
    const roleStatsRows = db.prepare(`
      SELECT mp.stats_json, m.game_module_id
      FROM match_players mp JOIN matches m ON m.id = mp.match_id
      WHERE mp.user_id = ? ORDER BY m.started_at DESC LIMIT 200
    `).all(id) as any[];
    const roleCounts = new Map<string, number>();
    for (const r of roleStatsRows) {
      if (r.game_module_id !== 'mountain_aul') continue;
      try {
        const st = r.stats_json ? JSON.parse(r.stats_json) : null;
        if (st?.role) roleCounts.set(st.role, (roleCounts.get(st.role) || 0) + 1);
      } catch {}
    }
    const favoriteRoles = [...roleCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([role, count]) => ({ role, count }));

    // Последние 10 матчей с составом участников
    const recentRows = db.prepare(`
      SELECT m.id, m.game_module_id, m.started_at, m.finished_at,
             mp.place, mp.score, r.join_code as room_code
      FROM match_players mp
      JOIN matches m ON m.id = mp.match_id
      LEFT JOIN rooms r ON r.id = m.room_id
      WHERE mp.user_id = ? AND m.finished_at IS NOT NULL
      ORDER BY m.started_at DESC LIMIT 10
    `).all(id) as any[];

    const recentMatches = recentRows.map(r => {
      const coplayers = db.prepare(`
        SELECT mp2.user_id, mp2.place, mp2.score, u.nickname
        FROM match_players mp2 JOIN users u ON u.id = mp2.user_id
        WHERE mp2.match_id = ?
        ORDER BY COALESCE(mp2.place, 99) ASC
      `).all(r.id) as any[];
      return {
        matchId: r.id,
        gameModuleId: r.game_module_id,
        startedAt: r.started_at,
        finishedAt: r.finished_at,
        durationMin: r.finished_at ? Math.max(1, Math.round((r.finished_at - r.started_at) / 60000)) : null,
        place: r.place,
        score: r.score,
        roomCode: r.room_code,
        players: coplayers.map(c => ({ userId: c.user_id, nickname: c.nickname, place: c.place, score: c.score })),
      };
    });

    // Достижения
    const achUnlocked = (db.prepare('SELECT COUNT(*) as c FROM user_achievements WHERE user_id = ?').get(id) as any).c;
    const topAchievements = db.prepare(`
      SELECT a.name, a.rarity, a.icon, ua.unlocked_at
      FROM user_achievements ua JOIN achievements a ON a.id = ua.achievement_id
      WHERE ua.user_id = ?
      ORDER BY ua.unlocked_at DESC LIMIT 5
    `).all(id) as any[];

    res.json({
      profile: {
        id: user.id,
        nickname: user.nickname,
        avatarItemId: user.avatar_item_id,
        createdAt: user.created_at,
        lastSeenAt: user.last_seen_at,
        equippedDetails,
        stats: {
          matchesPlayed: globalStat?.matches_played ?? 0,
          wins: globalStat?.wins ?? 0,
          winrate: globalStat && globalStat.matches_played > 0 ? globalStat.wins / globalStat.matches_played : 0,
        },
        games,
        favoriteRoles,
        recentMatches,
        achievements: {
          unlocked: achUnlocked,
          recent: topAchievements.map(a => ({ name: a.name, rarity: a.rarity, icon: a.icon, unlockedAt: a.unlocked_at })),
        },
      },
    });
  } catch (e) { next(e); }
});
