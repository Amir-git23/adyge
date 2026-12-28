import crypto from 'node:crypto';
import { db, now, tx } from '../db/db.ts';
import { AppError } from '../utils/errors.ts';
import { grantItem, removeItem } from '../inventory/items.ts';
import { credit, getBalance } from '../economy/wallet.ts';
import { rollCasePrize } from '../cases/logic.ts';

/** Случайный участник — на криптографическом ГСЧ: решает, кому достанется предмет */
function pickRandom<T>(arr: T[]): T {
  return arr[crypto.randomInt(0, arr.length)];
}

function safeParse(s: string | null): any {
  if (!s) return null;
  try { return JSON.parse(s); } catch { return null; }
}

export function createCollectiveCase(data: {
  roomId: number; caseId: number; keysNeeded: number;
  distribution: 'winner' | 'random' | 'even';
  createdBy: number;
}) {
  const c = db.prepare('SELECT * FROM cases WHERE id = ?').get(data.caseId) as any;
  if (!c) throw new AppError('NOT_FOUND', 'Кейс не найден', 404);
  if (data.keysNeeded < 1) throw new AppError('VALIDATION', 'keysNeeded >= 1', 422);
  if (!['winner', 'random', 'even'].includes(data.distribution)) throw new AppError('VALIDATION', 'Неверный режим', 422);

  db.prepare("UPDATE collective_cases SET status = 'cancelled' WHERE room_id = ? AND status = 'collecting'")
    .run(data.roomId);

  const ts = now();
  const info = db.prepare(`
    INSERT INTO collective_cases
      (room_id, case_id, status, distribution, keys_needed, keys_collected, created_by, created_at)
    VALUES (?, ?, 'collecting', ?, ?, 0, ?, ?)
  `).run(data.roomId, data.caseId, data.distribution, data.keysNeeded, data.createdBy, ts);
  const id = Number(info.lastInsertRowid);

  broadcastToRoom(data.roomId, 'collective-case:update', getCollectivePublicState(id));
  return { id };
}

export function getCollectivePublicState(collectiveId: number) {
  const cc = db.prepare(`
    SELECT cc.*, c.name as case_name, c.description as case_desc,
           r.join_code as room_code
    FROM collective_cases cc
    JOIN cases c ON c.id = cc.case_id
    JOIN rooms r ON r.id = cc.room_id
    WHERE cc.id = ?
  `).get(collectiveId) as any;
  if (!cc) return null;

  const participants = db.prepare(`
    SELECT u.nickname, COUNT(ccont.id) as cnt
    FROM collective_case_contributions ccont
    JOIN users u ON u.id = ccont.user_id
    WHERE ccont.collective_case_id = ?
    GROUP BY u.id ORDER BY cnt DESC
  `).all(collectiveId) as any[];

  const result = safeParse(cc.result_json);

  return {
    id: cc.id, roomId: cc.room_id, roomCode: cc.room_code,
    caseId: cc.case_id, caseName: cc.case_name, caseDesc: cc.case_desc,
    status: cc.status, distribution: cc.distribution,
    keysNeeded: cc.keys_needed, keysCollected: cc.keys_collected,
    contributions: participants.map(p => ({ nickname: p.nickname, count: p.cnt })),
    openedAt: cc.opened_at,
    result: result ? {
      prize: result.prize,
      winners: result.recipients.map((r: any) => ({
        userId: r.userId, nickname: r.nickname,
        currency: r.currency || 0, item: !!r.item,
      })),
    } : null,
  };
}

export function listCollectingForRoom(roomId: number) {
  const row = db.prepare(`
    SELECT id FROM collective_cases WHERE room_id = ? AND status = 'collecting'
    ORDER BY id DESC LIMIT 1
  `).get(roomId) as any;
  return row ? getCollectivePublicState(row.id) : null;
}

export function contribute(userId: number, collectiveId: number) {
  const cc = db.prepare('SELECT * FROM collective_cases WHERE id = ?').get(collectiveId) as any;
  if (!cc) throw new AppError('NOT_FOUND', 'Коллективный кейс не найден', 404);
  if (cc.status !== 'collecting') throw new AppError('CONFLICT', 'Сбор уже завершён', 409);

  const inRoom = db.prepare('SELECT 1 FROM room_players WHERE room_id = ? AND user_id = ? AND left_at IS NULL')
    .get(cc.room_id, userId);
  if (!inRoom) throw new AppError('FORBIDDEN', 'Вы не в комнате', 403);

  const c = db.prepare('SELECT * FROM cases WHERE id = ?').get(cc.case_id) as any;
  const keyItemId = c.key_item_id;

  const inv = db.prepare('SELECT quantity FROM user_inventory WHERE user_id = ? AND item_id = ?')
    .get(userId, keyItemId) as any;
  if (!inv || inv.quantity < 1) throw new AppError('NO_KEY', 'Нет ключа от этого кейса', 422);

  let newCollected = 0;
  tx(() => {
    removeItem(userId, keyItemId, 1);
    db.prepare(`
      INSERT INTO collective_case_contributions (collective_case_id, user_id, key_item_id, contribution_type, created_at)
      VALUES (?, ?, ?, 'key', ?)
    `).run(collectiveId, userId, keyItemId, now());
    db.prepare('UPDATE collective_cases SET keys_collected = keys_collected + 1 WHERE id = ?').run(collectiveId);
    newCollected = cc.keys_collected + 1;
  });

  broadcastToRoom(cc.room_id, 'collective-case:update', getCollectivePublicState(collectiveId));

  if (newCollected >= cc.keys_needed) {
    openCollectiveCase(collectiveId);
  }

  return { collected: newCollected, needed: cc.keys_needed };
}

