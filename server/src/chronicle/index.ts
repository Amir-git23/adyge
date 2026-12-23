import { db, now } from '../db/db.ts';

export interface ChronicleInput {
  type: string;
  title: string;
  ts?: number;
  gameModuleId?: string | null;
  roomId?: number | null;
  matchId?: number | null;
  tournamentId?: number | null;
  actorUserId?: number | null;
  targetUserId?: number | null;
  payload?: Record<string, any> | null;
}

export function recordChronicleEvent(e: ChronicleInput): void {
  try {
    db.prepare(`
      INSERT INTO chronicle_events (ts, type, game_module_id, room_id, match_id, tournament_id, actor_user_id, target_user_id, title, payload_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      e.ts ?? now(),
      e.type,
      e.gameModuleId ?? null,
      e.roomId ?? null,
      e.matchId ?? null,
      e.tournamentId ?? null,
      e.actorUserId ?? null,
      e.targetUserId ?? null,
      e.title,
      e.payload ? JSON.stringify(e.payload) : null,
    );
  } catch (err) {
    console.error('[chronicle] record failed', err);
  }
}

export function recordMatchStarted(
  matchId: number,
  roomId: number,
  gameModuleId: string,
  playerCount: number,
  ts: number,
): void {
  recordChronicleEvent({
    type: 'match_started',
    title: `Матч начался — ${playerCount} игрок(ов)`,
    ts,
    gameModuleId,
    roomId,
    matchId,
    payload: { playerCount },
  });
}

/**
 * Итог матча в хронику: победитель(и), длительность, выбывания.
 */
export function recordMatchFinished(
  matchId: number,
  roomId: number,
  gameModuleId: string,
  results: Array<{ userId: number; place: number; score?: number; stats?: any }>,
  startedAt: number,
  finishedAt: number,
): void {
  try {
    const durationMin = Math.max(1, Math.round((finishedAt - startedAt) / 60000));
    const winners = results.filter(r => r.place === 1);
    const nickMap = new Map<number, string>();
    for (const r of results) {
      const row = db.prepare('SELECT nickname FROM users WHERE id = ?').get(r.userId) as { nickname: string } | undefined;
      nickMap.set(r.userId, row?.nickname || '?');
    }

    const winnerNames = winners.map(w => nickMap.get(w.userId) || '?');
    let title: string;
    if (winners.length > 0 && winners.length === results.length) {
      title = 'Матч завершён';
    } else if (winners.length === 1) {
      title = `Победа: ${winnerNames[0]}`;
    } else if (winners.length > 1) {
      title = `Победа команды: ${winnerNames.slice(0, 3).join(', ')}${winnerNames.length > 3 ? ` и ещё ${winnerNames.length - 3}` : ''}`;
    } else {
      title = 'Матч завершён';
    }

    const eliminations = results
      .filter(r => r.place !== 1 && r.stats?.deathDay)
      .sort((a, b) => (b.stats.deathDay || 0) - (a.stats.deathDay || 0))
      .slice(0, 8)
      .map(r => ({
        userId: r.userId,
        nickname: nickMap.get(r.userId) || '?',
        day: r.stats.deathDay,
        cause: r.stats.causeOfDeath || null,
        role: r.stats.role || null,
      }));

    const topScores = [...results]
      .sort((a, b) => (b.score || 0) - (a.score || 0))
      .slice(0, 3)
      .map(r => ({ userId: r.userId, nickname: nickMap.get(r.userId) || '?', score: r.score || 0 }));

    recordChronicleEvent({
      type: 'match_finished',
      title,
      ts: finishedAt,
      gameModuleId,
      roomId,
      matchId,
      actorUserId: winners.length === 1 ? winners[0].userId : null,
      payload: {
        durationMin,
        playerCount: results.length,
        winners: winners.map(w => ({ userId: w.userId, nickname: nickMap.get(w.userId) || '?', score: w.score || 0 })),
        eliminations,
        topScores,
      },
    });
  } catch (err) {
    console.error('[chronicle] match finished record failed', err);
  }
}

export interface ChronicleFilters {
  from?: number | null;
  to?: number | null;
  game?: string | null;
  type?: string | null;
  playerId?: number | null;
  q?: string | null;
  limit?: number;
  offset?: number;
}

export interface ChronicleEventOut {
  id: number;
  ts: number;
  type: string;
  gameModuleId: string | null;
  roomId: number | null;
  matchId: number | null;
  tournamentId: number | null;
  actorUserId: number | null;
  actorNick: string | null;
  targetUserId: number | null;
  targetNick: string | null;
  title: string;
  payload: any;
}

export function queryChronicle(f: ChronicleFilters): { events: ChronicleEventOut[]; total: number } {
  const where: string[] = [];
  const params: any[] = [];

  if (f.from) { where.push('ce.ts >= ?'); params.push(f.from); }
  if (f.to) { where.push('ce.ts <= ?'); params.push(f.to); }
  if (f.game) { where.push('ce.game_module_id = ?'); params.push(f.game); }
  if (f.type) { where.push('ce.type = ?'); params.push(f.type); }
  if (f.q) {
    where.push('ce.title LIKE ?');
    params.push(`%${f.q}%`);
  }
  if (f.playerId) {
    where.push(`(
      ce.actor_user_id = ? OR ce.target_user_id = ?
      OR (ce.match_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM match_players mp WHERE mp.match_id = ce.match_id AND mp.user_id = ?
      ))
    )`);
    params.push(f.playerId, f.playerId, f.playerId);
  }

  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const limit = Math.min(Math.max(f.limit ?? 40, 1), 200);
  const offset = Math.max(f.offset ?? 0, 0);

  const total = (db.prepare(`SELECT COUNT(*) as c FROM chronicle_events ce ${whereSql}`)
    .get(...params) as any).c;

  const rows = db.prepare(`
    SELECT ce.*, ua.nickname as actor_nick, ut.nickname as target_nick
    FROM chronicle_events ce
    LEFT JOIN users ua ON ua.id = ce.actor_user_id
    LEFT JOIN users ut ON ut.id = ce.target_user_id
    ${whereSql}
    ORDER BY ce.ts DESC, ce.id DESC
    LIMIT ? OFFSET ?
  `).all(...params, limit, offset) as any[];

  const events: ChronicleEventOut[] = rows.map(r => {
    let payload: any = null;
    try { payload = r.payload_json ? JSON.parse(r.payload_json) : null; } catch {}
    return {
      id: r.id,
      ts: r.ts,
      type: r.type,
      gameModuleId: r.game_module_id,
      roomId: r.room_id,
      matchId: r.match_id,
      tournamentId: r.tournament_id,
      actorUserId: r.actor_user_id,
      actorNick: r.actor_nick ?? null,
      targetUserId: r.target_user_id,
      targetNick: r.target_nick ?? null,
      title: r.title,
      payload,
    };
  });

  return { events, total };
}
