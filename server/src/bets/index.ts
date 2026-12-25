import { db, now } from '../db/db.ts';
import { getSetting, setSetting } from '../db/db.ts';
import { credit, debit, getBalance } from '../economy/wallet.ts';
import { AppError } from '../utils/errors.ts';
import { betPctByNight } from '../../../shared/src/index.ts';

// ==================== СТАВКИ НАБЛЮДАТЕЛЕЙ (выбывшие игроки) ====================

export interface BetsConfig {
  minStake: number;         // минимальная ставка
  maxStake: number;         // максимальная ставка
  multiplier: number;       // коэффициент выигрыша (2 => ставка x2)
  enabled: boolean;
}

export const DEFAULT_BETS_CONFIG: BetsConfig = {
  minStake: 10,
  maxStake: 200,
  multiplier: 2,
  enabled: true,
};

export function getBetsConfig(): BetsConfig {
  const raw = getSetting<Partial<BetsConfig>>('bets_config') || {};
  return {
    minStake: clampInt(raw.minStake, DEFAULT_BETS_CONFIG.minStake, 1, 10000),
    maxStake: clampInt(raw.maxStake, DEFAULT_BETS_CONFIG.maxStake, 1, 100000),
    multiplier: clampInt(raw.multiplier, DEFAULT_BETS_CONFIG.multiplier, 1, 10),
    enabled: raw.enabled !== false,
  };
}

/**
 * Настройки ставок конкретного лобби (проценты задаёт ведущий в админке комнаты).
 * Ключи в settings_json комнаты: betsEnabled, betsMinStake, betsMaxStake, betsPayoutPct.
 * betsPayoutPct — максимальный процент выигрыша (день 1): 100 => ставка ×2.
 * С каждой ночью процент уменьшается (betPctByNight) — ставка фиксируется в момент
 * размещения, поэтому меняешь проценты в лобби — уже сделанные ставки не пересчитаются.
 * Глобальный конфиг остаётся рамками (глобальный min/max ограничивают лобби).
 */
export function resolveBetsConfig(roomSettings: Record<string, any> | null | undefined): BetsConfig & { payoutPct: number | null } {
  const g = getBetsConfig();
  const s = roomSettings || {};
  if (s.betsEnabled === undefined && s.betsPayoutPct === undefined && s.betsMinStake === undefined) {
    return { ...g, payoutPct: null };
  }
  const payoutPct = s.betsPayoutPct !== undefined
    ? clampInt(s.betsPayoutPct, 100, 0, 500)
    : null;
  const minStake = s.betsMinStake !== undefined
    ? clampInt(s.betsMinStake, g.minStake, 1, 10000) : g.minStake;
  const maxStake = s.betsMaxStake !== undefined
    ? Math.max(minStake, clampInt(s.betsMaxStake, g.maxStake, 1, 100000)) : g.maxStake;
  const multiplier = payoutPct !== null
    ? Math.max(1, Math.min(10, Math.round((1 + payoutPct / 100) * 100) / 100))
    : g.multiplier;
  const enabled = s.betsEnabled !== undefined ? s.betsEnabled !== false : g.enabled;
  return {
    enabled: g.enabled && enabled,
    minStake,
    maxStake,
    multiplier,
    payoutPct,
  };
}

export function setBetsConfig(patch: Partial<BetsConfig>, adminId: number | null): BetsConfig {
  const merged = { ...getBetsConfig(), ...patch };
  if (merged.minStake > merged.maxStake) merged.maxStake = merged.minStake;
  setSetting('bets_config', merged, adminId);
  return merged;
}

function clampInt(v: any, def: number, min: number, max: number): number {
  const n = typeof v === 'number' ? Math.round(v) : parseInt(String(v), 10);
  if (!Number.isFinite(n)) return def;
  return Math.max(min, Math.min(max, n));
}

