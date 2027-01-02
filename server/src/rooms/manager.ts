import crypto from 'node:crypto';
import { db, now } from '../db/db.ts';
import { AppError, HttpStatus } from '../utils/errors.ts';
import type { GameModule } from '../../../shared/src/index.ts';
import { updateStatsAfterMatch } from '../stats/stats.ts';
import { distributeMatchRewards, type RewardResult } from '../economy/rewards.ts';
import { checkAchievements, type UnlockedAchievement } from '../achievements/check.ts';
import { evaluateMatchAchievements, type MatchAchievementUnlock } from '../achievements/match.ts';
import { getBalance } from '../economy/wallet.ts';
import { handleRoomFinished } from '../tournaments/hooks.ts';
import { emitTournamentBoardsForRoom } from '../tournaments/manager.ts';
import { recordMatchStarted, recordMatchFinished, recordChronicleEvent } from '../chronicle/index.ts';
import { computeAutoAwards, settleMvp, type AutoAward } from '../awards/index.ts';
import { settleBets } from '../bets/index.ts';
import { settlePredictions } from '../predictions/index.ts';
import { getModerator } from './moderators.ts';

export interface RoomRow {
  id: number;
  join_code: string;
  game_module_id: string;
  status: string;
  settings_json: string | null;
  is_active: number;
  created_by: number | null;
  created_at: number;
  started_at: number | null;
  finished_at: number | null;
  closed_at: number | null;
}

export interface RoomPublicState {
  id: number;
  joinCode: string;
  gameModuleId: string;
  gameName?: string;
  status: string;
  settings: Record<string, any>;
  isActive: boolean;
  players: Array<{
    userId: number;
    nickname: string;
    avatarItemId: number | null;
    avatarAssetPath: string | null;
    avatarEmoji: string | null;
    avatarUrl: string | null;
    avatarName: string | null;
    avatarRarityName: string | null;
    avatarRarityColor: string | null;
    titleName: string | null;
    titleText: string | null;
    titleColor: string | null;
    titleRarityName: string | null;
    titleRarityColor: string | null;
    titleGlow: boolean;
    animation: any;
    rating: number | null;
    wins: number | null;
    matchesPlayed: number | null;
    winRate: number | null;
    ready: boolean;
    isModerator: boolean;
    moderatorMode: string | null;
    online: boolean;
  }>;
  createdAt: number;
}

export interface MatchEndInfo {
  results: any[];
  rewards: RewardResult[];
  achievements: Array<{ userId: number; achievements: UnlockedAchievement[] }>;
  /** Триггерные достижения за один матч (с редкостью — для ТВ-анимации) */
  matchAchievements: MatchAchievementUnlock[];
  /** Награды партии: «Лучший детектив», «Лучший лжец», «Самый подозрительный» */
  awards: AutoAward[];
  /** Итоги ставок наблюдателей */
  bets: Array<{ userId: number; nickname: string; prediction: string; stake: number; prize: number; won: boolean | null }>;
  /** MVP, вычисленный алгоритмами (без голосования) */
  mvp: any | null;
  /** Итоги прогнозов ролей («Амир — мафия») */
  predictions: Array<{ userId: number; nickname: string; targetNickname: string; roleName: string; correct: boolean; payout: number }>;
  /** Полная разбивка заработка за матч: за что именно выданы жьгъэ */
  rewardsBreakdown: Array<{ userId: number; nickname: string; items: Array<{ label: string; amount: number }>; total: number }>;
}

export const onlineUsers = new Map<number, Set<string>>();
export const gameModules = new Map<string, GameModule>();
export const activeMatches = new Map<number, {
  moduleId: string; state: any; matchId: number; paused?: boolean;
  /** лимит частоты входов для модулей реального времени: userId → окно */
  rate?: Map<number, { start: number; n: number }>;
  /** счётчик тактов реального времени: телефоны получают свой снимок не чаще ~17 раз в секунду */
  tickNo?: number;
}>();

/** Такт для модулей реального времени (realtime.tickHz = 50): шаг симуляции ≤ 20 мс */
export const REALTIME_TICK_MS = 20;
/** каждые столько тактов телефоны получают свой снимок (50 Гц / 3 ≈ 17 Гц — интерфейсу больше не нужно) */
const PHONE_EVERY_TICKS = 3;
/** лёгкая публичная выжимка для телефонов — не чаще раза в 500 мс (в бою телефон читает только game:private) */
const PHONE_SLIM_EVERY_TICKS = 25;

/** Кэш на секунду: состав комнаты и «дождь» косметики — не читать базу 50 раз в секунду на каждый матч */
const roomAuxCache = new Map<number, { at: number; players: Array<{ user_id: number }>; rain: Record<number, any> }>();
function roomPlayersCached(roomId: number): Array<{ user_id: number }> {
  const t = now();
  let c = roomAuxCache.get(roomId);
  if (!c || t - c.at > 1000) {
    const players = db.prepare('SELECT user_id FROM room_players WHERE room_id = ? AND left_at IS NULL').all(roomId) as Array<{ user_id: number }>;
    c = { at: t, players, rain: null as any };
    roomAuxCache.set(roomId, c);
  }
  return c.players;
}
function roomRainCached(roomId: number): Record<number, any> {
  const t = now();
  let c = roomAuxCache.get(roomId);
  if (!c || t - c.at > 1000 || !c.rain) {
    const rain = equippedRainMap(roomId);
    c = { at: t, players: c?.players || roomPlayersCached(roomId), rain };
    roomAuxCache.set(roomId, c);
  }
  return c.rain;
}

/** Провайдеры гаражей: модуль с полем loadouts получает в createState __loadouts и __catalog */
export const loadoutProviders = new Map<string, { loadouts(userIds: number[]): Record<number, unknown>; catalog?(): unknown }>();
export function registerLoadoutProvider(key: string, provider: { loadouts(userIds: number[]): Record<number, unknown>; catalog?(): unknown }): void {
  loadoutProviders.set(key, provider);
}

export function isOnline(userId: number): boolean {
  return (onlineUsers.get(userId)?.size || 0) > 0;
}

