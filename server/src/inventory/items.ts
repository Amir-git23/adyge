import { db, now, tx } from '../db/db.ts';

export function grantItem(
  userId: number,
  itemId: number,
  quantity: number,
  source: string,
  sourceId?: number,
  grantedBy?: number,
): void {
  if (quantity <= 0) return;
  tx(() => {
    const existing = db.prepare(
      'SELECT id, quantity FROM user_inventory WHERE user_id = ? AND item_id = ?',
    ).get(userId, itemId) as { id: number; quantity: number } | undefined;

    if (existing) {
      db.prepare('UPDATE user_inventory SET quantity = quantity + ? WHERE id = ?')
        .run(quantity, existing.id);
    } else {
      db.prepare(`
        INSERT INTO user_inventory (user_id, item_id, quantity, source, source_id, granted_by, granted_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(userId, itemId, quantity, source, sourceId ?? null, grantedBy ?? null, now());
    }
  });
}

export function removeItem(userId: number, itemId: number, quantity: number): boolean {
  return tx(() => {
    const existing = db.prepare(
      'SELECT id, quantity FROM user_inventory WHERE user_id = ? AND item_id = ?',
    ).get(userId, itemId) as { id: number; quantity: number } | undefined;

    if (!existing || existing.quantity < quantity) return false;

    if (existing.quantity === quantity) {
      db.prepare('DELETE FROM user_inventory WHERE id = ?').run(existing.id);
      // Если предмет был экипирован — снимаем его со слотов,
      // чтобы косметика не оставалась активной после продажи/удаления.
      db.prepare('DELETE FROM user_equipped WHERE user_id = ? AND item_id = ?').run(userId, itemId);
    } else {
      db.prepare('UPDATE user_inventory SET quantity = quantity - ? WHERE id = ?')
        .run(quantity, existing.id);
    }
    return true;
  });
}