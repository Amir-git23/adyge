import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../auth/middleware.ts';
import {
  listActive, listMy, createListing, cancelListing, buyListing,
} from './manager.ts';
import { getBalance } from '../economy/wallet.ts';

export const bazaarRouter = Router();
bazaarRouter.use(requireAuth);

bazaarRouter.get('/', (req, res) => {
  res.json({
    listings: listActive(req.user!.userId),
    myBalance: getBalance(req.user!.userId),
  });
});

bazaarRouter.get('/my', (req, res) => {
  res.json({ listings: listMy(req.user!.userId) });
});

bazaarRouter.post('/list', (req, res, next) => {
  try {
    const body = z.object({
      itemId: z.number().int(),
      quantity: z.number().int().positive(),
      pricePerUnit: z.number().int().positive(),
    }).parse(req.body);
    const r = createListing(req.user!.userId, body.itemId, body.quantity, body.pricePerUnit);

    const io = (globalThis as any).__io;
    if (io) {
      io.to(`user:${req.user!.userId}`).emit('equipped:changed', { slots: r.unequippedSlots });
      io.to(`user:${req.user!.userId}`).emit('notification', {
        type: 'bazaar_listed',
        text: r.unequippedSlots.length
          ? 'Предмет снят с экипировки и отправлен на проверку админу'
          : 'Лот отправлен на проверку админу',
      });
    }

    res.json({ ok: true, listingId: r.listingId, unequippedSlots: r.unequippedSlots });
  } catch (e) { next(e); }
});

bazaarRouter.post('/:id/cancel', (req, res, next) => {
  try {
    cancelListing(req.user!.userId, Number(req.params.id));
    res.json({ ok: true });
  } catch (e) { next(e); }
});

bazaarRouter.post('/:id/buy', (req, res, next) => {
  try {
    const r = buyListing(req.user!.userId, Number(req.params.id));
    const io = (globalThis as any).__io;
    if (io) {
      io.to(`user:${req.user!.userId}`).emit('balance:update', { balance: getBalance(req.user!.userId) });
      io.to(`user:${r.sellerId}`).emit('balance:update', { balance: getBalance(r.sellerId) });
      io.to(`user:${r.sellerId}`).emit('notification', {
        type: 'bazaar_sold', text: `Ваш лот продан на Бэзэре (+${r.total} жьгъе)`,
      });
      io.to(`user:${req.user!.userId}`).emit('notification', {
        type: 'bazaar_bought', text: `Куплено на Бэзэре (−${r.total} жьгъе)`,
      });
    }
    res.json({ ok: true, total: r.total });
  } catch (e) { next(e); }
});