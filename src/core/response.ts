import { toAppError } from './errors';

export interface CORSHeaderMap {
  'Access-Control-Allow-Origin': string;
  'Access-Control-Allow-Methods': string;
  'Access-Control-Allow-Headers': string;
  'Access-Control-Expose-Headers': string;
}

export const CORS_HEADERS: CORSHeaderMap = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept, Authorization, Range, If-Range',
  'Access-Control-Expose-Headers':
    'Content-Range, Accept-Ranges, Content-Length, Content-Type, X-Cache, X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset, Retry-After'
};

export type ResponseMeta = Record<string, unknown>;

export function jsonResponse(
  payload: unknown,
  status = 200,
  headers: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      ...headers
    }
  });
}

export interface SuccessResponseOptions {
  data: unknown;
  meta?: ResponseMeta;
  legacy?: Record<string, unknown>;
  status?: number;
  headers?: Record<string, string>;
}

export function successResponse(options: SuccessResponseOptions): Response {
  const meta = { ...(options.meta ?? {}) };
  const source = typeof meta.provider === 'string' ? meta.provider : null;

  const body = {
    ok: true,
    status: true,
    source,
    ...(options.legacy ?? {}),
    data: options.data,
    error: null,
    meta
  };

  return jsonResponse(body, options.status ?? 200, {
    'Cache-Control': 'no-store',
    ...(options.headers ?? {})
  });
}

export interface ErrorResponseOptions {
  meta?: ResponseMeta;
  headers?: Record<string, string>;
}

export function errorResponse(error: unknown, options: ErrorResponseOptions = {}): Response {
  const appError = toAppError(error);
  const meta: Record<string, unknown> = {
    ...(options.meta ?? {}),
    timestamp: new Date().toISOString()
  };
  const source = typeof meta.provider === 'string' ? meta.provider : null;

  const body = {
    ok: false,
    status: false,
    source,
    data: null,
    error: {
      code: appError.code,
      message: appError.message,
      ...(appError.details ? { details: appError.details } : {})
    },
    meta
  };

  return jsonResponse(body, appError.status, {
    'Cache-Control': 'no-store',
    ...(options.headers ?? {})
  });
}

export function applyCorsHeaders(headers: HeadersInit = {}): Headers {
  const result = new Headers(headers);
  for (const [key, value] of Object.entries(CORS_HEADERS)) {
    result.set(key, value);
  }
  return result;
}

/** Pastikan response apa pun (termasuk error) selalu membawa header CORS lengkap. */
export function withCorsHeaders(response: Response): Response {
  const headers = applyCorsHeaders(response.headers);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}
