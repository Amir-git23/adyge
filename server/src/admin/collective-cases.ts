import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin } from '../auth/middleware.ts';
import { db } from '../db/db.ts';
import {
  createCollectiveCase, getCollectivePublicState, cancelCollectiveCase,
} from '../collective-cases/manager.ts';
import { AppError } from '../utils/errors.ts';

export const adminCollectiveCasesRouter = Router();
adminCollectiveCasesRouter.use(requireAdmin);

adminCollectiveCasesRouter.post('/', (req, res, next) => {
  try {
    const b = z.object({
      roomId: z.number().int(),
      caseId: z.number().int(),
      keysNeeded: z.number().int().min(1).max(50),
      distribution: z.enum(['winner', 'random', 'even']),
    }).parse(req.body);
    const r = createCollectiveCase({ ...b, createdBy: req.adminUser!.userId });
    res.json({ ok: true, id: r.id });
  } catch (e) { next(e); }
});

adminCollectiveCasesRouter.get('/', (req, res) => {
  const rows = db.prepare(`
    SELECT cc.*, c.name as case_name, r.join_code as room_code
    FROM collective_cases cc
    JOIN cases c ON c.id = cc.case_id
    JOIN rooms r ON r.id = cc.room_id
    ORDER BY cc.created_at DESC LIMIT 100
  `).all() as any[];
  res.json({
    collectiveCases: rows.map(r => ({
      id: r.id, roomId: r.room_id, roomCode: r.room_code,
      caseId: r.case_id, caseName: r.case_name,
      status: r.status, distribution: r.distribution,
      keysNeeded: r.keys_needed, keysCollected: r.keys_collected,
      createdAt: r.created_at, openedAt: r.opened_at,
    })),
  });
});

adminCollectiveCasesRouter.post('/:id/cancel', (req, res, next) => {
  try {
    cancelCollectiveCase(Number(req.params.id));
    res.json({ ok: true });
  } catch (e) { next(e); }
});