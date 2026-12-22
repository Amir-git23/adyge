import { credit, hasTransaction } from './wallet.ts';
import { findRule } from './rules.ts';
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

// Начисляет награды за матч. Идемпотентно (по source_type='match', source_id=matchId, reason).
export function distributeMatchRewards(
  matchId: number,
  gameModuleId: string,
  results: MatchResult[],
): RewardResult[] {
  const out: RewardResult[] = [];

  for (const r of results) {
    let total = 0;
    const breakdown: RewardBreakdownItem[] = [];

    // Участие
    if (!hasTransaction('match', matchId, 'match_play', r.userId)) {
      const rule = findRule('match_play', gameModuleId, r.userId);
      if (rule && rule.amount > 0) {
        credit(r.userId, rule.amount, {
          reason: 'match_play',
          sourceType: 'match',
          sourceId: matchId,
        });
        total += rule.amount;
        breakdown.push({ reason: 'match_play', amount: rule.amount });
      }
    }

    // Победа
    if (r.place === 1) {
      if (!hasTransaction('match', matchId, 'match_win', r.userId)) {
        const rule = findRule('match_win', gameModuleId, r.userId);
        if (rule && rule.amount > 0) {
          credit(r.userId, rule.amount, {
            reason: 'match_win',
            sourceType: 'match',
            sourceId: matchId,
          });
          total += rule.amount;
          breakdown.push({ reason: 'match_win', amount: rule.amount });
        }
      }
    }

    out.push({ userId: r.userId, currency: total, breakdown });
  }

  return out;
}