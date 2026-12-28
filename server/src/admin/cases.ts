import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin } from '../auth/middleware.ts';
import { db, now } from '../db/db.ts';
import { getActiveVersion, simulateCase } from '../cases/logic.ts';
import { AppError } from '../utils/errors.ts';

export const adminCasesRouter = Router();
adminCasesRouter.use(requireAdmin);

adminCasesRouter.get('/', (_req, res) => {
  const cases = db.prepare(`SELECT c.*, ki.name as key_name FROM cases c JOIN items ki ON ki.id = c.key_item_id ORDER BY c.id DESC`).all() as any[];
  res.json({
    cases: cases.map(c => {
      const av = getActiveVersion(c.id);
      const lim = db.prepare('SELECT default_daily_limit FROM case_limits WHERE case_id = ?').get(c.id) as any;
      return {
        id: c.id, code: c.code, name: c.name, description: c.description,
        kind: c.kind || 'box', ticketPrice: c.ticket_price,
        color: c.color || null,
        keyItemId: c.key_item_id, keyName: c.key_name,
        dailyLimit: lim?.default_daily_limit ?? null,
        active: c.active === 1, archivedAt: c.archived_at,
        activeVersionId: av?.id || null, activeVersionNumber: av?.version || null,
        tiers: av?.tiers || [], items: av?.items || [], pityRules: av?.pityRules || [],
      };
    }),
  });
});

adminCasesRouter.post('/', (req, res, next) => {
  try {
    const b = z.object({
      code: z.string(), name: z.string(), description: z.string().optional(),
      keyItemId: z.number().int(),
      kind: z.enum(['box', 'lottery']).default('box'),
      ticketPrice: z.number().int().positive().nullable().optional(),
      color: z.string().nullable().optional(),
      tiers: z.array(z.object({ rarityId: z.number().int(), weight: z.number().int().positive() })),
      items: z.array(z.object({ itemId: z.number().int(), rarityId: z.number().int(), weight: z.number().int().positive() })),
      pity: z.object({ minRarityId: z.number().int(), thresholdN: z.number().int().positive() }).nullable().optional(),
      dailyLimit: z.number().int().nullable().optional(),
    }).parse(req.body);

    if (!/^[a-z0-9_]+$/i.test(b.code)) throw new AppError('VALIDATION', 'Код: буквы/цифры/_', 422);
    if (db.prepare('SELECT id FROM cases WHERE code = ?').get(b.code)) throw new AppError('CONFLICT', 'Код занят', 409);
    if (!db.prepare('SELECT id FROM items WHERE id = ?').get(b.keyItemId)) throw new AppError('VALIDATION', 'Ключ не найден', 422);
    if (!b.tiers.length || !b.items.length) throw new AppError('VALIDATION', 'Пустые веса', 422);
    if (b.kind === 'lottery' && !b.ticketPrice) throw new AppError('VALIDATION', 'Для лотереи нужна цена билета', 422);

    const ts = now();
    const caseId = db.transaction(() => {
      const ci = db.prepare(`
        INSERT INTO cases (code,name,description,key_item_id,kind,ticket_price,color,active,created_at)
        VALUES (?,?,?,?,?,?,?,1,?)
      `).run(b.code, b.name, b.description || null, b.keyItemId, b.kind, b.ticketPrice ?? null, b.color || null, ts);
      const cid = Number(ci.lastInsertRowid);
      const vi = db.prepare('INSERT INTO case_versions (case_id,version,active,created_by,created_at) VALUES (?,1,1,?,?)')
        .run(cid, req.adminUser!.userId, ts);
      const vid = Number(vi.lastInsertRowid);
      for (const t of b.tiers) db.prepare('INSERT INTO case_tiers (version_id,rarity_id,weight) VALUES (?,?,?)').run(vid, t.rarityId, t.weight);
      for (const it of b.items) db.prepare('INSERT INTO case_items (version_id,item_id,rarity_id,weight) VALUES (?,?,?,?)').run(vid, it.itemId, it.rarityId, it.weight);
      if (b.pity) db.prepare('INSERT INTO case_pity_rules (version_id,min_rarity_id,threshold_n,active) VALUES (?,?,?,1)').run(vid, b.pity.minRarityId, b.pity.thresholdN);
      if (b.dailyLimit != null) db.prepare('INSERT INTO case_limits (case_id,default_daily_limit) VALUES (?,?)').run(cid, b.dailyLimit);
      // Ключ подкрашивается под кейс — у каждого кейса свой цвет ключа
      if (b.color) db.prepare('UPDATE items SET color = ? WHERE id = ? AND category = ?').run(b.color, b.keyItemId, 'key');
      return cid;
    })();
    res.json({ ok: true, id: caseId });
  } catch (e) { next(e); }
});

