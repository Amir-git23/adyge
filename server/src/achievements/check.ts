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

  // case_opens, item_collected, streak — добавим, когда появятся кейсы/предметы
  return false;
}