export interface BetRow {
  id: number;
  matchId: number;
  roomId: number | null;
  userId: number;
  prediction: 'town' | 'mafia';
  stake: number;
  payout: number;
  settled: boolean;
  won: boolean | null;
  dayNumber: number;      // день матча, в который сделана ставка
  payoutPct: number | null; // зафиксированный процент выигрыша (null — старые ставки до миграции)
}

function mapBet(r: any): BetRow {
  return {
    id: r.id,
    matchId: r.match_id,
    roomId: r.room_id ?? null,
    userId: r.user_id,
    prediction: r.prediction,
    stake: r.stake,
    payout: r.payout,
    settled: r.settled === 1,
    won: r.won === null || r.won === undefined ? null : r.won === 1,
    dayNumber: r.day_number ?? 1,
    payoutPct: r.payout_pct === null || r.payout_pct === undefined ? null : Number(r.payout_pct),
  };
}

export function getBet(matchId: number, userId: number): BetRow | null {
  const r = db.prepare('SELECT * FROM match_bets WHERE match_id = ? AND user_id = ?').get(matchId, userId) as any;
  return r ? mapBet(r) : null;
}

export function listBets(matchId: number): BetRow[] {
  return (db.prepare('SELECT * FROM match_bets WHERE match_id = ?').all(matchId) as any[]).map(mapBet);
}

/**
 * Сделать ставку на исход. Разрешено:
 *  - только в активном матче (game_module_id = mountain_aul)
 *  - только игроку, который уже выбыл (мёртв) — «ставки наблюдателей»
 *  - одна ставка на матч (изменить нельзя)
 *
 * Процент выигрыша фиксируется в момент ставки по ночному алгоритму:
 * чем позже ставка, тем меньше процент (betPctByNight).
 */
