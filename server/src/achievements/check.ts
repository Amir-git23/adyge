import { db, now } from '../db/db.ts';
import { credit } from '../economy/wallet.ts';
import { grantItem } from '../inventory/items.ts';

export interface UnlockedAchievement {
  id: number;
  code: string;
  name: string;
  description: string | null;
  rewards: Array<{
    type: 'currency' | 'item';
    amount?: number;
    itemId?: number;
    quantity?: number;
  }>;
}

export function checkAchievements(userId: number): UnlockedAchievement[] {
  const achievements = db.prepare('SELECT * FROM achievements WHERE active = 1').all() as any[];
  const unlocked: UnlockedAchievement[] = [];

  for (const a of achievements) {
    const already = db.prepare(
      'SELECT 1 FROM user_achievements WHERE user_id = ? AND achievement_id = ?',
    ).get(userId, a.id);
    if (already) continue;

    if (!checkCondition(userId, a.condition_type, a.condition_value, a.condition_game_module_id)) {
      continue;
    }

    const ts = now();
    db.prepare('INSERT INTO user_achievements (user_id, achievement_id, unlocked_at) VALUES (?, ?, ?)')
      .run(userId, a.id, ts);

    const rewards = db.prepare('SELECT * FROM achievement_rewards WHERE achievement_id = ?')
      .all(a.id) as any[];

    for (const rw of rewards) {
      if (rw.reward_type === 'currency' && rw.currency_amount > 0) {
        credit(userId, rw.currency_amount, {
          reason: 'achievement',
          sourceType: 'achievement',
          sourceId: a.id,
        });
      } else if (rw.reward_type === 'item' && rw.item_id) {
        grantItem(userId, rw.item_id, rw.item_quantity || 1, 'achievement', a.id);
      }
    }

    unlocked.push({
      id: a.id,
      code: a.code,
      name: a.name,
      description: a.description,
      rewards: rewards.map(rw => ({
        type: rw.reward_type,
        amount: rw.currency_amount || undefined,
        itemId: rw.item_id || undefined,
        quantity: rw.item_quantity || undefined,
      })),
    });
  }

  return unlocked;
}

function checkCondition(
  userId: number,
  type: string,
  value: number,
  gameModuleId: string | null,
): boolean {
  if (type === 'matches_played') {
    const row = db.prepare(
      'SELECT matches_played FROM profile_stats WHERE user_id = ? AND game_module_id = ?',
    ).get(userId, gameModuleId || 'global') as { matches_played: number } | undefined;
    return (row?.matches_played ?? 0) >= value;
  }

  if (type === 'wins') {
    const row = db.prepare(
      'SELECT wins FROM profile_stats WHERE user_id = ? AND game_module_id = ?',
    ).get(userId, gameModuleId || 'global') as { wins: number } | undefined;
    return (row?.wins ?? 0) >= value;
  }

  if (type === 'rating') {
    if (!gameModuleId) return false;
    const row = db.prepare(
      'SELECT rating FROM profile_stats WHERE user_id = ? AND game_module_id = ?',
    ).get(userId, gameModuleId) as { rating: number } | undefined;
    return (row?.rating ?? 1000) >= value;
  }

  // Накопительные условия «Танков» (таблица tank_career): value — порог
  const careerCol = TANKS_CAREER_CONDITIONS[type];
  if (careerCol) {
    const row = db.prepare(`SELECT ${careerCol} AS value FROM tank_career WHERE user_id = ?`)
      .get(userId) as { value: number } | undefined;
    return (row?.value ?? 0) >= value;
  }

  // case_opens, item_collected, streak — добавим, когда появятся кейсы/предметы
  return false;
}

/** Накопительные достижения «Танков»: код условия → колонка карьеры */
export const TANKS_CAREER_CONDITIONS: Record<string, string> = {
  tanks_matches: 'matches',
  tanks_wins: 'wins',
  tanks_kills: 'kills',
  tanks_damage: 'damage',
  tanks_captures: 'captures',
  tanks_turrets: 'turrets_destroyed',
  tanks_ricochet_kills: 'ricochet_kills',
  tanks_mine_kills: 'mine_kills',
  tanks_ram_kills: 'ram_kills',
  tanks_best_streak: 'best_streak',
};

// ─── Карьера в «Танках»: статистика за все бои ────────────────────────────────
// Один бой засчитывается один раз: при переданном matchId повторный вызов
// с тем же matchId ничего не меняет (возвращает false).

/** Число из статистики боя: отсутствующее или нечисловое поле = 0 */
export function statNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Заносит итог боя в карьеру игрока (tank_career): бои и победы +1/0,
 * остальные показатели суммируются, лучшая серия — максимум.
 * stats — статистика игрока из результатов модуля «Танки».
 */
export function updateTankCareer(
  userId: number,
  stats: Record<string, any> | null | undefined,
  place: number,
  draw: boolean,
  matchId?: number,
): boolean {
  const s = stats || {};
  if (matchId != null) {
    const row = db.prepare('SELECT last_match_id FROM tank_career WHERE user_id = ?').get(userId) as { last_match_id: number | null } | undefined;
    if (row && row.last_match_id === matchId) return false;
  }
  const count = (v: unknown): number => Math.max(0, Math.floor(statNum(v)));
  const win = place === 1 && !draw ? 1 : 0;
  db.prepare(`
    INSERT INTO tank_career (user_id, matches, wins, kills, deaths, damage, points, captures, turrets_destroyed,
      best_streak, ricochet_kills, mine_kills, ram_kills, last_match_id, updated_at)
    VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      matches = matches + 1,
      wins = wins + excluded.wins,
      kills = kills + excluded.kills,
      deaths = deaths + excluded.deaths,
      damage = damage + excluded.damage,
      points = points + excluded.points,
      captures = captures + excluded.captures,
      turrets_destroyed = turrets_destroyed + excluded.turrets_destroyed,
      best_streak = MAX(best_streak, excluded.best_streak),
      ricochet_kills = ricochet_kills + excluded.ricochet_kills,
      mine_kills = mine_kills + excluded.mine_kills,
      ram_kills = ram_kills + excluded.ram_kills,
      last_match_id = excluded.last_match_id,
      updated_at = excluded.updated_at
  `).run(
    userId, win, count(s.kills), count(s.deaths), count(s.damage), count(s.points), count(s.captures),
    count(s.turrets), count(s.bestStreak), count(s.ricochetKills), count(s.mineKills), count(s.ramKills),
    matchId ?? null, now(),
  );
  return true;
}