export function generateRoomCode(): string {
  for (let attempt = 0; attempt < 1000; attempt++) {
    const code = String(crypto.randomInt(100000, 1000000)); // криптографический ГСЧ, не Math.random
    const exists = db.prepare("SELECT id FROM rooms WHERE join_code = ? AND status IN ('lobby','playing')").get(code);
    if (!exists) return code;
  }
  throw new Error('Не удалось сгенерировать код комнаты');
}

export function createRoom(gameModuleId: string, settings: Record<string, any>, createdBy: number): RoomRow {
  const mod = gameModules.get(gameModuleId);
  if (!mod) throw new AppError('NOT_FOUND', 'Игровой модуль не найден', 404);
  const code = generateRoomCode();
  const ts = now();
  const info = db.prepare(`
    INSERT INTO rooms (join_code, game_module_id, status, settings_json, is_active, created_by, created_at)
    VALUES (?, ?, 'lobby', ?, 0, ?, ?)
  `).run(code, gameModuleId, JSON.stringify(settings || {}), createdBy, ts);
  return db.prepare('SELECT * FROM rooms WHERE id = ?').get(Number(info.lastInsertRowid)) as RoomRow;
}

export function emitToRoom(roomId: number, event: string, data: any): void {
  const io = (globalThis as any).__io;
  if (!io) return;
  io.to(`room:${roomId}`).emit(event, data);
}

/** Разослать текущее публичное состояние комнаты всем в ней — ТВ и телефонам */
export function broadcastRoomState(roomId: number): void {
  const io = (globalThis as any).__io;
  if (!io) return;
  const state = getRoomPublicState(roomId);
  if (state) io.to(`room:${roomId}`).emit('room:state', state);
}

export function getRoomByCode(code: string): RoomRow | undefined {
  return db.prepare('SELECT * FROM rooms WHERE join_code = ?').get(code) as RoomRow | undefined;
}

export function getRoomById(id: number): RoomRow | undefined {
  return db.prepare('SELECT * FROM rooms WHERE id = ?').get(id) as RoomRow | undefined;
}

export function getRoomPublicState(roomId: number): RoomPublicState | null {
  const room = getRoomById(roomId);
  if (!room) return null;
  const mod = gameModules.get(room.game_module_id);
  const players = db.prepare(`
    SELECT rp.user_id, rp.ready, u.nickname, u.avatar_item_id,
           rm.mode as mod_mode,
           ti.name as title_name, ti.preview_config as title_preview,
           tr.name as title_rarity_name, tr.color as title_color,
           ai.name as avatar_name, ai.preview_config as avatar_preview,
           ar.name as avatar_rarity_name, ar.color as avatar_rarity_color,
           an.preview_config as anim_preview,
           ps.rating as game_rating, ps.wins as game_wins, ps.matches_played as game_matches
    FROM room_players rp
    JOIN users u ON u.id = rp.user_id
    LEFT JOIN room_moderators rm ON rm.room_id = rp.room_id AND rm.user_id = rp.user_id
    LEFT JOIN user_equipped ue_t ON ue_t.user_id = u.id AND ue_t.slot = 'title'
    LEFT JOIN items ti ON ti.id = ue_t.item_id
    LEFT JOIN rarities tr ON tr.id = ti.rarity_id
    LEFT JOIN items ai ON ai.id = u.avatar_item_id
    LEFT JOIN rarities ar ON ar.id = ai.rarity_id
    LEFT JOIN user_equipped ue_a ON ue_a.user_id = u.id AND ue_a.slot = 'animation_set'
    LEFT JOIN items an ON an.id = ue_a.item_id
    LEFT JOIN profile_stats ps ON ps.user_id = u.id
      AND ps.game_module_id = ?
    WHERE rp.room_id = ? AND rp.left_at IS NULL
    ORDER BY rp.joined_at ASC
  `).all(room.game_module_id, roomId) as any[];

  return {
    id: room.id,
    joinCode: room.join_code,
    gameModuleId: room.game_module_id,
    gameName: mod?.name || room.game_module_id,
    status: room.status,
    settings: room.settings_json ? JSON.parse(room.settings_json) : {},
    isActive: room.is_active === 1,
    players: players.map(p => {
      let ap: any = null;
      try { ap = p.avatar_preview ? JSON.parse(p.avatar_preview) : null; } catch {}
      let tp: any = null;
      try { tp = p.title_preview ? JSON.parse(p.title_preview) : null; } catch {}
      let anim: any = null;
      try { anim = p.anim_preview ? JSON.parse(p.anim_preview) : null; } catch {}
      const rating = typeof p.game_rating === 'number' ? p.game_rating : null;
      const wins = typeof p.game_wins === 'number' ? p.game_wins : null;
      const matches = typeof p.game_matches === 'number' ? p.game_matches : null;
      return {
        userId: p.user_id,
        nickname: p.nickname,
        avatarItemId: p.avatar_item_id,
        avatarAssetPath: p.avatar_asset_path ?? null,
        avatarEmoji: ap?.emoji ?? null,
        avatarUrl: ap?.url ?? null,
        avatarName: p.avatar_name ?? null,
        avatarRarityName: p.avatar_rarity_name ?? null,
        avatarRarityColor: p.avatar_rarity_color ?? null,
        titleName: p.title_name ?? null,
        titleText: tp?.text ?? null,
        titleColor: tp?.color ?? p.title_color ?? null,
        titleRarityName: p.title_rarity_name ?? null,
        titleRarityColor: p.title_color ?? null,
        titleGlow: tp?.glow !== false,
        animation: anim,
        rating,
        wins,
        matchesPlayed: matches,
        winRate: matches && wins !== null && matches > 0 ? Math.round((wins / matches) * 100) : null,
        ready: p.ready === 1,
        isModerator: p.mod_mode !== null,
        moderatorMode: p.mod_mode,
        online: isOnline(p.user_id),
      };
    }),
    createdAt: room.created_at,
  };
}

