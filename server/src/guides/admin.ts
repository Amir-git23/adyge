import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin } from '../auth/middleware.ts';
import { AppError } from '../utils/errors.ts';
import { listGuides, createGuide, updateGuide, deleteGuide } from './index.ts';

export const adminGuidesRouter = Router();

const phaseSchema = z.object({ title: z.string().max(120), text: z.string().max(2000) });

const guideBody = z.object({
  kind: z.enum(['game', 'role']),
  gameModuleId: z.string().max(60).nullable().optional(),
  roleCode: z.string().max(60).nullable().optional(),
  language: z.string().max(8).optional(),
  title: z.string().min(1).max(160),
  subtitle: z.string().max(300).nullable().optional(),
  goal: z.string().max(1000).nullable().optional(),
  phases: z.array(phaseSchema).max(12).optional(),
  tips: z.array(z.string().max(500)).max(10).optional(),
  mistakes: z.array(z.string().max(500)).max(10).optional(),
  icon: z.string().max(40).nullable().optional(),
  color: z.string().max(20).nullable().optional(),
  imageUrl: z.string().max(500).nullable().optional(),
  videoUrl: z.string().max(500).nullable().optional(),
  sortOrder: z.number().int().min(0).max(9999).optional(),
  active: z.boolean().optional(),
});

adminGuidesRouter.use(requireAdmin);

adminGuidesRouter.get('/', (_req, res) => {
  res.json({ guides: listGuides() });
});

adminGuidesRouter.post('/', (req, res) => {
  const body = guideBody.parse(req.body);
  const g = createGuide(body);
  res.json({ guide: g });
});

adminGuidesRouter.put('/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) throw new AppError('VALIDATION', 'Некорректный id', 422);
  const body = guideBody.partial().parse(req.body);
  const g = updateGuide(id, body);
  if (!g) throw new AppError('NOT_FOUND', 'Гайд не найден', 404);
  res.json({ guide: g });
});

adminGuidesRouter.delete('/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) throw new AppError('VALIDATION', 'Некорректный id', 422);
  const ok = deleteGuide(id);
  if (!ok) throw new AppError('NOT_FOUND', 'Гайд не найден', 404);
  res.json({ ok: true });
});
