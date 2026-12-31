import type { ErrorCode } from '@restora/shared-types';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: ErrorCode;
  public readonly details?: Record<string, unknown>;

  constructor(
    statusCode: number,
    code: ErrorCode,
    message: string,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export class ValidationError extends AppError {
  constructor(message = 'Validation failed', details?: Record<string, unknown>) {
    super(400, 'VALIDATION_ERROR', message, details);
  }
}

export class AuthenticationError extends AppError {
  constructor(
    code: 'UNAUTHORIZED' | 'TOKEN_EXPIRED' | 'INVALID_CREDENTIALS' = 'UNAUTHORIZED',
    message = 'Authentication required'
  ) {
    super(401, code, message);
  }
}

export class AccountLockedError extends AppError {
  constructor(message = 'Account is temporarily locked due to repeated failed attempts') {
    super(423, 'ACCOUNT_LOCKED', message);
  }
}

export class AuthorizationError extends AppError {
  constructor(
    code:
      | 'FORBIDDEN'
      | 'CONSOLIDATED_FINANCIALS_PROHIBITED'
      | 'FINANCIAL_ACCESS_GRANT_REQUIRED'
      | 'CROSS_BRANCH_WRITE_FORBIDDEN'
      | 'ORDER_CANCELLATION_FORBIDDEN' = 'FORBIDDEN',
    message = 'You do not have permission to perform this action',
    details?: Record<string, unknown>
  ) {
    super(403, code, message, details);
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Requested resource was not found') {
    super(404, 'RESOURCE_NOT_FOUND', message);
  }
}

export class ConflictError extends AppError {
  constructor(
    code: 'CONFLICT' | 'IDEMPOTENCY_CONFLICT' | 'INVALID_STATE_TRANSITION' = 'CONFLICT',
    message = 'Resource conflict',
    details?: Record<string, unknown>
  ) {
    super(409, code, message, details);
  }
}

export class RateLimitError extends AppError {
  constructor(message = 'Too many requests; please try again later') {
    super(429, 'RATE_LIMIT_EXCEEDED', message);
  }
}
