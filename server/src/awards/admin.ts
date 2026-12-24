import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin } from '../auth/middleware.ts';
import { getAwardConfig, setAwardConfig } from './index.ts';

export const adminAwardsRouter = Router();

const cfgSchema = z.object({
  bestDetective: z.number().int().min(0).max(10000).optional(),
  bestLiar: z.number().int().min(0).max(10000).optional(),
  mostSuspicious: z.number().int().min(0).max(10000).optional(),
  bestMafia: z.number().int().min(0).max(10000).optional(),
  bestTown: z.number().int().min(0).max(10000).optional(),
  mvp: z.number().int().min(0).max(10000).optional(),
  mvpVoteSeconds: z.number().int().min(15).max(300).optional(),
  enabled: z.boolean().optional(),
});

adminAwardsRouter.use(requireAdmin);

adminAwardsRouter.get('/', (req, res) => {
  res.json({ config: getAwardConfig(), adminId: req.adminUser?.userId ?? null });
});

adminAwardsRouter.put('/', (req, res) => {
  const body = cfgSchema.parse(req.body);
  const config = setAwardConfig(body, req.adminUser?.userId ?? null);
  res.json({ config });
});