export function joinRoom(userId: number, code: string, ready = false): RoomRow {
  const room = getRoomByCode(code);
  if (!room) throw new AppError('ROOM_NOT_FOUND', 'Комната не найдена', HttpStatus.ROOM_NOT_FOUND);
  if (room.status !== 'lobby') throw new AppError('ROOM_STATUS_INVALID', 'Комната уже не в лобби', HttpStatus.ROOM_STATUS_INVALID);

  const inThisRoom = db.prepare('SELECT 1 FROM room_players WHERE room_id = ? AND user_id = ? AND left_at IS NULL').get(room.id, userId);
  if (inThisRoom) return room;

  const other = db.prepare(`
    SELECT r.id, r.join_code FROM rooms r
    JOIN room_players rp ON rp.room_id = r.id
    WHERE rp.user_id = ? AND rp.left_at IS NULL AND r.status IN ('lobby','playing') AND r.id != ?
  `).get(userId, room.id) as { id: number; join_code: string } | undefined;
  if (other) throw new AppError('CONFLICT', 'Вы уже в другой активной комнате', 409, { otherRoomCode: other.join_code });

  const mod = gameModules.get(room.game_module_id);
  const maxPlayers = mod?.maxPlayers ?? 30;
  const countRow = db.prepare('SELECT COUNT(*) as c FROM room_players WHERE room_id = ? AND left_at IS NULL').get(room.id) as { c: number };
  if (countRow.c >= maxPlayers) throw new AppError('ROOM_FULL', 'Комната заполнена', HttpStatus.ROOM_FULL);

  const leftRow = db.prepare('SELECT room_id FROM room_players WHERE room_id = ? AND user_id = ?').get(room.id, userId) as { room_id: number } | undefined;
  if (leftRow) {
    db.prepare('UPDATE room_players SET joined_at = ?, left_at = NULL, ready = ? WHERE room_id = ? AND user_id = ?')
      .run(now(), ready ? 1 : 0, room.id, userId);
  } else {
    db.prepare('INSERT INTO room_players (room_id, user_id, joined_at, ready) VALUES (?, ?, ?, ?)').run(room.id, userId, now(), ready ? 1 : 0);
  }
  return room;
}

export function leaveRoom(userId: number): number | null {
  const row = db.prepare(`
    SELECT rp.room_id FROM room_players rp
    JOIN rooms r ON r.id = rp.room_id
    WHERE rp.user_id = ? AND rp.left_at IS NULL AND r.status IN ('lobby','playing')
    ORDER BY r.id DESC LIMIT 1
  `).get(userId) as { room_id: number } | undefined;
  if (!row) return null;
  db.prepare('UPDATE room_players SET left_at = ? WHERE room_id = ? AND user_id = ?').run(now(), row.room_id, userId);
  db.prepare('DELETE FROM room_moderators WHERE room_id = ? AND user_id = ?').run(row.room_id, userId);
  return row.room_id;
}

export function getUserActiveRoom(userId: number): RoomRow | null {
  const row = db.prepare(`
    SELECT r.* FROM rooms r
    JOIN room_players rp ON rp.room_id = r.id
    WHERE rp.user_id = ? AND rp.left_at IS NULL AND r.status IN ('lobby','playing')
    ORDER BY r.id DESC LIMIT 1
  `).get(userId) as RoomRow | undefined;
  return row || null;
}

/** Последняя завершённая комната, из которой игрок не вышел (для кнопки «Реванш») */
export function getUserFinishedRoom(userId: number): RoomRow | null {
  const row = db.prepare(`
    SELECT r.* FROM rooms r
    JOIN room_players rp ON rp.room_id = r.id
    WHERE rp.user_id = ? AND rp.left_at IS NULL AND r.status = 'finished'
    ORDER BY r.finished_at DESC LIMIT 1
  `).get(userId) as RoomRow | undefined;
  return row || null;
}

export function setRoomReady(roomId: number, userId: number, ready: boolean): void {
  db.prepare('UPDATE room_players SET ready = ? WHERE room_id = ? AND user_id = ?').run(ready ? 1 : 0, roomId, userId);
}

/** Комната, которая была «на ТВ» в момент закрытия: ТВ может перейти в комнату-замену (тай-брейк турнира) */
let lastActiveClosedRoomId: number | null = null;

/** Была ли комната активной на ТВ до закрытия; ответ сбрасывается после первого чтения */
export function takeActiveClosedRoom(roomId: number): boolean {
  if (lastActiveClosedRoomId !== roomId) return false;
  lastActiveClosedRoomId = null;
  return true;
}

export function closeRoom(roomId: number, _reason: string): void {
  if (getRoomById(roomId)?.is_active === 1) lastActiveClosedRoomId = roomId;
  const ts = now();
  db.prepare("UPDATE rooms SET status = 'closed', closed_at = ?, is_active = 0 WHERE id = ?").run(ts, roomId);
  db.prepare('UPDATE room_players SET left_at = ? WHERE room_id = ? AND left_at IS NULL').run(ts, roomId);
  activeMatches.delete(roomId);
}

export function getActiveRoom(): RoomRow | null {
  const row = db.prepare("SELECT * FROM rooms WHERE is_active = 1 AND status IN ('lobby','playing') LIMIT 1").get() as RoomRow | undefined;
  return row || null;
}

export function setActiveRoom(roomId: number | null): void {
  if (roomId === null) {
    db.prepare('UPDATE rooms SET is_active = 0').run();
    return;
  }
  db.prepare('UPDATE rooms SET is_active = 0 WHERE is_active = 1').run();
  db.prepare('UPDATE rooms SET is_active = 1 WHERE id = ?').run(roomId);
}

export function listRooms(filter?: { status?: string }): RoomRow[] {
  if (filter?.status) {
    return db.prepare('SELECT * FROM rooms WHERE status = ? ORDER BY created_at DESC LIMIT 200').all(filter.status) as RoomRow[];
  }
  return db.prepare('SELECT * FROM rooms ORDER BY created_at DESC LIMIT 200').all() as RoomRow[];
}

export function updateRoomSettings(roomId: number, settings: Record<string, any>): RoomRow {
  const room = getRoomById(roomId);
  if (!room) throw new AppError('ROOM_NOT_FOUND', 'Комната не найдена', 404);
  if (room.status !== 'lobby') throw new AppError('ROOM_STATUS_INVALID', 'Настройки можно менять только в лобби', 409);

  // выбор команд игроками (settings.teams) живёт в настройках комнаты: форма ведущего про него не знает,
  // поэтому при сохранении настроек переносим его из прежних
  let prev: Record<string, any> = {};
  try { prev = room.settings_json ? JSON.parse(room.settings_json) : {}; } catch { /* битый JSON — пустые настройки */ }
  if (prev.teams && typeof prev.teams === 'object' && settings && typeof settings === 'object' && settings.teams == null) {
    settings = { ...settings, teams: prev.teams };
  }
  db.prepare('UPDATE rooms SET settings_json = ? WHERE id = ?').run(JSON.stringify(settings || {}), roomId);
  const io = (globalThis as any).__io;
  if (io) {
    const state = getRoomPublicState(roomId);
    if (state) io.to(`room:${roomId}`).emit('room:state', state);
  }
  return getRoomById(roomId)!;
}

