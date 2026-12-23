// ─── Админка: достижения ─────────────────────────────────────────────────────
// Список достижений с редкостями, счётчиками разблокировок и правкой
// награды в жьгъе (сумма задаётся админом для каждого достижения).

import { Router } from 'express';
import { z } from 'zod';
import { db, now } from '../db/db.ts';
import { requireAdmin } from '../auth/middleware.ts';
import { AppError } from '../utils/errors.ts';
import { ACH_RARITIES } from '../achievements/defs.ts';

export const adminAchievementsRouter = Router();

adminAchievementsRouter.use(requireAdmin);

adminAchievementsRouter.get('/', (_req, res) => {
  const rows = db.prepare(`
    SELECT a.*, r2.unlocked_count
    FROM achievements a
    LEFT JOIN (
      SELECT achievement_id, COUNT(*) as unlocked_count
      FROM user_achievements GROUP BY achievement_id
    ) r2 ON r2.achievement_id = a.id
    ORDER BY a.id
  `).all() as any[];

  const rewards = db.prepare('SELECT achievement_id, currency_amount FROM achievement_rewards WHERE reward_type = \'currency\'')
    .all() as any[];
  const rewardBy = new Map(rewards.map(r => [r.achievement_id, r.currency_amount]));

  res.json({
    rarities: ACH_RARITIES,
    achievements: rows.map(a => ({
      id: a.id,
      code: a.code,
      name: a.name,
      description: a.description,
      conditionType: a.condition_type,
      conditionValue: a.condition_value,
      gameModuleId: a.condition_game_module_id,
      rarity: a.rarity || 'common',
      hidden: a.hidden === 1,
      icon: a.icon,
      active: a.active === 1,
      currencyAmount: rewardBy.get(a.id) ?? 0,
      unlockedCount: a.unlocked_count || 0,
    })),
  });
});

const PatchSchema = z.object({
  currencyAmount: z.number().int().min(0).max(1_000_000).optional(),
  active: z.boolean().optional(),
  hidden: z.boolean().optional(),
});

adminAchievementsRouter.patch('/:id', (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const body = PatchSchema.parse(req.body);
    const ach = db.prepare('SELECT id FROM achievements WHERE id = ?').get(id) as { id: number } | undefined;
    if (!ach) throw new AppError('NOT_FOUND', 'Достижение не найдено', 404);

    if (body.currencyAmount !== undefined) {
      const existing = db.prepare(`
        SELECT id FROM achievement_rewards WHERE achievement_id = ? AND reward_type = 'currency'
      `).get(id) as { id: number } | undefined;
      if (existing) {
        db.prepare('UPDATE achievement_rewards SET currency_amount = ? WHERE id = ?')
          .run(body.currencyAmount, existing.id);
      } else {
        db.prepare('INSERT INTO achievement_rewards (achievement_id, reward_type, currency_amount) VALUES (?, \'currency\', ?)')
          .run(id, body.currencyAmount);
      }
    }
    if (body.active !== undefined) {
      db.prepare('UPDATE achievements SET active = ?, updated_at = ? WHERE id = ?')
        .run(body.active ? 1 : 0, now(), id);
    }
    if (body.hidden !== undefined) {
      db.prepare('UPDATE achievements SET hidden = ?, updated_at = ? WHERE id = ?')
        .run(body.hidden ? 1 : 0, now(), id);
    }

    const a = db.prepare('SELECT * FROM achievements WHERE id = ?').get(id) as any;
    const reward = db.prepare(`
      SELECT currency_amount FROM achievement_rewards WHERE achievement_id = ? AND reward_type = 'currency'
    `).get(id) as any;
    res.json({
      ok: true,
      achievement: {
        id: a.id, code: a.code, name: a.name, rarity: a.rarity,
        hidden: a.hidden === 1, active: a.active === 1,
        currencyAmount: reward?.currency_amount ?? 0,
      },
    });
  } catch (e) { next(e); }
});
