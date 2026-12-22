import { db, now, tx } from '../db/db.ts';
import { AppError } from '../utils/errors.ts';
import {
  createRoom, joinRoom, leaveRoom, closeRoom, startMatch, gameModules, getRoomPublicState,
} from '../rooms/manager.ts';

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function pointsFromPlace(place: number): number {
  if (place === 1) return 3;
  if (place === 2) return 2;
  if (place === 3) return 1;
  return 0;
}

export function createTournament(data: {
  name: string; gameModuleId: string; roundsPlanned: number; settings?: any; createdBy: number;
}) {
  const mod = gameModules.get(data.gameModuleId);
  if (!mod) throw new AppError('NOT_FOUND', 'Модуль игры не найден', 404);
  const ts = now();
  const info = db.prepare(`
    INSERT INTO tournaments (name, status, game_module_id, rounds_planned, settings_json, created_by, created_at)
    VALUES (?, 'draft', ?, ?, ?, ?, ?)
  `).run(data.name, data.gameModuleId, data.roundsPlanned, JSON.stringify(data.settings || {}), data.createdBy, ts);
  return { id: Number(info.lastInsertRowid) };
}

export function updateTournament(id: number, data: Partial<{ name: string; roundsPlanned: number; settings: any }>) {
  const t = db.prepare('SELECT * FROM tournaments WHERE id = ?').get(id) as any;
  if (!t) throw new AppError('NOT_FOUND', 'Турнир не найден', 404);
  if (t.status !== 'draft') throw new AppError('CONFLICT', 'Нельзя редактировать после старта', 409);
  const sets: string[] = []; const v: any[] = [];
  if (data.name !== undefined) { sets.push('name = ?'); v.push(data.name); }
  if (data.roundsPlanned !== undefined) { sets.push('rounds_planned = ?'); v.push(data.roundsPlanned); }
  if (data.settings !== undefined) { sets.push('settings_json = ?'); v.push(JSON.stringify(data.settings)); }
  if (sets.length) { v.push(id); db.prepare(`UPDATE tournaments SET ${sets.join(', ')} WHERE id = ?`).run(...v); }
}

export function addParticipant(tournamentId: number, userId: number) {
  const t = db.prepare('SELECT status FROM tournaments WHERE id = ?').get(tournamentId) as any;
  if (!t) throw new AppError('NOT_FOUND', 'Турнир не найден', 404);
  if (t.status !== 'draft') throw new AppError('CONFLICT', 'Турнир уже начался', 409);
  db.prepare(`
    INSERT OR IGNORE INTO tournament_participants (tournament_id, user_id, joined_at)
    VALUES (?, ?, ?)
  `).run(tournamentId, userId, now());
}

export function removeParticipant(tournamentId: number, userId: number) {
  const t = db.prepare('SELECT status FROM tournaments WHERE id = ?').get(tournamentId) as any;
  if (!t) throw new AppError('NOT_FOUND', 'Турнир не найден', 404);
  if (t.status !== 'draft') throw new AppError('CONFLICT', 'Нельзя убрать после старта', 409);
  db.prepare('DELETE FROM tournament_participants WHERE tournament_id = ? AND user_id = ?')
    .run(tournamentId, userId);
}

export function startTournament(tournamentId: number) {
  const t = db.prepare('SELECT * FROM tournaments WHERE id = ?').get(tournamentId) as any;
  if (!t) throw new AppError('NOT_FOUND', 'Турнир не найден', 404);
  if (t.status !== 'draft') throw new AppError('CONFLICT', 'Турнир уже запущен', 409);

  const mod = gameModules.get(t.game_module_id);
  if (!mod) throw new AppError('NOT_FOUND', 'Модуль игры не найден', 404);

  const count = (db.prepare('SELECT COUNT(*) as c FROM tournament_participants WHERE tournament_id = ?')
    .get(tournamentId) as any).c;
  if (count < mod.minPlayers) throw new AppError('VALIDATION', `Нужно минимум ${mod.minPlayers} участников`, 422);

  db.prepare("UPDATE tournaments SET status = 'active', started_at = ? WHERE id = ?").run(now(), tournamentId);
  advanceTournament(tournamentId);
}