export function openCollectiveCase(collectiveId: number) {
  const cc = db.prepare('SELECT * FROM collective_cases WHERE id = ?').get(collectiveId) as any;
  if (!cc) throw new AppError('NOT_FOUND', 'Коллективный кейс не найден', 404);
  if (cc.status !== 'collecting') throw new AppError('CONFLICT', 'Уже открыт', 409);

  const contributions = db.prepare(`
    SELECT c.user_id, u.nickname, c.created_at
    FROM collective_case_contributions c JOIN users u ON u.id = c.user_id
    WHERE c.collective_case_id = ? ORDER BY c.created_at ASC
  `).all(collectiveId) as any[];

  if (!contributions.length) throw new AppError('VALIDATION', 'Нет участников', 422);

  const prize = rollCasePrize(cc.case_id);
  let recipients: Array<{ userId: number; nickname: string; item?: boolean; currency?: number }> = [];

  if (cc.distribution === 'even') {
    const itemRow = db.prepare('SELECT sell_price, soulbound FROM items WHERE id = ?').get(prize.itemId) as any;
    if (!itemRow || itemRow.sell_price == null || itemRow.sell_price <= 0 || itemRow.soulbound === 1) {
      const rnd = pickRandom(contributions);
      recipients = [{ userId: rnd.user_id, nickname: rnd.nickname, item: true }];
    } else {
      const uniqueContributors = new Map<number, string>();
      for (const c of contributions) if (!uniqueContributors.has(c.user_id)) uniqueContributors.set(c.user_id, c.nickname);
      const perUser = Math.floor(itemRow.sell_price / uniqueContributors.size);
      if (perUser > 0) {
        recipients = Array.from(uniqueContributors.entries()).map(([uid, nick]) => ({
          userId: uid, nickname: nick, currency: perUser,
        }));
      } else {
        const rnd = pickRandom(contributions);
        recipients = [{ userId: rnd.user_id, nickname: rnd.nickname, item: true }];
      }
    }
  } else if (cc.distribution === 'winner') {
    const counts = new Map<number, { nick: string; cnt: number }>();
    for (const c of contributions) {
      const cur = counts.get(c.user_id);
      if (cur) cur.cnt++; else counts.set(c.user_id, { nick: c.nickname, cnt: 1 });
    }
    let best = { uid: 0, nick: '', cnt: 0 };
    for (const [uid, v] of counts) if (v.cnt > best.cnt) best = { uid, nick: v.nick, cnt: v.cnt };
    recipients = [{ userId: best.uid, nickname: best.nick, item: true }];
  } else {
    const rnd = pickRandom(contributions);
    recipients = [{ userId: rnd.user_id, nickname: rnd.nickname, item: true }];
  }

  const ts = now();
  tx(() => {
    for (const r of recipients) {
      if (r.item) grantItem(r.userId, prize.itemId, 1, 'collective_case', collectiveId);
      if (r.currency && r.currency > 0) {
        credit(r.userId, r.currency, {
          reason: 'collective_case', sourceType: 'collective_case', sourceId: collectiveId,
          note: `Коллективный кейс: ${prize.itemName}`,
        });
      }
      db.prepare(`
        INSERT INTO case_openings
          (user_id, case_id, version_id, roll_tier, roll_item, rarity_id, item_id, pity_triggered, key_consumed, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?)
      `).run(r.userId, cc.case_id, prize.versionId, prize.rollTier, prize.rollItem, prize.rarityId, prize.itemId, ts);
    }

    db.prepare(`
      UPDATE collective_cases
      SET status = 'opened', opened_at = ?, result_json = ?, winner_user_id = ?
      WHERE id = ?
    `).run(ts, JSON.stringify({ prize, recipients }), recipients[0]?.userId || null, collectiveId);
  });

  const publicState = getCollectivePublicState(collectiveId);
  broadcastToRoom(cc.room_id, 'collective-case:update', publicState);
  broadcastToRoom(cc.room_id, 'collective-case:opened', publicState);

  const io = (globalThis as any).__io;
  if (io) {
    for (const r of recipients) {
      io.to(`user:${r.userId}`).emit('notification', {
        type: 'collective_case',
        text: `Коллективный кейс: вы получили ${r.item ? prize.itemName : `${r.currency} жьгъе`}`,
      });
      io.to(`user:${r.userId}`).emit('balance:update', { balance: getBalance(r.userId) });
    }
  }

  return { prize, recipients, publicState };
}

export function cancelCollectiveCase(collectiveId: number) {
  const cc = db.prepare('SELECT * FROM collective_cases WHERE id = ?').get(collectiveId) as any;
  if (!cc) throw new AppError('NOT_FOUND', 'Коллективный кейс не найден', 404);
  if (cc.status !== 'collecting') throw new AppError('CONFLICT', 'Нельзя отменить', 409);

  const contribs = db.prepare(
    'SELECT * FROM collective_case_contributions WHERE collective_case_id = ?',
  ).all(collectiveId) as any[];

  tx(() => {
    for (const c of contribs) {
      if (c.key_item_id) grantItem(c.user_id, c.key_item_id, 1, 'collective_cancel', collectiveId);
    }
    db.prepare("UPDATE collective_cases SET status = 'cancelled', opened_at = ? WHERE id = ?")
      .run(now(), collectiveId);
  });

  broadcastToRoom(cc.room_id, 'collective-case:update', getCollectivePublicState(collectiveId));
}

function broadcastToRoom(roomId: number, event: string, data: any) {
  const io = (globalThis as any).__io;
  if (!io) return;
  io.to(`room:${roomId}`).emit(event, data);
}