import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin } from '../auth/middleware.ts';
import { requestConfirmation } from '../confirmation/codes.ts';

export const confirmationRouter = Router();
confirmationRouter.use(requireAdmin);

confirmationRouter.post('/request', (req, res, next) => {
  try {
    const body = z.object({ action: z.string().min(1), payload: z.any().optional() }).parse(req.body);
    const r = requestConfirmation(req.adminUser!.userId, body.action, body.payload ?? {});
    res.json({ ok: true, code: r.code, expiresAt: r.expiresAt });
  } catch (e) { next(e); }
});