export function advanceTournament(tournamentId: number) {
  const t = db.prepare('SELECT * FROM tournaments WHERE id = ?').get(tournamentId) as any;
  if (!t) throw new AppError('NOT_FOUND', 'Турнир не найден', 404);
  if (t.status !== 'active') return;

  const nextRoundNum = t.current_round + 1;
  if (nextRoundNum > t.rounds_planned) {
    db.prepare("UPDATE tournaments SET status = 'finished', finished_at = ? WHERE id = ?").run(now(), tournamentId);
    broadcastTournamentUpdate(tournamentId);
    return;
  }

  const mod = gameModules.get(t.game_module_id);
  if (!mod) throw new AppError('NOT_FOUND', 'Модуль игры не найден', 404);

  const participants = db.prepare(`
    SELECT user_id FROM tournament_participants WHERE tournament_id = ?
    ORDER BY points DESC, wins DESC, total_score DESC
  `).all(tournamentId) as Array<{ user_id: number }>;

  const minPlayers = mod.minPlayers;
  const maxPerTable = mod.maxPlayers;

  if (participants.length < minPlayers) {
    db.prepare("UPDATE tournaments SET status = 'finished', finished_at = ? WHERE id = ?").run(now(), tournamentId);
    broadcastTournamentUpdate(tournamentId);
    return;
  }

  const numTables = Math.max(1, Math.ceil(participants.length / maxPerTable));
  const shuffled = shuffle(participants.map(p => p.user_id));
  const tables: number[][] = Array.from({ length: numTables }, () => []);
  shuffled.forEach((uid, i) => tables[i % numTables].push(uid));

  tx(() => {
    const rInfo = db.prepare(`
      INSERT INTO tournament_rounds (tournament_id, round_number, status, started_at)
      VALUES (?, ?, 'playing', ?)
    `).run(tournamentId, nextRoundNum, now());
    const roundId = Number(rInfo.lastInsertRowid);

    tables.forEach((playerIds, idx) => {
      if (playerIds.length < minPlayers) return;
      const settings = t.settings_json ? JSON.parse(t.settings_json) : {};
      const room = createRoom(
        t.game_module_id,
        { ...settings, tournamentId, roundNumber: nextRoundNum, tableNumber: idx + 1 },
        t.created_by,
      );

      const tblInfo = db.prepare(`
        INSERT INTO tournament_tables (round_id, room_id, table_number, status)
        VALUES (?, ?, ?, 'playing')
      `).run(roundId, room.id, idx + 1);
      const tableId = Number(tblInfo.lastInsertRowid);

      for (const uid of playerIds) {
        leaveRoom(uid);
        joinRoom(uid, room.join_code, false);
        db.prepare('INSERT INTO tournament_table_players (table_id, user_id) VALUES (?, ?)')
          .run(tableId, uid);
      }
    });

    db.prepare('UPDATE tournaments SET current_round = ? WHERE id = ?').run(nextRoundNum, tournamentId);
  });

  const round = db.prepare('SELECT id FROM tournament_rounds WHERE tournament_id = ? AND round_number = ?')
    .get(tournamentId, nextRoundNum) as any;
  const tablesRows = db.prepare('SELECT * FROM tournament_tables WHERE round_id = ?').all(round.id) as any[];
  for (const tbl of tablesRows) {
    try {
      if (tbl.room_id) startMatch(tbl.room_id);
    } catch (e) { console.error('[tournament] startMatch failed for table', tbl.id, e); }
  }

  broadcastTournamentUpdate(tournamentId);
  broadcastRoomsForTournament(tournamentId);
}

export function cancelTournament(tournamentId: number, _reason: string) {
  const t = db.prepare('SELECT * FROM tournaments WHERE id = ?').get(tournamentId) as any;
  if (!t) throw new AppError('NOT_FOUND', 'Турнир не найден', 404);
  if (t.status === 'finished') throw new AppError('CONFLICT', 'Уже завершён', 409);

  const activeTables = db.prepare(`
    SELECT tt.room_id FROM tournament_tables tt
    JOIN tournament_rounds tr ON tr.id = tt.round_id
    WHERE tr.tournament_id = ? AND tt.status != 'finished'
  `).all(tournamentId) as any[];
  for (const tb of activeTables) {
    if (tb.room_id) closeRoom(tb.room_id, 'tournament_cancelled');
  }
  db.prepare("UPDATE tournaments SET status = 'cancelled', finished_at = ? WHERE id = ?")
    .run(now(), tournamentId);
  broadcastTournamentUpdate(tournamentId);
}

