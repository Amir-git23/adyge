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
}

export interface GameModule {
  id: string;
  name: string;
  version: string;
  minPlayers: number;
  maxPlayers: number;

  createState(players: PlayerInfo[], options: Record<string, any>): any;
  onAction(state: any, playerId: number, action: string, data: any): { state: any; events: GameEvent[] };
  onTick?(state: any, now: number): { state: any; events: GameEvent[] };
  getPublicView(state: any): any;
  getPrivateView(state: any, playerId: number): any;
  isFinished(state: any): boolean;
  getResults(state: any): MatchResult[];
  /** Контекст матча для триггерных достижений (опционально, по модулю игры) */
  getMatchContext?(state: any): any;

  settingsSchema?: Record<string, any>;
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