/**
 * Выбор команды в лобби (командные игры — «Танки»): settings.teams — userId → 'red' | 'blue'.
 * Игрок выбирает себе; чужую команду меняет только модератор комнаты. Записи выбывших игроков убираются.
 */
export function setRoomTeam(roomId: number, actorUserId: number, targetUserId: number, team: 'red' | 'blue' | null, opts: { admin?: boolean } = {}): RoomPublicState {
  const room = getRoomById(roomId);
  if (!room) throw new AppError('ROOM_NOT_FOUND', 'Комната не найдена', 404);
  if (room.status !== 'lobby') throw new AppError('ROOM_STATUS_INVALID', 'Команды можно выбирать только в лобби', 409);
  // админ-панель расставляет любых игроков (ведущий платформы)
  if (targetUserId !== actorUserId && !opts.admin && !getModerator(roomId, actorUserId)) {
    throw new AppError('FORBIDDEN', 'Только модератор комнаты меняет команду другим игрокам', 403);
  }
  const present = new Set((db.prepare('SELECT user_id FROM room_players WHERE room_id = ? AND left_at IS NULL').all(roomId) as Array<{ user_id: number }>).map(r => r.user_id));
  if (!present.has(targetUserId)) throw new AppError('NOT_FOUND', 'Игрок не в этой комнате', 404);
  let settings: Record<string, any> = {};
  try { settings = room.settings_json ? JSON.parse(room.settings_json) : {}; } catch { /* битый JSON — пустые настройки */ }
  const raw = settings.teams && typeof settings.teams === 'object' && !Array.isArray(settings.teams) ? settings.teams : {};
  const teams: Record<string, 'red' | 'blue'> = {};
  for (const [k, v] of Object.entries(raw)) if (v === 'red' || v === 'blue' && Number(k) > 0 && present.has(Number(k))) teams[k] = v as 'red' | 'blue';
  if (team === 'red' || team === 'blue') teams[String(targetUserId)] = team; else delete teams[String(targetUserId)];
  settings.teams = teams;
  db.prepare('UPDATE rooms SET settings_json = ? WHERE id = ?').run(JSON.stringify(settings), roomId);
  return getRoomPublicState(roomId)!;
}

export function restartRoom(roomId: number): void {
  const room = getRoomById(roomId);
  if (!room) throw new AppError('ROOM_NOT_FOUND', 'Комната не найдена', 404);
  if (room.status !== 'finished') throw new AppError('ROOM_STATUS_INVALID', 'Комната не завершена', 409);
  // Турнирный стол нельзя «перегенерировать» реваншем: следующие партии создаёт менеджер турнира
  let isTournamentTable = false;
  try { isTournamentTable = room.settings_json ? JSON.parse(room.settings_json)?.tournamentId != null : false; } catch { /* битый JSON — не турнирный */ }
  if (isTournamentTable) {
    throw new AppError('CONFLICT', 'Это стол турнира — следующую партию запускает менеджер турнира', 409);
  }

  db.prepare("UPDATE rooms SET status = 'lobby', started_at = NULL, finished_at = NULL WHERE id = ?").run(roomId);
  activeMatches.delete(roomId);

  const io = (globalThis as any).__io;
  if (io) {
    const state = getRoomPublicState(roomId);
    if (state) io.to(`room:${roomId}`).emit('room:state', state);
  }
}

// ==================== МАТЧИ ====================

export function startMatch(roomId: number): void {
  const room = getRoomById(roomId);
  if (!room) throw new AppError('ROOM_NOT_FOUND', 'Комната не найдена', 404);
  if (room.status !== 'lobby') throw new AppError('ROOM_STATUS_INVALID', 'Комната не в лобби', 409);

  const mod = gameModules.get(room.game_module_id);
  if (!mod) throw new AppError('NOT_FOUND', 'Модуль игры не найден', 404);

  const players = db.prepare(`
    SELECT rp.user_id, u.nickname, u.avatar_item_id
    FROM room_players rp
    JOIN users u ON u.id = rp.user_id
    WHERE rp.room_id = ? AND rp.left_at IS NULL
    ORDER BY rp.joined_at ASC
  `).all(roomId) as Array<{ user_id: number; nickname: string; avatar_item_id: number | null }>;

  const options: Record<string, any> = room.settings_json ? JSON.parse(room.settings_json) : {};
  // модуль может добавить к людям своих участников (боты) — минимум проверяем по общему числу машин
  const humans = players.length;
  if ((mod.participants?.(humans, options) ?? humans) < mod.minPlayers) throw new AppError('VALIDATION', `Нужно минимум ${mod.minPlayers} игроков${mod.participants ? ' (или добавьте ботов в настройках комнаты)' : ''}`, 422);
  if (humans > mod.maxPlayers) throw new AppError('VALIDATION', `Максимум ${mod.maxPlayers} игроков`, 422);
  // Модуль может отказаться стартовать (например, «команды» с нечётным числом игроков)
  const why = mod.validateStart?.(players.map(p => ({ userId: p.user_id, nickname: p.nickname })), options);
  if (why) throw new AppError('VALIDATION', why, 422);
  // Гаражи (танки и т. п.): модуль объявляет ключ провайдера, менеджер отдаёт ему загрузки игроков
  if (mod.loadouts) {
    const provider = loadoutProviders.get(mod.loadouts);
    if (provider) {
      options.__loadouts = provider.loadouts(players.map(p => p.user_id));
      if (provider.catalog) options.__catalog = provider.catalog();
    }
  }

  const ts = now();
  const state = mod.createState(
    players.map(p => ({ userId: p.user_id, nickname: p.nickname, avatarItemId: p.avatar_item_id })),
    options,
  );

  const info = db.prepare('INSERT INTO matches (room_id, game_module_id, started_at, player_count) VALUES (?, ?, ?, ?)')
    .run(roomId, room.game_module_id, ts, players.length);
  const matchId = Number(info.lastInsertRowid);

  for (const p of players) {
    db.prepare('INSERT INTO match_players (match_id, user_id) VALUES (?, ?)').run(matchId, p.user_id);
  }

  // Хроника аула: старт матча
  recordMatchStarted(matchId, roomId, room.game_module_id, players.length, ts);

  db.prepare("UPDATE rooms SET status = 'playing', started_at = ? WHERE id = ?").run(ts, roomId);
  activeMatches.set(roomId, { moduleId: room.game_module_id, state, matchId, paused: false });

  // Первое состояние партии — сразу всем в комнате (ТВ + телефоны). Раньше его отправлял только
  // админ-роут старта, а турнирные столы стартовали «молча»: телефон оставался без доски до первого хода.
  const io = (globalThis as any).__io;
  if (io) {
    const roomState = getRoomPublicState(roomId);
    if (roomState) io.to(`room:${roomId}`).emit('room:state', roomState);
    broadcastGameState(roomId, io);
  }
}

