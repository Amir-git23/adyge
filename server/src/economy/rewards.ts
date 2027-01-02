import { tx } from '../db/db.ts';
import { credit, hasTransaction } from './wallet.ts';
import { findRule } from './rules.ts';
import { updateTankCareer, statNum } from '../achievements/check.ts';
import type { MatchResult } from '../../../shared/src/index.ts';

export interface RewardBreakdownItem {
  reason: string;
  amount: number;
}

export interface RewardResult {
  userId: number;
  currency: number;
  breakdown: RewardBreakdownItem[];
}

export const TANKS_MODULE_ID = 'tanks';

// Начисляет награды за матч. Идемпотентно (по source_type='match', source_id=matchId, reason).
export function distributeMatchRewards(
  matchId: number,
  gameModuleId: string,
  results: MatchResult[],
): RewardResult[] {
  const out: RewardResult[] = [];
  const tanks = gameModuleId === TANKS_MODULE_ID;
  const players = results.length;

  for (const r of results) {
    let total = 0;
    const breakdown: RewardBreakdownItem[] = [];

    // Одна причина = одна транзакция: сумма правила × количество (кратные награды «Танков»)
    const pay = (reason: string, count = 1): void => {
      if (count < 1 || hasTransaction('match', matchId, reason, r.userId)) return;
      const rule = findRule(reason, gameModuleId, r.userId);
      const amount = (rule?.amount ?? 0) * count;
      if (!rule || rule.amount <= 0 || amount <= 0) return;
      credit(r.userId, amount, { reason, sourceType: 'match', sourceId: matchId });
      total += amount;
      breakdown.push({ reason, amount });
    };

    const settle = (): void => {
      const s: Record<string, any> = r.stats && typeof r.stats === 'object' ? r.stats : {};

      if (tanks) updateTankCareer(r.userId, s, r.place, !!r.draw, matchId);

      // Участие
      pay('match_play');

      // Победа (ничья не считается победой — для неё своё правило match_draw)
      if (r.place === 1 && !r.draw) pay('match_win');

      // Ничья: начисляется один раз за матч (идемпотентно, как участие и победа)
      if (r.draw) pay('match_draw');

      if (!tanks) return;

      // ─── Награды «Танков»: правило × показатель боя, нулевые не начисляются ───
      const n = (key: string): number => Math.max(0, statNum(s[key]));
      // боты не оплачиваются: только живые противники
      pay('tanks_kill', n('kills') - n('botKills'));
      pay('tanks_damage', Math.floor((n('damage') - n('botDamage')) / 100));
      pay('tanks_capture', n('captures'));
      pay('tanks_turret_kill', n('turretKills'));
      // Призовые места — не ничья и хватает соперников
      if (!r.draw && r.place === 2 && players >= 3) pay('tanks_place_2');
      if (!r.draw && r.place === 3 && players >= 4) pay('tanks_place_3');
      pay('tanks_first_blood', n('firstBlood') >= 1 ? 1 : 0);
      if (n('bestStreak') >= 3) pay('tanks_streak', n('bestStreak'));
      pay('tanks_leader_kill', n('leaderKills'));
      pay('tanks_revenge', n('revenges'));
      pay('tanks_ricochet_kill', n('ricochetKills'));
      pay('tanks_ram_kill', n('ramKills'));
      pay('tanks_mine_kill', n('mineKills'));
      if (n('accuracy') >= 40 && n('shots') >= 10) pay('tanks_accuracy');
      pay('tanks_point', n('points'));
    };

    // «Танки»: карьера и все начисления игрока — одной транзакцией, чтобы повторный
    // расчёт того же матча не удвоил ни статистику, ни жьгъэ
    if (tanks) tx(settle);
    else settle();

    out.push({ userId: r.userId, currency: total, breakdown });
  }

  return out;
}
