import { Router } from 'express';
import { requireAuth } from '../auth/middleware.ts';
import { queryChronicle } from './index.ts';

export const chronicleRouter = Router();

chronicleRouter.get('/', requireAuth, (req, res) => {
  const events = queryChronicle({
    from: req.query.from ? Number(req.query.from) : null,
    to: req.query.to ? Number(req.query.to) : null,
    game: req.query.game ? String(req.query.game) : null,
    type: req.query.type ? String(req.query.type) : null,
    playerId: req.query.playerId ? Number(req.query.playerId) : (req.query.me === '1' ? req.user!.userId : null),
    q: req.query.q ? String(req.query.q) : null,
    limit: Number(req.query.limit || 40),
    offset: Number(req.query.offset || 0),
  });
  res.json(events);
});
