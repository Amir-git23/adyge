import { db, now, tx } from '../db/db.ts';
import { AppError } from '../utils/errors.ts';

export interface CreditOptions {
  reason: string;
  sourceType?: string;
  sourceId?: number;
  adminId?: number;
  note?: string;
}

export interface TransactionRecord {
  id: number;
  userId: number;
  amount: number;
  balanceAfter: number;
  reason: string;
  sourceType: string | null;
  sourceId: number | null;
  adminId: number | null;
  note: string | null;
  createdAt: number;
}

export function getBalance(userId: number): number {
  const row = db.prepare('SELECT balance FROM wallets WHERE user_id = ?').get(userId) as
    | { balance: number } | undefined;
  return row?.balance ?? 0;
}

export function hasTransaction(sourceType: string, sourceId: number, reason: string, userId: number): boolean {
  const row = db.prepare(`
    SELECT 1 FROM transactions
    WHERE user_id = ? AND source_type = ? AND source_id = ? AND reason = ?
    LIMIT 1
  `).get(userId, sourceType, sourceId, reason);
  return !!row;
}

function ensureWallet(userId: number): void {
  db.prepare('INSERT OR IGNORE INTO wallets (user_id, balance, updated_at) VALUES (?, 0, ?)')
    .run(userId, now());
}

export function credit(userId: number, amount: number, opts: CreditOptions): TransactionRecord {
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new AppError('VALIDATION', 'Сумма начисления должна быть > 0', 422);
  }
  return tx(() => {
    ensureWallet(userId);
    const ts = now();
    const current = getBalance(userId);
    const next = current + amount;
    db.prepare('UPDATE wallets SET balance = ?, updated_at = ? WHERE user_id = ?').run(next, ts, userId);
    const info = db.prepare(`
      INSERT INTO transactions (user_id, amount, balance_after, reason, source_type, source_id, admin_id, note, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(userId, amount, next, opts.reason, opts.sourceType ?? null, opts.sourceId ?? null, opts.adminId ?? null, opts.note ?? null, ts);
    return {
      id: Number(info.lastInsertRowid),
      userId,
      amount,
      balanceAfter: next,
      reason: opts.reason,
      sourceType: opts.sourceType ?? null,
      sourceId: opts.sourceId ?? null,
      adminId: opts.adminId ?? null,
      note: opts.note ?? null,
      createdAt: ts,
    };
  });
}

export function debit(
  userId: number,
  amount: number,
  opts: CreditOptions & { allowNegative?: boolean } = { reason: 'debit' },
): TransactionRecord {
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new AppError('VALIDATION', 'Сумма списания должна быть > 0', 422);
  }
  return tx(() => {
    ensureWallet(userId);
    const ts = now();
    const current = getBalance(userId);
    const next = current - amount;
    if (next < 0 && !opts.allowNegative) {
      throw new AppError('INSUFFICIENT_FUNDS', 'Недостаточно жьгъе', 400);
    }
    db.prepare('UPDATE wallets SET balance = ?, updated_at = ? WHERE user_id = ?').run(next, ts, userId);
    const info = db.prepare(`
      INSERT INTO transactions (user_id, amount, balance_after, reason, source_type, source_id, admin_id, note, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(userId, -amount, next, opts.reason, opts.sourceType ?? null, opts.sourceId ?? null, opts.adminId ?? null, opts.note ?? null, ts);
    return {
      id: Number(info.lastInsertRowid),
      userId,
      amount: -amount,
      balanceAfter: next,
      reason: opts.reason,
      sourceType: opts.sourceType ?? null,
      sourceId: opts.sourceId ?? null,
      adminId: opts.adminId ?? null,
      note: opts.note ?? null,
      createdAt: ts,
    };
  });
}