export function handleGameAction(
  roomId: number,
  userId: number,
  action: string,
  data: any,
): { state: any; events: any[]; ended?: MatchEndInfo } {
  const match = activeMatches.get(roomId);
  if (!match) throw new AppError('ROOM_STATUS_INVALID', 'Матч не активен', 409);
  if (match.paused) throw new AppError('ROOM_STATUS_INVALID', 'Матч на паузе', 409);

  const mod = gameModules.get(match.moduleId);
  if (!mod) throw new AppError('NOT_FOUND', 'Модуль игры не найден', 404);

  const res = mod.onAction(match.state, userId, action, data);
  match.state = res.state;
  activeMatches.set(roomId, match);

  if (mod.isFinished(match.state)) {
    const ended = finishMatch(roomId, mod, match);
    return { state: match.state, events: res.events, ended };
  }
  return { state: match.state, events: res.events };
}

/** Быстрый вход модуля реального времени (джойстик): сохранить намерение игрока без рассылки */
export function handleGameInput(roomId: number, userId: number, input: unknown): boolean {
  // вход принимается только от реальных пользователей (боты модуля пишут свой вход сами)
  if (!Number.isInteger(userId) || userId <= 0) return false;
  const match = activeMatches.get(roomId);
  if (!match || match.paused) return false;
  const mod = gameModules.get(match.moduleId);
  if (!mod?.onInput || !mod.realtime) return false;
  // Лимит частоты: не больше inputHz сообщений в секунду от игрока — лишние отбрасываются
  const limit = mod.realtime.inputHz || 30;
  const t = now();
  if (!match.rate) match.rate = new Map();
  const w = match.rate.get(userId);
  if (!w || t - w.start >= 1000) match.rate.set(userId, { start: t, n: 1 });
  else { w.n++; if (w.n > limit) return false; }
  const res = mod.onInput(match.state, userId, input, t);
  match.state = res.state;
  return true;
}

