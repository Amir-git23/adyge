import { db, now, tx } from '../db/db.ts';
import { AppError } from '../utils/errors.ts';
import {
  createRoom, joinRoom, leaveRoom, closeRoom, startMatch, gameModules, getRoomPublicState,
} from '../rooms/manager.ts';
import { recordChronicleEvent } from '../chronicle/index.ts';

export type TournamentFormat = 'rounds' | 'swiss' | 'single_elim' | 'double_elim';

const FORMAT_LIVES: Record<string, number> = {
  rounds: 999,
  swiss: 999,
  single_elim: 1,
  double_elim: 2,
};

export const FORMAT_LABELS: Record<TournamentFormat, string> = {
  rounds: 'Турнирная таблица',
  swiss: 'Швейцарская система',
  single_elim: 'Сетка (на вылет)',
  double_elim: 'Сетка (двойное выбывание)',
};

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

function parseSettings(t: any): Record<string, any> {
  try { return t.settings_json ? JSON.parse(t.settings_json) : {}; } catch { return {}; }
}

export function createTournament(data: {
  name: string; gameModuleId: string; roundsPlanned: number; format?: TournamentFormat; settings?: any; createdBy: number;
}) {
  const mod = gameModules.get(data.gameModuleId);
  if (!mod) throw new AppError('NOT_FOUND', 'Модуль игры не найден', 404);
  const format: TournamentFormat = data.format && FORMAT_LIVES[data.format] ? data.format : 'rounds';
  const ts = now();
  const info = db.prepare(`
    INSERT INTO tournaments (name, status, game_module_id, rounds_planned, format, settings_json, created_by, created_at)
    VALUES (?, 'draft', ?, ?, ?, ?, ?, ?)
  `).run(data.name, data.gameModuleId, data.roundsPlanned, format, JSON.stringify(data.settings || {}), data.createdBy, ts);
  return { id: Number(info.lastInsertRowid) };
}

export function updateTournament(id: number, data: Partial<{ name: string; roundsPlanned: number; format: TournamentFormat; settings: any }>) {
  const t = db.prepare('SELECT * FROM tournaments WHERE id = ?').get(id) as any;
  if (!t) throw new AppError('NOT_FOUND', 'Турнир не найден', 404);
  if (t.status !== 'draft') throw new AppError('CONFLICT', 'Нельзя редактировать после старта', 409);
  const sets: string[] = []; const v: any[] = [];
  if (data.name !== undefined) { sets.push('name = ?'); v.push(data.name); }
  if (data.roundsPlanned !== undefined) { sets.push('rounds_planned = ?'); v.push(data.roundsPlanned); }
  if (data.format !== undefined && FORMAT_LIVES[data.format]) { sets.push('format = ?'); v.push(data.format); }
  if (data.settings !== undefined) { sets.push('settings_json = ?'); v.push(JSON.stringify(data.settings)); }
  if (sets.length) { v.push(id); db.prepare(`UPDATE tournaments SET ${sets.join(', ')} WHERE id = ?`).run(...v); }
}

