import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin } from '../auth/middleware.ts';
import {
  createTournament, updateTournament, addParticipant, removeParticipant,
  startTournament, advanceTournament, cancelTournament, getTournamentDetails, listTournaments,
  adjudicateTable, broadcastTournamentUpdate,
} from '../tournaments/manager.ts';
import { AppError } from '../utils/errors.ts';

export const adminTournamentsRouter = Router();
adminTournamentsRouter.use(requireAdmin);

adminTournamentsRouter.get('/', (_req, res) => {
  res.json({ tournaments: listTournaments() });
});

adminTournamentsRouter.post('/', (req, res, next) => {
  try {
    const b = z.object({
      name: z.string().min(1).max(120),
      gameModuleId: z.string(),
      roundsPlanned: z.number().int().min(1).max(20).default(3),
      format: z.enum(['rounds', 'swiss', 'single_elim', 'double_elim']).default('rounds'),
      settings: z.any().optional(),
    }).parse(req.body);
    const r = createTournament({ ...b, createdBy: req.adminUser!.userId });
    // новый турнир сразу появляется на телефонах и ТВ — без обновления страницы
    broadcastTournamentUpdate(r.id);
    res.json({ ok: true, id: r.id });
  } catch (e) { next(e); }
});

adminTournamentsRouter.get('/:id', (req, res, next) => {
  try {
    const d = getTournamentDetails(Number(req.params.id));
    if (!d) throw new AppError('NOT_FOUND', 'Турнир не найден', 404);
    res.json({ tournament: d });
  } catch (e) { next(e); }
});

adminTournamentsRouter.patch('/:id', (req, res, next) => {
  try {
    const b = z.object({
      name: z.string().optional(), roundsPlanned: z.number().int().optional(),
      format: z.enum(['rounds', 'swiss', 'single_elim', 'double_elim']).optional(),
      settings: z.any().optional(),
    }).parse(req.body);
    updateTournament(Number(req.params.id), b);
    broadcastTournamentUpdate(Number(req.params.id));
    res.json({ ok: true });
  } catch (e) { next(e); }
});

adminTournamentsRouter.post('/:id/participants', (req, res, next) => {
  try {
    const b = z.object({ userId: z.number().int() }).parse(req.body);
    addParticipant(Number(req.params.id), b.userId);
    broadcastTournamentUpdate(Number(req.params.id));
    res.json({ ok: true });
  } catch (e) { next(e); }
});

adminTournamentsRouter.delete('/:id/participants/:userId', (req, res, next) => {
  try {
    removeParticipant(Number(req.params.id), Number(req.params.userId));
    broadcastTournamentUpdate(Number(req.params.id));
    res.json({ ok: true });
  } catch (e) { next(e); }
});

adminTournamentsRouter.post('/:id/start', (req, res, next) => {
  try {
    startTournament(Number(req.params.id));
    res.json({ ok: true });
  } catch (e) { next(e); }
});

// «Следующий тур»: запуск после сыгранного тура (autoAdvance = false) либо принудительный переход
adminTournamentsRouter.post('/:id/advance', (req, res, next) => {
  try {
    advanceTournament(Number(req.params.id), { forced: true });
    res.json({ ok: true });
  } catch (e) { next(e); }
});

// Судейское решение по столу: ровно одно из { winnerUserId, draw }
adminTournamentsRouter.post('/:id/tables/:tableId/result', (req, res, next) => {
  try {
    const b = z.object({
      winnerUserId: z.number().int().positive().optional(),
      draw: z.boolean().optional(),
    }).refine(v => (v.winnerUserId !== undefined) !== (v.draw !== undefined), {
      message: 'Нужно ровно одно из полей: winnerUserId или draw',
    }).parse(req.body);
    const r = adjudicateTable(Number(req.params.id), Number(req.params.tableId), b);
    res.json({ ok: true, tableId: r.tableId, action: r.action });
  } catch (e) { next(e); }
});

adminTournamentsRouter.post('/:id/cancel', (req, res, next) => {
  try {
    const b = z.object({ reason: z.string().min(1).default('cancelled') }).parse(req.body);
    cancelTournament(Number(req.params.id), b.reason);
    res.json({ ok: true });
  } catch (e) { next(e); }
});
