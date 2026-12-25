export interface AppErrorOptions {
  status?: number;
  details?: Record<string, unknown>;
  cause?: unknown;
}

export class AppError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: Record<string, unknown>;

  constructor(code: string, message: string, options: AppErrorOptions = {}) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.status = options.status ?? 500;
    this.details = options.details;
    if (options.cause !== undefined) {
      this.cause = options.cause;
    }
  }
}

export class ValidationError extends AppError {
  constructor(message = 'Parameter permintaan tidak valid', details?: Record<string, unknown>) {
    super('VALIDATION_ERROR', message, { status: 400, details });
  }
}

export class BadRequestError extends AppError {
  constructor(message: string, code = 'BAD_REQUEST', details?: Record<string, unknown>) {
    super(code, message, { status: 400, details });
  }
}

export class NotFoundError extends AppError {
  constructor(message: string, code = 'NOT_FOUND', details?: Record<string, unknown>) {
    super(code, message, { status: 404, details });
  }
}

export class ForbiddenHostError extends AppError {
  constructor(message: string, details?: Record<string, unknown>) {
    super('FORBIDDEN_HOST', message, { status: 403, details });
  }
}

export class ParseError extends AppError {
  constructor(message: string, details?: Record<string, unknown>) {
    super('PARSE_FAILED', message, { status: 502, details });
  }
}

export class NonceError extends AppError {
  constructor(message: string, details?: Record<string, unknown>) {
    super('NONCE_FAILED', message, { status: 502, details });
  }
}

export interface UpstreamBlockedOptions {
  upstreamStatus?: number;
  reason?: string;
  url?: string;
  viaProxy?: boolean;
  cause?: unknown;
}

export class UpstreamBlockedError extends AppError {
  constructor(message: string, options: UpstreamBlockedOptions = {}) {
    const details: Record<string, unknown> = {};
    if (options.upstreamStatus !== undefined) details.upstreamStatus = options.upstreamStatus;
    if (options.reason !== undefined) details.reason = options.reason;
    if (options.url !== undefined) details.url = options.url;
    if (options.viaProxy !== undefined) details.viaProxy = options.viaProxy;
    super('UPSTREAM_BLOCKED', message, { status: 502, details, cause: options.cause });
  }
}

export class UpstreamTimeoutError extends AppError {
  constructor(message = 'Upstream tidak merespons dalam batas waktu', details?: Record<string, unknown>) {
    super('UPSTREAM_TIMEOUT', message, { status: 504, details });
  }
}

export class UpstreamRateLimitedError extends AppError {
  constructor(message = 'Upstream membatasi laju permintaan (HTTP 429)', details?: Record<string, unknown>) {
    super('UPSTREAM_RATE_LIMITED', message, { status: 503, details });
  }
}

export class RateLimitedError extends AppError {
  constructor(
    message = 'Terlalu banyak permintaan. Coba lagi setelah beberapa saat.',
    details?: Record<string, unknown>
  ) {
    super('RATE_LIMITED', message, { status: 429, details });
  }
}

export class UpstreamHttpError extends AppError {
  constructor(upstreamStatus: number, url?: string) {
    const isNotFound = upstreamStatus === 404;
    super(
      isNotFound ? 'UPSTREAM_NOT_FOUND' : 'UPSTREAM_ERROR',
      isNotFound
        ? 'Sumber tidak ditemukan (HTTP 404)'
        : `Upstream mengembalikan HTTP ${upstreamStatus}`,
      {
        status: isNotFound ? 404 : 502,
        details: {
          upstreamStatus,
          ...(url ? { url } : {})
        }
      }
    );
  }
}

export class UpstreamError extends AppError {
  constructor(message: string, details?: Record<string, unknown>) {
    super('UPSTREAM_ERROR', message, { status: 502, details });
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}

export function toAppError(error: unknown): AppError {
  if (isAppError(error)) return error;

  const maybeStatus =
    typeof error === 'object' && error !== null && 'status' in error
      ? Number((error as { status?: unknown }).status)
      : NaN;

  if (Number.isInteger(maybeStatus) && maybeStatus >= 400 && maybeStatus < 600) {
    return new AppError('REQUEST_ERROR', (error as Error)?.message || 'Permintaan gagal', {
      status: maybeStatus,
      cause: error
    });
  }

  return new AppError('INTERNAL_ERROR', 'Terjadi kesalahan internal pada server', {
    status: 500,
    cause: error
  });
}