export function finishMatch(
  roomId: number,
  mod: GameModule,
  match: { state: any; matchId: number; moduleId: string },
): MatchEndInfo {
  const results = mod.getResults(match.state);
  const ts = now();

  const matchRow = db.prepare('SELECT started_at FROM matches WHERE id = ?').get(match.matchId) as { started_at: number } | undefined;

  db.prepare('UPDATE matches SET finished_at = ?, result_json = ? WHERE id = ?')
    .run(ts, JSON.stringify(results), match.matchId);

  for (const r of results) {
    db.prepare('UPDATE match_players SET place = ?, score = ?, stats_json = ? WHERE match_id = ? AND user_id = ?')
      .run(r.place, r.score || 0, JSON.stringify(r.stats || {}), match.matchId, r.userId);
  }

  // Хроника аула: итог матча
  if (matchRow) {
    recordMatchFinished(match.matchId, roomId, match.moduleId, results, matchRow.started_at, ts);
  }

  try { updateStatsAfterMatch(match.matchId, match.moduleId, results); }
  catch (e) { console.error('[stats]', e); }

  // Турниры: запись результата стола (очки, выбывания, авто-продвижение)
  try { handleRoomFinished(roomId, results); }
  catch (e) { console.error('[tournament-hook]', e); }

  let rewards: RewardResult[] = [];
  try { rewards = distributeMatchRewards(match.matchId, match.moduleId, results); }
  catch (e) { console.error('[rewards]', e); }

  const achievements: Array<{ userId: number; achievements: UnlockedAchievement[] }> = [];
  for (const r of results) {
    try {
      const unlocked = checkAchievements(r.userId);
      if (unlocked.length) achievements.push({ userId: r.userId, achievements: unlocked });
    } catch (e) { console.error('[achievements]', e); }
  }

  // Триггерные достижения за один матч (скрытые условия, редкости, жьгъе)
  let matchAchievements: MatchAchievementUnlock[] = [];
  let matchCtx: any = null;
  try {
    if (typeof mod.getMatchContext === 'function') {
      matchCtx = mod.getMatchContext(match.state);
      matchAchievements = evaluateMatchAchievements(match.moduleId, matchCtx, match.matchId);
      for (const u of matchAchievements) {
        const existing = achievements.find(x => x.userId === u.userId);
        const item: UnlockedAchievement = {
          id: u.achievementId, code: u.code, name: u.name, description: u.description,
          rewards: u.currency > 0 ? [{ type: 'currency', amount: u.currency }] : [],
        };
        if (existing) existing.achievements.push(item);
        else achievements.push({ userId: u.userId, achievements: [item] });

        // Хроника: выбитое достижение
        recordChronicleEvent({
          type: 'achievement',
          title: `Достижение «${u.name}» — ${u.rarityName || u.rarity || 'common'}`,
          gameModuleId: match.moduleId,
          roomId,
          matchId: match.matchId,
          actorUserId: u.userId,
          payload: { code: u.code, rarity: u.rarity || null, rarityName: u.rarityName || null, currency: u.currency },
        });
      }
    }
  } catch (e) { console.error('[match-achievements]', e); }

  db.prepare("UPDATE rooms SET status = 'finished', finished_at = ? WHERE id = ?").run(ts, roomId);
  activeMatches.delete(roomId);

  // Награды партии: «Лучший детектив», «Лучший лжец», «Самый подозрительный»
  let awards: AutoAward[] = [];
  try {
    awards = computeAutoAwards(match.moduleId, match.matchId, roomId, results, matchCtx);
  } catch (e) { console.error('[awards]', e); }

  // Ставки наблюдателей: расчёт по итогу матча
  let betResults: Array<{ userId: number; nickname: string; prediction: string; stake: number; prize: number; won: boolean | null; dayNumber: number; payoutPct: number }> = [];
  try {
    const winner: 'town' | 'mafia' | null = match.state?.winner ?? null;
    betResults = settleBets(match.matchId, roomId, winner);
  } catch (e) { console.error('[bets]', e); }

  // Прогнозы ролей («Амир — мафия»): расчёт с коэффициентами
  let predictionResults: Array<{ userId: number; nickname: string; targetNickname: string; roleName: string; correct: boolean; payout: number }> = [];
  try {
    predictionResults = settlePredictions(match.matchId, roomId, match.state)
      .map(p => ({
        userId: p.userId,
        nickname: p.nickname,
        targetNickname: p.targetNickname,
        roleName: p.roleName,
        correct: p.correct === true,
        payout: p.payout,
      }));
  } catch (e) { console.error('[predictions]', e); }

  // MVP по алгоритмам: сервер сам вычисляет лучшего игрока по статистике матча
  // (голосование людей убрано — никто не голосовал, MVP теперь объективный)
  let mvp: any = null;
  try {
    mvp = settleMvp(match.moduleId, match.matchId, roomId, results, matchCtx);
  } catch (e) { console.error('[mvp]', e); }

  // ===== Полная разбивка заработка: «за что именно выданы жьгъэ» =====
  let rewardsBreakdown: Array<{ userId: number; nickname: string; items: Array<{ label: string; amount: number }>; total: number }> = [];
  try {
    const nickOf = (uid: number): string =>
      (db.prepare('SELECT nickname FROM users WHERE id = ?').get(uid) as any)?.nickname || `#${uid}`;
    const map = new Map<number, { userId: number; nickname: string; items: Array<{ label: string; amount: number }> }>();
    const rowOf = (uid: number) => {
      let r = map.get(uid);
      if (!r) { r = { userId: uid, nickname: nickOf(uid), items: [] }; map.set(uid, r); }
      return r;
    };
    for (const rw of rewards) {
      for (const it of rw.breakdown || []) {
        const label = it.reason === 'match_play' ? 'За участие в матче'
          : it.reason === 'match_win' ? 'За победу'
          : it.reason === 'match_draw' ? 'За ничью'
          : it.reason;
        rowOf(rw.userId).items.push({ label, amount: it.amount });
      }
    }
    for (const a of awards) {
      if (a.prize > 0) rowOf(a.userId).items.push({ label: `Номинация «${a.title}»`, amount: a.prize });
    }
    if (mvp && mvp.prize > 0) {
      rowOf(mvp.userId).items.push({ label: 'MVP партии (по алгоритмам)', amount: mvp.prize });
    }
    for (const b of betResults) {
      const row = rowOf(b.userId);
      const pctPart = b.payoutPct ? ` ×${(1 + b.payoutPct / 100).toFixed(1)}` : '';
      if (b.won && b.prize > 0) row.items.push({ label: `Выигрыш ставки (${b.prediction === 'mafia' ? 'альмасты' : 'аул'}, ночь ${b.dayNumber})${pctPart}`, amount: b.prize });
      else row.items.push({ label: 'Ставка не сыграла', amount: -b.stake });
    }
    for (const p of predictionResults) {
      if (p.correct && p.payout > 0) rowOf(p.userId).items.push({ label: `Верный прогноз: ${p.targetNickname} — ${p.roleName}`, amount: p.payout });
    }
    for (const ma of matchAchievements) {
      if (ma.currency > 0) rowOf(ma.userId).items.push({ label: `Достижение «${ma.name}»`, amount: ma.currency });
    }
    for (const ua of achievements) {
      for (const ach of ua.achievements) {
        for (const rw of ach.rewards || []) {
          if (rw.type === 'currency' && (rw.amount ?? 0) > 0) rowOf(ua.userId).items.push({ label: `Достижение «${ach.name}»`, amount: rw.amount ?? 0 });
        }
      }
    }
    rewardsBreakdown = [...map.values()]
      .map(r => ({ ...r, total: r.items.reduce((s, it) => s + it.amount, 0) }))
      .sort((a, b) => b.total - a.total);
  } catch (e) { console.error('[rewards-breakdown]', e); }

  return { results, rewards, achievements, matchAchievements, awards, bets: betResults, mvp, predictions: predictionResults, rewardsBreakdown };
}

/**
 * «Дождь» игроков комнаты — собирается из того, что УЖЕ есть в магазине:
 *  слот 'emote_set' (категория cosmetic_emote) — эмодзи набора эмоций;
 *  аватар пользователя (users.avatar_item_id) — эмодзи-аватарка;
 *  слот 'title' (категория title) — титул падает красивым цветным текстом.
 * Используется на ТВ: когда игрок выступает или голосует, с неба падает его
 * эмоции/аватарка/титул. Ночью «дождь» игроков НЕ используется — только роль.
 */
