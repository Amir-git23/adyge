import type { ErrorCode } from '../../../shared/src/index.ts';

export class AppError extends Error {
  code: ErrorCode | string;
  status: number;
  details?: Record<string, any>;
  constructor(code: ErrorCode | string, message: string, status = 400, details?: Record<string, any>) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export const HttpStatus = {
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  LOCKED_LOGIN: 423,
  BLOCKED_ACCOUNT: 403,
  PIN_CHANGE_REQUIRED: 428,
  ROOM_NOT_FOUND: 404,
  ROOM_FULL: 409,
  ROOM_STATUS_INVALID: 409,
  CONFLICT: 409,
  VALIDATION: 422,
} as const;