adminCasesRouter.patch('/:id', (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const b = z.object({
      name: z.string().optional(), description: z.string().optional(),
      active: z.boolean().optional(), keyItemId: z.number().int().optional(),
      kind: z.enum(['box', 'lottery']).optional(),
      ticketPrice: z.number().int().positive().nullable().optional(),
      color: z.string().nullable().optional(),
    }).parse(req.body);
    if (!db.prepare('SELECT id FROM cases WHERE id = ?').get(id)) throw new AppError('NOT_FOUND', 'Кейс не найден', 404);
    const sets: string[] = []; const v: any[] = [];
    if (b.name !== undefined) { sets.push('name = ?'); v.push(b.name); }
    if (b.description !== undefined) { sets.push('description = ?'); v.push(b.description); }
    if (b.active !== undefined) { sets.push('active = ?'); v.push(b.active ? 1 : 0); }
    if (b.keyItemId !== undefined) { sets.push('key_item_id = ?'); v.push(b.keyItemId); }
    if (b.kind !== undefined) { sets.push('kind = ?'); v.push(b.kind); }
    if (b.ticketPrice !== undefined) { sets.push('ticket_price = ?'); v.push(b.ticketPrice); }
    if (b.color !== undefined) { sets.push('color = ?'); v.push(b.color || null); }
    if (sets.length) { sets.push('updated_at = ?'); v.push(now()); v.push(id); db.prepare(`UPDATE cases SET ${sets.join(', ')} WHERE id = ?`).run(...v); }
    // Синхронизация ключа с цветом кейса
    if (b.color !== undefined || b.keyItemId !== undefined) {
      const c = db.prepare('SELECT key_item_id, color FROM cases WHERE id = ?').get(id) as any;
      if (c?.key_item_id && c?.color) {
        db.prepare('UPDATE items SET color = ? WHERE id = ? AND category = ?').run(c.color, c.key_item_id, 'key');
      }
    }
    res.json({ ok: true });
  } catch (e) { next(e); }
});

adminCasesRouter.post('/:id/archive', (req, res) => {
  db.prepare('UPDATE cases SET archived_at = ?, active = 0 WHERE id = ?').run(now(), Number(req.params.id));
  res.json({ ok: true });
});

adminCasesRouter.post('/:id/versions', (req, res, next) => {
  try {
    const caseId = Number(req.params.id);
    const b = z.object({
      tiers: z.array(z.object({ rarityId: z.number().int(), weight: z.number().int().positive() })),
      items: z.array(z.object({ itemId: z.number().int(), rarityId: z.number().int(), weight: z.number().int().positive() })),
      pity: z.object({ minRarityId: z.number().int(), thresholdN: z.number().int().positive() }).nullable().optional(),
      activate: z.boolean().optional(),
    }).parse(req.body);
    if (!db.prepare('SELECT id FROM cases WHERE id = ?').get(caseId)) throw new AppError('NOT_FOUND', 'Кейс не найден', 404);
    if (!b.tiers.length || !b.items.length) throw new AppError('VALIDATION', 'Пустые веса', 422);

    const ts = now();
    const nextVer = ((db.prepare('SELECT MAX(version) as m FROM case_versions WHERE case_id = ?').get(caseId) as any).m || 0) + 1;
    const vid = db.transaction(() => {
      if (b.activate) db.prepare('UPDATE case_versions SET active = 0 WHERE case_id = ?').run(caseId);
      const vi = db.prepare('INSERT INTO case_versions (case_id,version,active,created_by,created_at) VALUES (?,?,?,?,?)')
        .run(caseId, nextVer, b.activate ? 1 : 0, req.adminUser!.userId, ts);
      const vId = Number(vi.lastInsertRowid);
      for (const t of b.tiers) db.prepare('INSERT INTO case_tiers (version_id,rarity_id,weight) VALUES (?,?,?)').run(vId, t.rarityId, t.weight);
      for (const it of b.items) db.prepare('INSERT INTO case_items (version_id,item_id,rarity_id,weight) VALUES (?,?,?,?)').run(vId, it.itemId, it.rarityId, it.weight);
      if (b.pity) db.prepare('INSERT INTO case_pity_rules (version_id,min_rarity_id,threshold_n,active) VALUES (?,?,?,1)').run(vId, b.pity.minRarityId, b.pity.thresholdN);
      return vId;
    })();
    res.json({ ok: true, versionId: vid, version: nextVer });
  } catch (e) { next(e); }
});

adminCasesRouter.post('/:id/versions/:versionId/activate', (req, res) => {
  const caseId = Number(req.params.id);
  const vid = Number(req.params.versionId);
  db.transaction(() => {
    db.prepare('UPDATE case_versions SET active = 0 WHERE case_id = ?').run(caseId);
    db.prepare('UPDATE case_versions SET active = 1 WHERE id = ? AND case_id = ?').run(vid, caseId);
  })();
  res.json({ ok: true });
});

adminCasesRouter.post('/:id/limits', (req, res, next) => {
  try {
    const caseId = Number(req.params.id);
    const b = z.object({ defaultDailyLimit: z.number().int().nullable() }).parse(req.body);
    db.prepare(`INSERT INTO case_limits (case_id,default_daily_limit) VALUES (?,?)
      ON CONFLICT(case_id) DO UPDATE SET default_daily_limit = excluded.default_daily_limit`)
      .run(caseId, b.defaultDailyLimit);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

adminCasesRouter.post('/:id/simulate', (req, res, next) => {
  try {
    const caseId = Number(req.params.id);
    const b = z.object({ n: z.number().int().min(100).max(100000).default(10000) }).parse(req.body);
    res.json({ ok: true, result: simulateCase(caseId, b.n) });
  } catch (e) { next(e); }
});