export function equippedRainMap(roomId: number): Record<number, { emojis: string[]; texts: Array<{ text: string; color: string }> }> {
  const rows = db.prepare(`
    SELECT rp.user_id,
           em.preview_config AS emote_cfg,
           av.preview_config AS avatar_cfg,
           ti.preview_config AS title_cfg,
           ti.name AS title_name
    FROM room_players rp
    LEFT JOIN user_equipped ue_e ON ue_e.user_id = rp.user_id AND ue_e.slot = 'emote_set'
    LEFT JOIN items em ON em.id = ue_e.item_id AND em.category = 'cosmetic_emote'
    LEFT JOIN user_equipped ue_t ON ue_t.user_id = rp.user_id AND ue_t.slot = 'title'
    LEFT JOIN items ti ON ti.id = ue_t.item_id AND ti.category = 'title'
    LEFT JOIN user_equipped ue_av ON ue_av.user_id = rp.user_id AND ue_av.slot = 'avatar'
    LEFT JOIN users u ON u.id = rp.user_id
    LEFT JOIN items av ON av.id = COALESCE(ue_av.item_id, u.avatar_item_id) AND av.category = 'avatar'
    WHERE rp.room_id = ? AND rp.left_at IS NULL
  `).all(roomId) as Array<{ user_id: number; emote_cfg: string | null; avatar_cfg: string | null; title_cfg: string | null; title_name: string | null }>;
  const out: Record<number, { emojis: string[]; texts: Array<{ text: string; color: string }> }> = {};
  for (const r of rows) {
    const emojis: string[] = [];
    const texts: Array<{ text: string; color: string }> = [];
    try {
      const cfg = r.emote_cfg ? JSON.parse(r.emote_cfg) : null;
      const list = Array.isArray(cfg?.emojis) && cfg.emojis.length ? cfg.emojis : (cfg?.emoji ? [cfg.emoji] : []);
      for (const e of list.slice(0, 6)) if (typeof e === 'string') emojis.push(e);
    } catch { /* кривой preview_config — пропускаем */ }
    try {
      const cfg = r.avatar_cfg ? JSON.parse(r.avatar_cfg) : null;
      if (cfg?.emoji && typeof cfg.emoji === 'string') emojis.push(cfg.emoji);
    } catch { /* игнорируем */ }
    try {
      const cfg = r.title_cfg ? JSON.parse(r.title_cfg) : null;
      const text = (cfg?.text || r.title_name || '').toString().slice(0, 24);
      if (text) texts.push({ text, color: cfg?.color || '#facc15' });
    } catch { /* игнорируем */ }
    if (emojis.length || texts.length) out[r.user_id] = { emojis, texts };
  }
  return out;
}

export function broadcastGameState(roomId: number, io: any): void {
  const match = activeMatches.get(roomId);
  if (!match) return;
  const mod = gameModules.get(match.moduleId);
  if (!mod) return;
  const pv = mod.getPublicView(match.state);
  pv.rain = roomRainCached(roomId);
  emitRealtimeAware(roomId, mod, pv, io, match.tickNo || 0);
  for (const p of roomPlayersCached(roomId)) {
    io.to(`user:${p.user_id}`).emit('game:private', mod.getPrivateView(match.state, p.user_id));
  }
}

/**
 * Публичный снимок 20 раз в секунду тяжёлый (арена, препятствия, снаряды) — он нужен только ТВ.
 * Для модулей в реальном времени телефоны получают лёгкую выжимку: телефон в бою рисует лишь своё
 * состояние из game:private, а парсить десятки килобайт JSON двадцать раз в секунду ему ни к чему.
 */
function emitRealtimeAware(roomId: number, mod: GameModule, pv: any, io: any, tickNo = 0): void {
  if (!mod.realtime) { io.to(`room:${roomId}`).emit('game:public', pv); return; }
  io.to(`tv:${roomId}`).emit('game:public', pv);
  // телефонам в бою нужен только game:private; лёгкую выжимку шлём изредка (статус, настройки, карта)
  if (tickNo % PHONE_SLIM_EVERY_TICKS !== 0) return;
  const slim: Record<string, unknown> = {};
  for (const k of ['game', 'status', 'elapsed', 'timeLeft', 'countdownLeft', 'map', 'weather', 'settings', 'rain']) if (pv[k] !== undefined) slim[k] = pv[k];
  const phones = io.to(`room:${roomId}`);
  // except() есть у Socket.IO ≥ 4; в тестовых дублях его может не быть — тогда выжимка уходит всей комнате
  if (typeof phones.except === 'function') phones.except(`tv:${roomId}`).emit('game:public', slim);
  else phones.emit('game:public', slim);
}

