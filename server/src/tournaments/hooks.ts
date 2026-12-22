import { db, now, tx } from '../db/db.ts';
import { pointsFromPlace } from './manager.ts';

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
            total_score = total_score + ?
        WHERE tournament_id = ? AND user_id = ?
      `).run(pts, r.place === 1 ? 1 : 0, r.score || 0, tournamentId, r.userId);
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