import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin } from '../auth/middleware.ts';
import { getBetsConfig, setBetsConfig } from './index.ts';

export const adminBetsRouter = Router();

const cfgSchema = z.object({
  minStake: z.number().int().min(1).max(10000).optional(),
  maxStake: z.number().int().min(1).max(100000).optional(),
  multiplier: z.number().int().min(1).max(10).optional(),
  enabled: z.boolean().optional(),
});

adminBetsRouter.use(requireAdmin);

adminBetsRouter.get('/', (req, res) => {
  res.json({ config: getBetsConfig(), adminId: req.adminUser?.userId ?? null });
});

adminBetsRouter.put('/', (req, res) => {
  const body = cfgSchema.parse(req.body);
  const config = setBetsConfig(body, req.adminUser?.userId ?? null);
  res.json({ config });
});