export function broadcastMatchUpdate(
  roomId: number,
  moduleId: string,
  state: any,
  events: any[],
  ended?: MatchEndInfo,
  /** Кто совершил действие — ему уходят события `error` (остальным — только публичные события) */
  actorUserId?: number,
  /** телефоны получают свой снимок: в реальном времени — не каждый такт, а каждые PHONE_EVERY_TICKS */
  opts: { phones?: boolean } = {},
): void {
  const io = (globalThis as any).__io;
  if (!io) return;
  const mod = gameModules.get(moduleId);
  if (!mod) return;

  const pv = mod.getPublicView(state);
  // «Дождь» игроков (эмоции/аватарка/титул из магазина) — для речей и голосования на ТВ
  pv.rain = roomRainCached(roomId);
  // Обогащаем публичные события «дождём» игрока: speech_start/vote_cast —
  // дневные, публичные события, имена там уже открыты.
  const rain = pv.rain;
  for (const ev of events || []) {
    if ((ev?.type === 'speech_start' || ev?.type === 'vote_cast') && ev.data?.userId != null) {
      ev.data.rain = rain[ev.data.userId] || null;
    }
  }
  const tickNo = activeMatches.get(roomId)?.tickNo || 0;
  emitRealtimeAware(roomId, mod, pv, io, tickNo);

  if (opts.phones !== false) {
    for (const p of roomPlayersCached(roomId)) {
      io.to(`user:${p.user_id}`).emit('game:private', mod.getPrivateView(state, p.user_id));
    }
  }

  // ТВ-обзор турнира: комната — стол текущего тура → обновить сводку досок для всех ТВ этого турнира
  try { emitTournamentBoardsForRoom(roomId); } catch (e) { console.error('[tournament-tv]', e); }

  for (const ev of events || []) {
    // Ошибка действия (неверный ход и т. п.) адресована тому, кто его совершил:
    // сопернику и ТВ она не нужна, иначе у обоих всплывает чужой тост
    if (ev?.type === 'error' && actorUserId != null) io.to(`user:${actorUserId}`).emit('game:event', ev);
    else io.to(`room:${roomId}`).emit('game:event', ev);
  }

  if (ended) {
    io.to(`room:${roomId}`).emit('game:finished', { results: ended.results });

    // Награды партии + MVP (вычислен алгоритмами — сразу, без голосования)
    if ((ended.awards && ended.awards.length) || ended.mvp) {
      io.to(`room:${roomId}`).emit('match:awards', {
        roomId,
        matchId: null,
        awards: ended.awards || [],
        mvp: ended.mvp,
      });
    }
    if (ended.mvp) {
      io.to(`room:${roomId}`).emit('match:mvp-result', {
        roomId,
        matchId: null,
        mvp: ended.mvp,
      });
    }

    // Итоги ставок наблюдателей
    if (ended.bets && ended.bets.length) {
      io.to(`room:${roomId}`).emit('bet:settled', { roomId, bets: ended.bets });
    }

    // Итоги прогнозов ролей
    if (ended.predictions && ended.predictions.length) {
      io.to(`room:${roomId}`).emit('prediction:settled', { roomId, predictions: ended.predictions });
    }

    // Полная разбивка заработка: «за что именно выданы жьгъэ» (ТВ + все клиенты)
    if (ended.rewardsBreakdown && ended.rewardsBreakdown.length) {
      io.to(`room:${roomId}`).emit('match:rewards', {
        roomId,
        matchId: null,
        breakdown: ended.rewardsBreakdown,
      });
    }

    for (const rw of ended.rewards) {
      const balance = getBalance(rw.userId);
      io.to(`user:${rw.userId}`).emit('balance:update', { balance });
      if (rw.currency > 0) {
        const labelOf = (reason: string): string =>
          reason === 'match_play' ? 'за участие'
            : reason === 'match_win' ? 'за победу'
            : reason === 'match_draw' ? 'за ничью'
            : reason === 'tanks_kill' ? 'за уничтожения'
            : reason === 'tanks_damage' ? 'за урон (на каждые 100)'
            : reason === 'tanks_capture' ? 'за захваты турелей'
            : reason === 'tanks_turret_kill' ? 'за убийства турелью'
            : reason === 'tanks_place_2' ? 'за 2-е место'
            : reason === 'tanks_place_3' ? 'за 3-е место'
            : reason === 'tanks_first_blood' ? 'за первую кровь'
            : reason === 'tanks_streak' ? 'за серию убийств'
            : reason === 'tanks_leader_kill' ? 'за убийство лидера'
            : reason === 'tanks_revenge' ? 'за месть'
            : reason === 'tanks_ricochet_kill' ? 'за убийство рикошетом'
            : reason === 'tanks_ram_kill' ? 'за убийство тараном'
            : reason === 'tanks_mine_kill' ? 'за убийство миной'
            : reason === 'tanks_accuracy' ? 'за меткую стрельбу'
            : reason === 'tanks_point' ? 'за владение точкой'
            : reason;
        io.to(`user:${rw.userId}`).emit('notification', {
          type: 'reward', amount: rw.currency,
          text: `+${rw.currency} жьгъе за матч`,
          breakdown: (rw.breakdown || []).map((b: any) => ({ label: labelOf(b.reason), amount: b.amount })),
        });
      }
    }

    for (const ua of ended.achievements) {
      for (const ach of ua.achievements) {
        io.to(`user:${ua.userId}`).emit('notification', {
          type: 'achievement', text: `Достижение: ${ach.name}`, achievement: ach,
        });
      }
    }

    // Обновить балансы получившим награды, выигрыши ставок и прогнозов
    const balanceUsers = new Set<number>([
      ...(ended.awards || []).map(a => a.userId),
      ...(ended.bets || []).map(b => b.userId),
      ...(ended.predictions || []).map(p => p.userId),
      ...(ended.mvp ? [ended.mvp.userId] : []),
    ]);
    for (const uid of balanceUsers) {
      io.to(`user:${uid}`).emit('balance:update', { balance: getBalance(uid) });
    }

    // Красивый анонс на ТВ и всем в комнате: кто выбил достижение
    for (const ma of ended.matchAchievements || []) {
      const nick = (db.prepare('SELECT nickname FROM users WHERE id = ?').get(ma.userId) as any)?.nickname || '?';
      io.to(`room:${roomId}`).emit('achievement:unlocked', {
        userId: ma.userId,
        nickname: nick,
        code: ma.code,
        name: ma.name,
        rarity: ma.rarity,
        rarityName: ma.rarityName,
        rarityColor: ma.rarityColor,
        icon: ma.icon,
        currency: ma.currency,
        matchId: ma.matchId,
      });
    }

    const roomState = getRoomPublicState(roomId);
    if (roomState) io.to(`room:${roomId}`).emit('room:state', roomState);
  }
}

/** Модули реального времени: тик каждые 50 мс, пауза замораживает бой, состояние — всем в комнате */
export function tickRealtimeMatches(): void {
  for (const [roomId, match] of Array.from(activeMatches.entries())) {
    const mod = gameModules.get(match.moduleId);
    if (!mod?.onTick || !mod.realtime) continue;
    if (match.paused) continue;
    try {
      const res = mod.onTick(match.state, now());
      match.state = res.state;
      match.tickNo = (match.tickNo || 0) + 1;
      if (mod.isFinished(res.state)) {
        const ended = finishMatch(roomId, mod, match);
        broadcastMatchUpdate(roomId, match.moduleId, res.state, res.events || [], ended);
      } else {
        // симуляция и снимок для ТВ — каждый такт (50 Гц); телефонам хватает ~17 снимков в секунду
        broadcastMatchUpdate(roomId, match.moduleId, res.state, res.events || [], undefined, undefined, { phones: match.tickNo % PHONE_EVERY_TICKS === 0 });
      }
    } catch (e) {
      console.error('[tick-rt]', e);
    }
  }
}

export function tickActiveMatches(): void {
  for (const [roomId, match] of Array.from(activeMatches.entries())) {
    const mod = gameModules.get(match.moduleId);
    if (!mod?.onTick || mod.realtime) continue;

    try {
      const res = mod.onTick(match.state, now());
      if (res.state === match.state && (!res.events || res.events.length === 0)) continue;

      match.state = res.state;
      activeMatches.set(roomId, match);

      if (mod.isFinished(res.state)) {
        const ended = finishMatch(roomId, mod, match);
        broadcastMatchUpdate(roomId, match.moduleId, res.state, res.events || [], ended);
      } else {
        broadcastMatchUpdate(roomId, match.moduleId, res.state, res.events || []);
      }
    } catch (e) {
      console.error('[tick]', e);
    }
  }
}