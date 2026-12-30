import { db, now } from '../db/db.ts';

export interface EconomyRule {
  id: number;
  scope: 'global' | 'game' | 'user';
  gameModuleId: string | null;
  userId: number | null;
  event: string;
  amount: number;
}

function mapRule(r: any): EconomyRule {
  return {
    id: r.id,
    scope: r.scope,
    gameModuleId: r.game_module_id,
    userId: r.user_id,
    event: r.event,
    amount: r.amount,
  };
}

// Приоритет: user > game > global
export function findRule(event: string, gameModuleId?: string | null, userId?: number | null): EconomyRule | null {
  if (userId != null) {
    const r = db.prepare(`
      SELECT * FROM economy_rules
      WHERE scope = 'user' AND user_id = ? AND event = ? AND active = 1
      ORDER BY id DESC LIMIT 1
    `).get(userId, event) as any;
    if (r) return mapRule(r);
  }
  if (gameModuleId) {
    const r = db.prepare(`
      SELECT * FROM economy_rules
      WHERE scope = 'game' AND game_module_id = ? AND event = ? AND active = 1
      ORDER BY id DESC LIMIT 1
    `).get(gameModuleId, event) as any;
    if (r) return mapRule(r);
  }
  const r = db.prepare(`
    SELECT * FROM economy_rules
    WHERE scope = 'global' AND event = ? AND active = 1
    ORDER BY id DESC LIMIT 1
  `).get(event) as any;
  return r ? mapRule(r) : null;
}

// Значения по умолчанию для новых установок
export function ensureDefaultRules(): void {
  const defaults: Array<{ event: string; amount: number }> = [
    { event: 'match_play', amount: 10 },
    { event: 'match_win', amount: 50 },
    { event: 'match_draw', amount: 25 },
  ];
  for (const d of defaults) {
    const exists = db.prepare(`
      SELECT 1 FROM economy_rules
      WHERE scope = 'global' AND game_module_id IS NULL AND user_id IS NULL
        AND event = ? AND active = 1
    `).get(d.event);
    if (!exists) {
      db.prepare(`
        INSERT INTO economy_rules (scope, event, amount, active, created_at)
        VALUES ('global', ?, ?, 1, ?)
      `).run(d.event, d.amount, now());
    }
  }
}