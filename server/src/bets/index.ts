import { db, now } from '../db/db.ts';
import { getSetting, setSetting } from '../db/db.ts';
import { credit, debit, getBalance } from '../economy/wallet.ts';
import { AppError } from '../utils/errors.ts';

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
 * betsPayoutPct — процент выигрыша: 100 => ставка ×2 (возврат + 100%), 50 => ×1.5.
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

/**
 * Алгоритм ставок: чем раньше в матче сделана ставка — тем выше процент выигрыша.
 * В начале матча исход ещё не ясен (риск выше), к финалу всё понятно — процент падает
 * с каждой ночью:
 *   ночь 1: ×1.6, ночь 2: ×1.4, ночь 3: ×1.2, ночь 4: ×1.0, ночь 5+: ×0.85
 * Процент лобби (betsPayoutPct) — база, хранится в ставке на момент её сделания.
 */
export function betDayFactor(dayNumber: number): number {
  const d = Math.max(1, Math.round(dayNumber || 1));
  if (d <= 1) return 1.6;
  if (d === 2) return 1.4;
  if (d === 3) return 1.2;
  if (d === 4) return 1.0;
  return 0.85;
}

/** Процент выигрыша ставки, сделанной в ночь dayNumber (база — процент лобби) */
export function betPayoutPctFor(basePct: number, dayNumber: number): number {
  return Math.round(Math.max(0, basePct) * betDayFactor(dayNumber));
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
  dayNumber: number;       // ночь, когда сделана ставка
  payoutPct: number;       // зафиксированный на момент ставки процент выигрыша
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
    payoutPct: r.payout_pct ?? 100,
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

  // Процент фиксируется на момент ставки: чем раньше (меньше ночь) — тем выше
  const dayNumber = Math.max(1, Math.round(Number(match.state?.dayNumber) || 1));
  const basePct = cfg.payoutPct !== null ? cfg.payoutPct : Math.round((cfg.multiplier - 1) * 100);
  const payoutPct = betPayoutPctFor(basePct, dayNumber);

  debit(userId, s, {
    reason: 'Ставка на исход матча',
    sourceType: 'bet',
    sourceId: match.matchId,
  });

  const info = db.prepare(`
    INSERT INTO match_bets (match_id, room_id, user_id, prediction, stake, day_number, payout_pct, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(match.matchId, roomId, userId, prediction === 'mafia' ? 'mafia' : 'town', s, dayNumber, payoutPct, now());

  return mapBet(db.prepare('SELECT * FROM match_bets WHERE id = ?').get(Number(info.lastInsertRowid)));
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
 * Расчёт ставок по завершении матча. winner: 'town' | 'mafia' | null
 * Процент выигрыша берётся тот, что был зафиксирован при сделании ставки
 * (чем раньше ставка — тем выше процент).
 */
export function settleBets(
  matchId: number,
  roomId: number | null,
  winner: 'town' | 'mafia' | null,
): Array<BetRow & { nickname: string; prize: number }> {
  if (winner === null) return [];
  const bets = listBets(matchId).filter(b => !b.settled);
  const out: Array<BetRow & { nickname: string; prize: number }> = [];

  for (const b of bets) {
    const won = b.prediction === winner;
    const prize = won ? Math.round(b.stake * (1 + (b.payoutPct || 100) / 100)) : 0;
    if (won && prize > 0) {
      try {
        credit(b.userId, prize, {
          reason: `Выигрыш ставки (альмасты/аул: ${winner}, ночь ${b.dayNumber})`,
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
