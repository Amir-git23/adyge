import { Router } from 'express';
import { listGuides, getGuideByCode } from './index.ts';

export const guidesRouter = Router();

// Публичные гайды: список активных (можно фильтровать по игре)
guidesRouter.get('/', (req, res) => {
  const game = typeof req.query.game === 'string' ? req.query.game : undefined;
  const kind = typeof req.query.kind === 'string' ? req.query.kind : undefined;
  res.json({ guides: listGuides({ gameModuleId: game, kind, activeOnly: true }) });
});

// По коду
guidesRouter.get('/code/:code', (req, res) => {
  const g = getGuideByCode(String(req.params.code));
  if (!g || !g.active) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Гайд не найден' } });
  res.json({ guide: g });
});