export function getTournamentDetails(id: number) {
  const t = db.prepare('SELECT * FROM tournaments WHERE id = ?').get(id) as any;
  if (!t) return null;
  const mod = gameModules.get(t.game_module_id);
  const participants = db.prepare(`
    SELECT tp.*, u.nickname FROM tournament_participants tp
    JOIN users u ON u.id = tp.user_id
    WHERE tp.tournament_id = ?
    ORDER BY tp.points DESC, tp.wins DESC, tp.total_score DESC
  `).all(id) as any[];

  const rounds = db.prepare('SELECT * FROM tournament_rounds WHERE tournament_id = ? ORDER BY round_number ASC').all(id) as any[];
  const roundsOut = rounds.map(r => {
    const tables = db.prepare('SELECT * FROM tournament_tables WHERE round_id = ? ORDER BY table_number ASC').all(r.id) as any[];
    return {
      roundNumber: r.round_number, status: r.status,
      startedAt: r.started_at, finishedAt: r.finished_at,
      tables: tables.map(tb => {
        const tbp = db.prepare(`
          SELECT ttp.*, u.nickname FROM tournament_table_players ttp
          JOIN users u ON u.id = ttp.user_id WHERE ttp.table_id = ?
        `).all(tb.id) as any[];
        const roomState = tb.room_id ? getRoomPublicState(tb.room_id) : null;
        return {
          id: tb.id, tableNumber: tb.table_number, status: tb.status,
          roomId: tb.room_id, joinCode: roomState?.joinCode || null,
          players: tbp.map(p => ({
            userId: p.user_id, nickname: p.nickname, place: p.place, points: p.points,
          })),
        };
      }),
    };
  });

  return {
    id: t.id, name: t.name, status: t.status,
    gameModuleId: t.game_module_id,
    gameName: mod?.name || t.game_module_id,
    roundsPlanned: t.rounds_planned, currentRound: t.current_round,
    settings: t.settings_json ? JSON.parse(t.settings_json) : {},
    createdAt: t.created_at, startedAt: t.started_at, finishedAt: t.finished_at,
    participants: participants.map(p => ({
      userId: p.user_id, nickname: p.nickname,
      points: p.points, wins: p.wins, totalScore: p.total_score,
    })),
    rounds: roundsOut,
  };
}

export function listTournaments() {
  const rows = db.prepare(`
    SELECT t.*,
      (SELECT COUNT(*) FROM tournament_participants tp WHERE tp.tournament_id = t.id) as participants_count
    FROM tournaments t ORDER BY t.created_at DESC LIMIT 100
  `).all() as any[];
  return rows.map(t => {
    const mod = gameModules.get(t.game_module_id);
    return {
      id: t.id, name: t.name, status: t.status,
      gameModuleId: t.game_module_id, gameName: mod?.name || t.game_module_id,
      roundsPlanned: t.rounds_planned, currentRound: t.current_round,
      participantsCount: t.participants_count,
      createdAt: t.created_at, startedAt: t.started_at, finishedAt: t.finished_at,
    };
  });
}

export function listActiveOrUpcoming() {
  const rows = db.prepare(`
    SELECT t.*,
      (SELECT COUNT(*) FROM tournament_participants tp WHERE tp.tournament_id = t.id) as participants_count
    FROM tournaments t
    WHERE t.status IN ('draft', 'active')
    ORDER BY (CASE WHEN t.status = 'active' THEN 0 ELSE 1 END), t.created_at DESC
    LIMIT 10
  `).all() as any[];
  return rows.map(t => ({
    id: t.id, name: t.name, status: t.status,
    gameModuleId: t.game_module_id, roundsPlanned: t.rounds_planned,
    currentRound: t.current_round, participantsCount: t.participants_count,
    createdAt: t.created_at, startedAt: t.started_at,
  }));
}

export function broadcastTournamentUpdate(tournamentId: number) {
  const io = (globalThis as any).__io;
  if (!io) return;
  try {
    const details = getTournamentDetails(tournamentId);
    if (details) io.emit('tournament:update', { tournament: details });
  } catch (e) { console.error('[tournament] broadcast failed', e); }
}

export function broadcastRoomsForTournament(tournamentId: number) {
  const io = (globalThis as any).__io;
  if (!io) return;
  const tables = db.prepare(`
    SELECT tt.room_id FROM tournament_tables tt
    JOIN tournament_rounds tr ON tr.id = tt.round_id
    WHERE tr.tournament_id = ? AND tt.status = 'playing' AND tt.room_id IS NOT NULL
  `).all(tournamentId) as any[];
  for (const tb of tables) {
    const st = getRoomPublicState(tb.room_id);
    if (st) io.to(`room:${tb.room_id}`).emit('room:state', st);
  }
}