export function addParticipant(tournamentId: number, userId: number) {
  const t = db.prepare('SELECT status FROM tournaments WHERE id = ?').get(tournamentId) as any;
  if (!t) throw new AppError('NOT_FOUND', 'Турнир не найден', 404);
  if (t.status !== 'draft') throw new AppError('CONFLICT', 'Турнир уже начался', 409);
  db.prepare(`
    INSERT INTO tournament_participants (tournament_id, user_id, joined_at)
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

function getActiveParticipantIds(tournamentId: number): number[] {
  const rows = db.prepare(`
    SELECT user_id FROM tournament_participants
    WHERE tournament_id = ? AND eliminated = 0
  `).all(tournamentId) as Array<{ user_id: number }>;
  return rows.map(r => r.user_id);
}

/** Ключи всех прошлых совместных посадок "uidA:uidB" (uidA < uidB) — для избежания повторных встреч */
function previousPairings(tournamentId: number): Set<string> {
  const rows = db.prepare(`
    SELECT t1.user_id as a, t2.user_id as b
    FROM tournament_table_players t1
    JOIN tournament_table_players t2 ON t1.table_id = t2.table_id AND t1.user_id < t2.user_id
    JOIN tournament_tables tt ON tt.id = t1.table_id
    JOIN tournament_rounds tr ON tr.id = tt.round_id
    WHERE tr.tournament_id = ?
  `).all(tournamentId) as Array<{ a: number; b: number }>;
  const set = new Set<string>();
  for (const r of rows) set.add(`${r.a}:${r.b}`);
  return set;
}

function rematchCount(tables: number[][], pairs: Set<string>): number {
  let c = 0;
  for (const t of tables) {
    for (let i = 0; i < t.length; i++) {
      for (let j = i + 1; j < t.length; j++) {
        const key = t[i] < t[j] ? `${t[i]}:${t[j]}` : `${t[j]}:${t[i]}`;
        if (pairs.has(key)) c++;
      }
    }
  }
  return c;
}

/** Лучшие усилия по снижению повторных встреч: случайные обмены между столами */
function reduceRematches(tables: number[][], pairs: Set<string>): void {
  let best = rematchCount(tables, pairs);
  if (best === 0) return;
  for (let attempt = 0; attempt < 300 && best > 0; attempt++) {
    const ti = Math.floor(Math.random() * tables.length);
    const tj = Math.floor(Math.random() * tables.length);
    if (ti === tj || !tables[ti].length || !tables[tj].length) continue;
    if (Math.abs(tables[ti].length - tables[tj].length) > 1) continue;
    const a = Math.floor(Math.random() * tables[ti].length);
    const b = Math.floor(Math.random() * tables[tj].length);
    const tmp = tables[ti][a];
    tables[ti][a] = tables[tj][b];
    tables[tj][b] = tmp;
    const c = rematchCount(tables, pairs);
    if (c < best) { best = c; } else {
      // откат
      const tmp2 = tables[ti][a];
      tables[ti][a] = tables[tj][b];
      tables[tj][b] = tmp2;
    }
  }
}

/** Сбалансированная посадка по столам: размеры отличаются не больше чем на 1 */
function buildTables(uids: number[], minPlayers: number, maxPlayers: number, ordered: boolean): number[][] {
  const list = ordered ? [...uids] : shuffle(uids);
  const n = list.length;
  if (n === 0) return [];
  let numTables = Math.max(1, Math.ceil(n / maxPlayers));
  const base = Math.floor(n / numTables);
  const extra = n % numTables;
  const tables: number[][] = [];
  let idx = 0;
  for (let i = 0; i < numTables; i++) {
    const size = base + (i < extra ? 1 : 0);
    tables.push(list.slice(idx, idx + size));
    idx += size;
  }
  // Столы меньше минимального — сливаем игроков в другие столы (если есть место)
  const small = tables.filter(t => t.length > 0 && t.length < minPlayers);
  for (const s of small) {
    for (const uid of [...s]) {
      const target = tables.find(t => t !== s && t.length > 0 && t.length < maxPlayers);
      if (target) { target.push(uid); s.splice(s.indexOf(uid), 1); }
    }
  }
  return tables.filter(t => t.length >= minPlayers || tables.length === 1);
}

function standingsOrder(tournamentId: number, gameModuleId?: string): number[] {
  // ВАЖНО: join только по статистике модуля турнира — иначе при наличии
  // строк 'global' и '<module>' у одного игрока он попадёт в пейринг дважды
  // (UNIQUE constraint на tournament_table_players → 500 при старте).
  const rows = db.prepare(`
    SELECT tp.user_id, ps.rating
    FROM tournament_participants tp
    LEFT JOIN profile_stats ps ON ps.user_id = tp.user_id AND ps.game_module_id = ?
    WHERE tp.tournament_id = ? AND tp.eliminated = 0
    ORDER BY tp.points DESC, tp.wins DESC, tp.total_score DESC, ps.rating DESC
  `).all(gameModuleId ?? '', tournamentId) as Array<{ user_id: number; rating: number | null }>;
  // защита от дублей на уровне данных
  const seen = new Set<number>();
  const out: number[] = [];
  for (const r of rows) { if (!seen.has(r.user_id)) { seen.add(r.user_id); out.push(r.user_id); } }
  return out;
}

/** Жеребьёвка тура по формату */
function drawRound(
  t: any,
  mod: { minPlayers: number; maxPlayers: number },
): { tables: number[][]; byes: number[] } {
  const format: TournamentFormat = t.format || 'rounds';
  const pairs = previousPairings(t.id);

  if (format === 'swiss' && mod.maxPlayers === 2) {
    // Классическая швейцарка 1-на-1: жадное спаривание по очкам без повторов
    const order = standingsOrder(t.id, t.game_module_id);
    const unpaired = new Set(order);
    const tables: number[][] = [];
    const byes: number[] = [];
    for (const uid of order) {
      if (!unpaired.has(uid)) continue;
      unpaired.delete(uid);
      let opponent: number | null = null;
      for (const cand of unpaired) {
        const key = uid < cand ? `${uid}:${cand}` : `${cand}:${uid}`;
        if (!pairs.has(key)) { opponent = cand; break; }
      }
      if (opponent === null && unpaired.size > 0) opponent = [...unpaired][0];
      if (opponent !== null) {
        unpaired.delete(opponent);
        tables.push([uid, opponent]);
      } else {
        byes.push(uid);
      }
    }
    return { tables, byes };
  }

  if (format === 'swiss') {
    // FFA-швейцарка: игроки с близкими очками играют вместе (блоки по очкам) + снижение повторов
    const order = standingsOrder(t.id, t.game_module_id);
    const tables = buildTables(order, mod.minPlayers, mod.maxPlayers, true);
    reduceRematches(tables, pairs);
    return { tables, byes: [] };
  }

  if (format === 'single_elim' && mod.maxPlayers === 2) {
    // Классическая сетка 1-на-1: пары, нечётный — бай
    const order = shuffle(getActiveParticipantIds(t.id));
    const tables: number[][] = [];
    const byes: number[] = [];
    for (let i = 0; i < order.length; i += 2) {
      if (i + 1 < order.length) tables.push([order[i], order[i + 1]]);
      else byes.push(order[i]);
    }
    return { tables, byes };
  }

  // rounds / single_elim / double_elim для настольных игр: случайная посадка, меньше повторов
  const active = getActiveParticipantIds(t.id);
  const tables = buildTables(active, mod.minPlayers, mod.maxPlayers, false);
  if (format !== 'rounds') reduceRematches(tables, pairs);
  return { tables, byes: [] };
}

function finishTournament(t: any, champions: number[]): void {
  db.prepare("UPDATE tournaments SET status = 'finished', finished_at = ? WHERE id = ?")
    .run(now(), t.id);

  const isElim = t.format === 'single_elim' || t.format === 'double_elim';
  if (isElim) {
    // Итоговые места: чемпионы — 1; выбывшие — по раунду выбытия
    // (кто выбыл позже, стоит выше). Место = 1 + число выбывших позже + 1
    const eliminated = db.prepare(`
      SELECT user_id, eliminated_round FROM tournament_participants
      WHERE tournament_id = ? AND eliminated = 1
    `).all(t.id) as Array<{ user_id: number; eliminated_round: number | null }>;
    for (const e of eliminated) {
      const worse = eliminated.filter(x =>
        (x.eliminated_round ?? 0) < (e.eliminated_round ?? 0) ||
        ((x.eliminated_round ?? 0) === (e.eliminated_round ?? 0) && x.user_id < e.user_id),
      ).length;
      db.prepare('UPDATE tournament_participants SET out_place = ? WHERE tournament_id = ? AND user_id = ?')
        .run(1 + eliminated.length - worse, t.id, e.user_id);
    }
    for (const uid of champions) {
      db.prepare('UPDATE tournament_participants SET out_place = 1 WHERE tournament_id = ? AND user_id = ?')
        .run(t.id, uid);
    }
  } else {
    // rounds/swiss: места по очкам
    const ranked = db.prepare(`
      SELECT user_id FROM tournament_participants WHERE tournament_id = ?
      ORDER BY points DESC, wins DESC, total_score DESC
    `).all(t.id) as Array<{ user_id: number }>;
    ranked.forEach((r, i) => {
      db.prepare('UPDATE tournament_participants SET out_place = ? WHERE tournament_id = ? AND user_id = ?')
        .run(i + 1, t.id, r.user_id);
    });
  }

  const nicks = champions
    .map(uid => (db.prepare('SELECT nickname FROM users WHERE id = ?').get(uid) as any)?.nickname || '?');
  recordChronicleEvent({
    type: 'tournament_champion',
    title: `Чемпион турнира «${t.name}»: ${nicks.slice(0, 3).join(', ')}${nicks.length > 3 ? ` и ещё ${nicks.length - 3}` : ''}`,
    tournamentId: t.id,
    gameModuleId: t.game_module_id,
    actorUserId: champions.length === 1 ? champions[0] : null,
    payload: { champions: champions.map(uid => ({ userId: uid, nickname: nicks[champions.indexOf(uid)] })) },
  });
  broadcastTournamentUpdate(t.id);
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

  tx(() => {
    db.prepare("UPDATE tournaments SET status = 'active', started_at = ? WHERE id = ?").run(now(), tournamentId);
    db.prepare(`
      UPDATE tournament_participants SET losses = 0, eliminated = 0, out_place = NULL, eliminated_round = NULL
      WHERE tournament_id = ?
    `).run(tournamentId);
  });
  advanceTournament(tournamentId);
}

export function advanceTournament(tournamentId: number) {
  const t = db.prepare('SELECT * FROM tournaments WHERE id = ?').get(tournamentId) as any;
  if (!t) throw new AppError('NOT_FOUND', 'Турнир не найден', 404);
  if (t.status !== 'active') return;

  const format: TournamentFormat = t.format || 'rounds';
  const nextRoundNum = t.current_round + 1;
  const active = getActiveParticipantIds(tournamentId);

  // --- Условия завершения (до загрузки модуля — турнир завершится даже при отключённой игре) ---
  if (format === 'single_elim' || format === 'double_elim') {
    if (active.length <= 1) {
      finishTournament(t, active);
      return;
    }
    // Последний сыгранный тур был финальным столом (один стол) — чемпион(ы) определены результатами
    const lastRound = db.prepare(
      'SELECT id FROM tournament_rounds WHERE tournament_id = ? AND round_number = ?',
    ).get(tournamentId, t.current_round) as any;
    if (lastRound && t.current_round > 0) {
      const tablesCount = (db.prepare(
        'SELECT COUNT(*) as c FROM tournament_tables WHERE round_id = ?',
      ).get(lastRound.id) as any).c;
      if (tablesCount === 1) {
        const winners = db.prepare(`
          SELECT ttp.user_id FROM tournament_table_players ttp
          WHERE ttp.table_id IN (SELECT id FROM tournament_tables WHERE round_id = ?) AND ttp.place = 1
        `).all(lastRound.id) as Array<{ user_id: number }>;
        finishTournament(t, winners.map(w => w.user_id));
        return;
      }
    }
  }

  const mod = gameModules.get(t.game_module_id);
  if (!mod) throw new AppError('NOT_FOUND', 'Модуль игры не найден', 404);

  if (nextRoundNum > t.rounds_planned || active.length < mod.minPlayers) {
    // Финал по очкам (rounds/swiss) либо не осталось достаточного числа игроков
    const top = db.prepare(`
      SELECT user_id FROM tournament_participants WHERE tournament_id = ? AND eliminated = 0
      ORDER BY points DESC, wins DESC, total_score DESC LIMIT 1
    `).get(tournamentId) as { user_id: number } | undefined;
    const isScoreFinal = format === 'rounds' || format === 'swiss';
    finishTournament(t, isScoreFinal && top ? [top.user_id] : active.slice(0, 1));
    return;
  }

  const { tables, byes } = drawRound(t, { minPlayers: mod.minPlayers, maxPlayers: mod.maxPlayers });

  tx(() => {
    const rInfo = db.prepare(`
      INSERT INTO tournament_rounds (tournament_id, round_number, status, started_at)
      VALUES (?, ?, 'playing', ?)
    `).run(tournamentId, nextRoundNum, now());
    const roundId = Number(rInfo.lastInsertRowid);

    tables.forEach((playerIds, idx) => {
      if (playerIds.length < mod.minPlayers) return;
      const settings = parseSettings(t);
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

    // Бай: игрок пропускает тур и получает очки как за победу
    for (const uid of byes) {
      db.prepare(`
        UPDATE tournament_participants
        SET points = points + ?, wins = wins + 1
        WHERE tournament_id = ? AND user_id = ?
      `).run(pointsFromPlace(1), tournamentId, uid);
    }

    db.prepare('UPDATE tournaments SET current_round = ? WHERE id = ?').run(nextRoundNum, tournamentId);
  });

  recordChronicleEvent({
    type: 'tournament_round',
    title: `Турнир «${t.name}»: раунд ${nextRoundNum} начался`,
    tournamentId,
    gameModuleId: t.game_module_id,
    payload: {
      roundNumber: nextRoundNum,
      tables: tables.length,
      byes: byes.map(uid => (db.prepare('SELECT nickname FROM users WHERE id = ?').get(uid) as any)?.nickname || uid),
    },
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

export function getTournamentDetails(id: number, viewerId?: number) {
  const t = db.prepare('SELECT * FROM tournaments WHERE id = ?').get(id) as any;
  if (!t) return null;
  const mod = gameModules.get(t.game_module_id);
  const participants = db.prepare(`
    SELECT tp.*, u.nickname, ps.rating as user_rating
    FROM tournament_participants tp
    JOIN users u ON u.id = tp.user_id
    LEFT JOIN profile_stats ps ON ps.user_id = tp.user_id AND ps.game_module_id = ?
    WHERE tp.tournament_id = ?
    ORDER BY tp.eliminated ASC, tp.points DESC, tp.wins DESC, tp.total_score DESC
  `).all(t.game_module_id, id) as any[];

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

  // Мой следующий матч (для игрока): активный/ожидающий стол текущего тура с моим участием
  let myMatch: any = null;
  if (viewerId && t.status === 'active') {
    const me = participants.find(p => p.user_id === viewerId);
    if (me && !me.eliminated) {
      for (const r of roundsOut) {
        if (r.status !== 'playing' || r.roundNumber !== t.current_round) continue;
        const tbl = r.tables.find(tb => tb.players.some(p => p.userId === viewerId) && tb.status !== 'finished');
        if (tbl) {
          myMatch = {
            roundNumber: r.roundNumber,
            tableNumber: tbl.tableNumber,
            joinCode: tbl.joinCode,
            roomId: tbl.roomId,
            status: tbl.status,
            players: tbl.players,
          };
          break;
        }
      }
    }
  }

  const format: TournamentFormat = t.format || 'rounds';
  const lives = FORMAT_LIVES[format];

  return {
    id: t.id, name: t.name, status: t.status,
    gameModuleId: t.game_module_id,
    gameName: mod?.name || t.game_module_id,
    format,
    formatLabel: FORMAT_LABELS[format],
    lives: lives >= 999 ? null : lives,
    roundsPlanned: t.rounds_planned, currentRound: t.current_round,
    settings: parseSettings(t),
    createdAt: t.created_at, startedAt: t.started_at, finishedAt: t.finished_at,
    participants: participants.map((p, idx) => ({
      userId: p.user_id, nickname: p.nickname,
      points: p.points, wins: p.wins, totalScore: p.total_score,
      rating: p.user_rating ?? null,
      losses: p.losses ?? 0,
      eliminated: p.eliminated === 1,
      outPlace: p.out_place ?? null,
      rank: p.eliminated === 1 ? null : idx + 1,
    })),
    rounds: roundsOut,
    myMatch,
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
      format: t.format || 'rounds',
      formatLabel: FORMAT_LABELS[(t.format || 'rounds') as TournamentFormat],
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
    gameModuleId: t.game_module_id,
    format: t.format || 'rounds',
    formatLabel: FORMAT_LABELS[(t.format || 'rounds') as TournamentFormat],
    roundsPlanned: t.rounds_planned,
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
