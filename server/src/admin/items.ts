import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin } from '../auth/middleware.ts';
import { listRarities, createRarity, updateRarity } from '../items/rarities.ts';
import { listItems, createItem, updateItem, archiveItem, getItem } from '../items/catalog.ts';
import { AppError } from '../utils/errors.ts';
import { db, now } from '../db/db.ts';

export const adminItemsRouter = Router();
adminItemsRouter.use(requireAdmin);

adminItemsRouter.get('/rarities', (_req, res) => res.json({ rarities: listRarities(true) }));
adminItemsRouter.post('/rarities', (req, res, next) => {
  try {
    const b = z.object({ code: z.string(), name: z.string(), color: z.string(), sortOrder: z.number().int(), active: z.boolean().optional() }).parse(req.body);
    res.json({ ok: true, rarity: createRarity(b) });
  } catch (e) { next(e); }
});
adminItemsRouter.patch('/rarities/:id', (req, res, next) => {
  try {
    const b = z.object({ name: z.string().optional(), color: z.string().optional(), sortOrder: z.number().int().optional(), active: z.boolean().optional() }).parse(req.body);
    res.json({ ok: true, rarity: updateRarity(Number(req.params.id), b) });
  } catch (e) { next(e); }
});

adminItemsRouter.get('/', (req, res) => {
  res.json({ items: listItems({ includeArchived: req.query.includeArchived === '1' }) });
});

adminItemsRouter.post('/', (req, res, next) => {
  try {
    const b = z.object({
      code: z.string(), name: z.string(), description: z.string().optional(),
      category: z.string(), rarityId: z.number().int().nullable().optional(),
      assetPath: z.string().nullable().optional(), previewConfig: z.any().optional(),
      price: z.number().int().nullable().optional(),
      sellPrice: z.number().int().nullable().optional(), soulbound: z.boolean().optional(), inShop: z.boolean().optional(),
      color: z.string().nullable().optional(),
    }).parse(req.body);
    res.json({ ok: true, item: createItem(b) });
  } catch (e) { next(e); }
});

adminItemsRouter.patch('/:id', (req, res, next) => {
  try {
    const b = z.object({
      name: z.string().optional(), description: z.string().optional(), category: z.string().optional(),
      rarityId: z.number().int().nullable().optional(), assetPath: z.string().nullable().optional(),
      previewConfig: z.any().optional(),
      price: z.number().int().nullable().optional(), sellPrice: z.number().int().nullable().optional(),
      soulbound: z.boolean().optional(), inShop: z.boolean().optional(), active: z.boolean().optional(),
      color: z.string().nullable().optional(),
    }).parse(req.body);
    res.json({ ok: true, item: updateItem(Number(req.params.id), b) });
  } catch (e) { next(e); }
});

adminItemsRouter.post('/:id/archive', (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!getItem(id)) throw new AppError('NOT_FOUND', 'Предмет не найден', 404);
    archiveItem(id);
    res.json({ ok: true });
  } catch (e) { next(e); }
});
adminItemsRouter.delete('/:id/permanent', (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!getItem(id)) throw new AppError('NOT_FOUND', 'Предмет не найден', 404);
    const force = req.query.force === '1';

    const inv = (db.prepare('SELECT COUNT(*) as c FROM user_inventory WHERE item_id = ?').get(id) as any).c;
    const eq = (db.prepare('SELECT COUNT(*) as c FROM user_equipped WHERE item_id = ?').get(id) as any).c;
    const ci = (db.prepare('SELECT COUNT(*) as c FROM case_items WHERE item_id = ?').get(id) as any).c;
    const ck = (db.prepare('SELECT COUNT(*) as c FROM cases WHERE key_item_id = ?').get(id) as any).c;
    const co = (db.prepare('SELECT COUNT(*) as c FROM case_openings WHERE item_id = ?').get(id) as any).c;
    const sa = (db.prepare('SELECT COUNT(*) as c FROM sales WHERE item_id = ?').get(id) as any).c;
    const bz = (db.prepare('SELECT COUNT(*) as c FROM bazaar_listings WHERE item_id = ?').get(id) as any).c;

    const hardRefs = ci + ck + co + sa + bz;
    if (hardRefs > 0) {
      throw new AppError(
        'CONFLICT',
        `Предмет используется в истории (кейсы:${ci}, ключ:${ck}, открытия:${co}, продажи:${sa}, бэзэр:${bz}). Удаление невозможно — используйте архивацию.`,
        409,
      );
    }
    if ((inv + eq) > 0 && !force) {
      throw new AppError(
        'CONFLICT',
        `Предмет есть у игроков (инвентарь:${inv}, экипировано:${eq}). Используйте ?force=1 для каскадного удаления.`,
        409,
      );
    }

    db.transaction(() => {
      if (force) {
        db.prepare('DELETE FROM user_inventory WHERE item_id = ?').run(id);
        db.prepare('DELETE FROM user_equipped WHERE item_id = ?').run(id);
        db.prepare('UPDATE promo_codes SET item_id = NULL WHERE item_id = ?').run(id);
        db.prepare('UPDATE achievement_rewards SET item_id = NULL WHERE item_id = ?').run(id);
      }
      db.prepare('DELETE FROM items WHERE id = ?').run(id);
      db.prepare(`
        INSERT INTO admin_audit_log (admin_id, action, target_type, target_id, reason, created_at)
        VALUES (?, 'delete_item_permanent', 'item', ?, ?, ?)
      `).run(req.adminUser!.userId, id, force ? 'force' : 'no_refs', now());
    })();

    res.json({ ok: true });
  } catch (e) { next(e); }
});