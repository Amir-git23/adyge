import { db, now, tx } from '../db/db.ts';
import { pointsFromPlace } from './manager.ts';

function livesForFormat(format: string | null | undefined): number {
  if (format === 'single_elim') return 1;
  if (format === 'double_elim') return 2;
  return 999;
}

export function handleRoomFinished(
  roomId: number,
  results: Array<{ userId: number; place: number; score?: number }>,
): void {
  const tbl = db.prepare("SELECT * FROM tournament_tables WHERE room_id = ? AND status = 'playing'")
    .get(roomId) as any;
  if (!tbl) return;

  const round = db.prepare('SELECT * FROM tournament_rounds WHERE id = ?').get(tbl.round_id) as any;
  if (!round) return;

  const tournamentId = round.tournament_id;
  const tournament = db.prepare('SELECT * FROM tournaments WHERE id = ?').get(tournamentId) as any;
  const format: string = tournament?.format || 'rounds';
  const lives = livesForFormat(format);
  const isElim = lives < 999;
  const ts = now();

  tx(() => {
    for (const r of results) {
      const pts = pointsFromPlace(r.place);
      db.prepare(`
        UPDATE tournament_table_players SET place = ?, points = ?
        WHERE table_id = ? AND user_id = ?
      `).run(r.place, pts, tbl.id, r.userId);

      db.prepare(`
        UPDATE tournament_participants
        SET points = points + ?,
            wins = wins + ?,
            total_score = total_score + ?,
            losses = losses + ?
        WHERE tournament_id = ? AND user_id = ?
      `).run(pts, r.place === 1 ? 1 : 0, r.score || 0, r.place === 1 ? 0 : 1, tournamentId, r.userId);

      // Сетка на выбывание: игрок потерял жизнь; если жизней больше нет — выбыл
      if (isElim && r.place !== 1) {
        const p = db.prepare(
          'SELECT losses FROM tournament_participants WHERE tournament_id = ? AND user_id = ?',
        ).get(tournamentId, r.userId) as { losses: number } | undefined;
        if (p && p.losses >= lives) {
          db.prepare(`
            UPDATE tournament_participants
            SET eliminated = 1, eliminated_round = ?
            WHERE tournament_id = ? AND user_id = ?
          `).run(round.round_number, tournamentId, r.userId);
        }
      }
    }

    db.prepare("UPDATE tournament_tables SET status = 'finished' WHERE id = ?").run(tbl.id);

    const pending = (db.prepare(
      "SELECT COUNT(*) as c FROM tournament_tables WHERE round_id = ? AND status != 'finished'",
    ).get(tbl.round_id) as any).c;

    if (pending === 0) {
      db.prepare("UPDATE tournament_rounds SET status = 'finished', finished_at = ? WHERE id = ?")
        .run(ts, tbl.round_id);
    }
  });

  const pendingAfter = (db.prepare(
    "SELECT COUNT(*) as c FROM tournament_tables WHERE round_id = ? AND status != 'finished'",
  ).get(tbl.round_id) as any).c;

  if (pendingAfter === 0) {
    import('./manager.ts').then(m => {
      try {
        m.advanceTournament(tournamentId);
      } catch (e) {
        console.error('[tournament] auto-advance failed', e);
      }
    }).catch(e => console.error('[tournament] import failed', e));
  }
}
