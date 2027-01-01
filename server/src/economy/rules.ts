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

  ensureGameRules('tanks', TANKS_RULES);
}

/**
 * Награды «Танков» за бой (уровень «игра», game_module_id = 'tanks'):
 * сумма правила × количество (см. distributeMatchRewards). Базовые участие/победа/ничья
 * берутся из глобальных правил match_play / match_win / match_draw.
 */
export const TANKS_RULES: Array<{ event: string; amount: number }> = [
  { event: 'tanks_kill', amount: 6 },          // × уничтожения
  { event: 'tanks_damage', amount: 2 },        // × за каждые полные 100 урона
  { event: 'tanks_capture', amount: 8 },       // × захваты турелей
  { event: 'tanks_turret_kill', amount: 5 },   // × turretKills
  { event: 'tanks_place_2', amount: 25 },      // 2-е место, ≥ 3 игроков, не ничья
  { event: 'tanks_place_3', amount: 15 },      // 3-е место, ≥ 4 игроков, не ничья
  { event: 'tanks_first_blood', amount: 10 },  // первая кровь боя
  { event: 'tanks_streak', amount: 5 },        // × лучшая серия, если серия ≥ 3
  { event: 'tanks_leader_kill', amount: 10 },  // × уничтожения лидера
  { event: 'tanks_revenge', amount: 8 },       // × мести
  { event: 'tanks_ricochet_kill', amount: 12 }, // × рикошеты
  { event: 'tanks_ram_kill', amount: 12 },     // × тараны
  { event: 'tanks_mine_kill', amount: 8 },     // × мины
  { event: 'tanks_accuracy', amount: 15 },     // точность ≥ 40% при ≥ 10 выстрелах
  { event: 'tanks_point', amount: 3 },         // × очки (режим «Control»)
];

/**
 * Сид правил уровня «игра» (идемпотентно): правило создаётся, только если его ещё нет.
 * Отключённое админом правило (active = 0) не воскрешается — вернуть значение
 * по умолчанию можно удалением правила в админке.
 */
export function ensureGameRules(gameModuleId: string, defaults: Array<{ event: string; amount: number }>): void {
  const exists = db.prepare(`
    SELECT 1 FROM economy_rules
    WHERE scope = 'game' AND game_module_id = ? AND event = ?
  `);
  const insert = db.prepare(`
    INSERT INTO economy_rules (scope, game_module_id, user_id, event, amount, active, created_at)
    VALUES ('game', ?, NULL, ?, ?, 1, ?)
  `);
  for (const d of defaults) {
    if (!exists.get(gameModuleId, d.event)) insert.run(gameModuleId, d.event, d.amount, now());
  }
}