export function placeBet(
  roomId: number,
  userId: number,
  prediction: 'town' | 'mafia',
  stake: number,
  match: { matchId: number; moduleId: string; state: any },
  roomSettings?: Record<string, any> | null,
): BetRow {
  const cfg = resolveBetsConfig(roomSettings);
  if (!cfg.enabled) throw new AppError('FORBIDDEN', 'Ставки отключены в этом лобби', 403);
  if (match.moduleId !== 'mountain_aul') {
    throw new AppError('FORBIDDEN', 'Ставки доступны в «Тайне горного аула»', 403);
  }

  // Игрок должен быть участником матча и уже выбывшим
  const participated = db.prepare(
    'SELECT 1 FROM match_players WHERE match_id = ? AND user_id = ?',
  ).get(match.matchId, userId);
  if (!participated) throw new AppError('FORBIDDEN', 'Ставить могут только участники матча', 403);

  // выбывшим считаем только мёртвых (по состоянию игры)
  if (!isPlayerDead(match.state, userId)) {
    throw new AppError('FORBIDDEN', 'Ставить может только выбывший игрок', 403);
  }

  if (getBet(match.matchId, userId)) {
    throw new AppError('CONFLICT', 'Ставка на этот матч уже сделана', 409);
  }

  const s = Math.round(stake);
  if (!Number.isFinite(s) || s < cfg.minStake) {
    throw new AppError('VALIDATION', `Минимальная ставка — ${cfg.minStake} жьгъе`, 422);
  }
  // Проверка коэффициента: в лобби настраивается процент выигрыша
  if (s > cfg.maxStake) {
    throw new AppError('VALIDATION', `Максимальная ставка — ${cfg.maxStake} жьгъе`, 422);
  }

  const balance = getBalance(userId);
  if (balance < s) {
    throw new AppError('INSUFFICIENT_FUNDS', `Недостаточно жьгъе: нужно ${s}, у тебя ${balance}`, 400);
  }

  debit(userId, s, {
    reason: 'Ставка на исход матча',
    sourceType: 'bet',
    sourceId: match.matchId,
  });

  // Ночной алгоритм: фиксируем процент в момент ставки.
  // День 1 — максимум (процент ведущего), дальше с каждой ночью меньше.
  const dayNumber = Number(match.state?.dayNumber) || 1;
  const basePct = cfg.payoutPct !== null
    ? cfg.payoutPct
    : Math.round((cfg.multiplier - 1) * 100);
  const aliveCount = aliveCountOf(match.state);
  const payoutPct = betPctByNight(basePct, dayNumber, aliveCount);

  const info = db.prepare(`
    INSERT INTO match_bets (match_id, room_id, user_id, prediction, stake, day_number, payout_pct, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(match.matchId, roomId, userId, prediction === 'mafia' ? 'mafia' : 'town', s, dayNumber, payoutPct, now());

  return mapBet(db.prepare('SELECT * FROM match_bets WHERE id = ?').get(Number(info.lastInsertRowid)));
}

function aliveCountOf(state: any): number {
  if (Array.isArray(state?.players) && Array.isArray(state?.deaths)) {
    return state.players.filter(
      (p: any) => !state.deaths.some((d: any) => d.userId === p.userId),
    ).length;
  }
  return 10;
}

function isPlayerDead(state: any, userId: number): boolean {
  if (!state) return false;
  // mountain_aul: state.deaths — список погибших
  if (Array.isArray(state.deaths)) {
    return state.deaths.some((d: any) => d.userId === userId);
  }
  if (typeof state.isAlive === 'object' && state.isAlive !== null) {
    return state.isAlive[userId] === false;
  }
  return false;
}

/**
 * Расчёт ставок по завершении матча. winner: 'town' | 'mafia' | null.
 * Процент берётся зафиксированный в момент ставки (payout_pct),
 * для старых ставок (до миграции) — из текущего конфига.
 */
export function settleBets(
  matchId: number,
  roomId: number | null,
  winner: 'town' | 'mafia' | null,
): Array<BetRow & { nickname: string; prize: number }> {
  if (winner === null) return [];
  const cfg = getBetsConfig();
  const bets = listBets(matchId).filter(b => !b.settled);
  const out: Array<BetRow & { nickname: string; prize: number }> = [];

  for (const b of bets) {
    const won = b.prediction === winner;
    const mult = b.payoutPct !== null
      ? 1 + b.payoutPct / 100
      : cfg.multiplier;
    const prize = won ? Math.round(b.stake * mult) : 0;
    if (won && prize > 0) {
      try {
        credit(b.userId, prize, {
          reason: `Выигрыш ставки (${b.prediction === 'mafia' ? 'чужаки' : 'аул'}, ${b.payoutPct !== null ? `+${b.payoutPct}%` : 'конфиг'})`,
          sourceType: 'bet_win',
          sourceId: matchId,
        });
      } catch (e) { console.error('[bets] credit failed', e); }
    }
    db.prepare('UPDATE match_bets SET settled = 1, won = ?, payout = ?, settled_at = ? WHERE id = ?')
      .run(won ? 1 : 0, prize, now(), b.id);
    const nickname = (db.prepare('SELECT nickname FROM users WHERE id = ?').get(b.userId) as any)?.nickname || `#${b.userId}`;
    out.push({ ...b, settled: true, won, payout: prize, nickname, prize });
  }
  void roomId;
  return out;
}

export function getUserBetForMatch(matchId: number, userId: number): BetRow | null {
  return getBet(matchId, userId);
}

/** Все ставки матча с никнеймами — чтобы мёртвые видели, кто на что поставил. */
export function listBetsDetailed(matchId: number): Array<BetRow & { nickname: string; prize: number }> {
  const rows = (db.prepare(`
    SELECT b.*, u.nickname
    FROM match_bets b
    LEFT JOIN users u ON u.id = b.user_id
    WHERE b.match_id = ?
    ORDER BY b.created_at ASC
  `).all(matchId) as any[]).map(r => {
    const b = mapBet(r);
    const won = b.won;
    return {
      ...b,
      nickname: r.nickname || `#${b.userId}`,
      prize: won ? b.payout : 0,
    };
  });
  return rows;
}
