// ==== Контракт игрового модуля (раздел 8.1 ТЗ) ====

export interface PlayerInfo {
  userId: number;
  nickname: string;
  avatarItemId?: number | null;
  isModerator?: boolean;
  moderatorMode?: 'player_mod' | 'observer_mod' | 'host' | null;
}

export interface GameEvent {
  type: string;      // напр. 'move', 'win', 'info'
  data: any;
}

export interface MatchResult {
  userId: number;
  place: number;      // 1 = победитель
  score?: number;
  stats?: Record<string, any>;
  /** Ничья: обоим участникам place = 1 и draw = true (например, в шахматах) */
  draw?: boolean;
}

/** Очки и поведение модуля в турнире (опционально) */
export interface GameTournamentRules {
  winPoints: number;
  drawPoints: number;
  lossPoints: number;
  /** Ничья в сетке на вылет → тай-брейк на том же столе (новая комната с tiebreak: true) */
  tiebreakRematch?: boolean;
  /** У партии есть стороны (белые/чёрные) — турнир чередует их между турами */
  sides?: boolean;
}

export interface GameModule {
  id: string;
  name: string;
  version: string;
  minPlayers: number;
  maxPlayers: number;

  /** Проверка перед стартом: вернуть текст ошибки или null (например, «нужно чётное число игроков») */
  validateStart?(players: PlayerInfo[], options: Record<string, any>): string | null;
  /** сколько всего участников матч получит при таком числе игроков (игроки + боты модуля) — по нему проверяется минимум */
  participants?(humans: number, options: Record<string, any>): number;
  createState(players: PlayerInfo[], options: Record<string, any>): any;
  onAction(state: any, playerId: number, action: string, data: any): { state: any; events: GameEvent[] };
  onTick?(state: any, now: number): { state: any; events: GameEvent[] };
  /** Реальное время: сервер тикает модуль tickHz раз в секунду и рассылает состояние всем */
  realtime?: { tickHz: number; inputHz: number };
  /** Ключ провайдера гаража: createState получит options.__loadouts (userId → загрузка) и options.__catalog */
  loadouts?: string;
  /** Быстрый вход игрока (джойстик): только сохранить намерение, без мгновенной рассылки */
  onInput?(state: any, playerId: number, input: unknown, now: number): { state: any; events: GameEvent[] };
  getPublicView(state: any): any;
  getPrivateView(state: any, playerId: number): any;
  isFinished(state: any): boolean;
  getResults(state: any): MatchResult[];
  /** Контекст матча для триггерных достижений (опционально, по модулю игры) */
  getMatchContext?(state: any): any;

  settingsSchema?: Record<string, any>;
  /** Правила подсчёта очков в турнире; без них — 3/2/1/0 по месту */
  tournament?: GameTournamentRules;
}

// ==== Ставки наблюдателей: ночной алгоритм процентов ====
// Чем раньше сделана ставка — тем выше процент выигрыша.
// Процент задаётся ведущим в лобби (betsPayoutPct) и является МАКСИМУМОМ
// (ночь/день 1). С каждой ночью процент уменьшается, в концовке — дополнительно.

/** Множитель процента по дню матча: день 1 = максимум, дальше — меньше */
export const BET_NIGHT_FACTORS: Array<{ day: number; factor: number }> = [
  { day: 1, factor: 1.0 },
  { day: 2, factor: 0.8 },
  { day: 3, factor: 0.6 },
  { day: 4, factor: 0.45 },
];

/** Дополнительный срез в концовке: чем меньше живых, тем предсказуемее исход */
export function betEndgameFactor(aliveCount: number): number {
  if (aliveCount <= 3) return 0.55;
  if (aliveCount <= 4) return 0.75;
  return 1.0;
}

/**
 * Эффективный процент выигрыша ставки, сделанной в день `dayNumber`
 * при `aliveCount` живых игроков. Базовый процент задаёт ведущий лобби.
 * Минимум — 10%, чтобы процент никогда не обнулялся.
 */
export function betPctByNight(basePct: number, dayNumber: number, aliveCount: number): number {
  const base = Math.max(0, Number(basePct) || 0);
  const day = Math.max(1, Math.round(Number(dayNumber) || 1));
  let factor = 1;
  for (const f of BET_NIGHT_FACTORS) {
    if (day >= f.day) factor = f.factor;
  }
  const pct = base * factor * betEndgameFactor(aliveCount);
  return Math.max(10, Math.round(pct * 100) / 100);
}

// ==== Общие типы ====

export type UserStatus = 'active' | 'blocked' | 'archived';
export type RoomStatus = 'lobby' | 'playing' | 'finished' | 'closed';
export type AuthMode = 'lan_pin' | 'strict';

export interface SessionUser {
  userId: number;
  nickname: string;
  roles: string[];
  status: UserStatus;
  mustChangePin: boolean;
}

export interface ApiError {
  error: {
    code: string;
    message: string;
    details?: Record<string, any>;
  };
}

export const ERROR_CODES = {
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  LOCKED_LOGIN: 'LOCKED_LOGIN',
  BLOCKED_ACCOUNT: 'BLOCKED_ACCOUNT',
  PIN_CHANGE_REQUIRED: 'PIN_CHANGE_REQUIRED',
  INSUFFICIENT_FUNDS: 'INSUFFICIENT_FUNDS',
  ITEM_NOT_FOUND: 'ITEM_NOT_FOUND',
  NO_KEY: 'NO_KEY',
  CASE_LIMIT: 'CASE_LIMIT',
  PROMO_INVALID: 'PROMO_INVALID',
  ROOM_FULL: 'ROOM_FULL',
  ROOM_NOT_FOUND: 'ROOM_NOT_FOUND',
  ROOM_STATUS_INVALID: 'ROOM_STATUS_INVALID',
  CONFIRMATION_REQUIRED: 'CONFIRMATION_REQUIRED',
  CONFIRMATION_EXPIRED: 'CONFIRMATION_EXPIRED',
  VALIDATION: 'VALIDATION',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  INTERNAL: 'INTERNAL',
} as const;

export type ErrorCode = typeof ERROR_CODES[keyof typeof ERROR_CODES];