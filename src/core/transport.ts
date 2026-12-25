import type { Env } from '../config/env';
import { detectChallenge } from './challenge';
import {
  AppError,
  UpstreamBlockedError,
  UpstreamError,
  UpstreamHttpError,
  UpstreamRateLimitedError,
  UpstreamTimeoutError
} from './errors';

export const DEFAULT_TIMEOUT_MS = 9000;
export const DEFAULT_MAX_ATTEMPTS = 3;
const RETRY_BASE_DELAY_MS = 300;
const RETRY_MAX_DELAY_MS = 2500;
const MAX_RETRY_AFTER_MS = 5000;

export const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36 Edg/136.0.0.0';

export const HTML_ACCEPT =
  'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8';

export const BROWSER_ACCEPT_LANGUAGE = 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7';

export interface TransportBaseOptions {
  env: Env;
  method?: string;
  headers?: Record<string, string>;
  body?: string | URLSearchParams | null;
  referer?: string;
  timeoutMs?: number;
  maxAttempts?: number;
  retryBaseDelayMs?: number;
  redirect?: 'follow' | 'manual' | 'error';
  accept?: string;
  userAgent?: string;
  dest?: string;
  mode?: string;
  site?: string;
  /** Jangan fallback ke UPSTREAM_PROXY_URL walau terdeteksi blokir. */
  skipProxyFallback?: boolean;
}

export interface TransportTextResult {
  ok: true;
  status: number;
  headers: Headers;
  url: string;
  text: string;
  viaProxy: boolean;
  attempts: number;
}

export interface TransportStreamResult {
  ok: true;
  status: number;
  headers: Headers;
  url: string;
  response: Response;
  viaProxy: boolean;
  attempts: number;
}

class RetryableStatusError extends Error {
  readonly upstreamStatus: number;
  readonly retryAfterMs: number | null;

  constructor(upstreamStatus: number, retryAfterMs: number | null) {
    super(`Retryable upstream status ${upstreamStatus}`);
    this.name = 'RetryableStatusError';
    this.upstreamStatus = upstreamStatus;
    this.retryAfterMs = retryAfterMs;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isAbortError(error: unknown): boolean {
  if (error instanceof Error && error.name === 'AbortError') return true;
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name?: unknown }).name === 'AbortError'
  );
}

function parseRetryAfter(headers: Headers): number | null {
  const raw = headers.get('retry-after');
  if (!raw) return null;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(MAX_RETRY_AFTER_MS, Math.round(seconds * 1000));
  }
  const date = Date.parse(raw);
  if (!Number.isNaN(date)) {
    return Math.min(MAX_RETRY_AFTER_MS, Math.max(0, date - Date.now()));
  }
  return null;
}

function computeBackoffDelay(attempt: number, retryAfterMs: number | null, baseDelayMs: number): number {
  if (retryAfterMs !== null) return retryAfterMs;
  return Math.min(RETRY_MAX_DELAY_MS, baseDelayMs * 2 ** Math.max(0, attempt - 1));
}

function buildBrowserHeaders(targetUrl: URL, options: TransportBaseOptions): Headers {
  const headers = new Headers();
  const dest = options.dest ?? 'document';
  const mode = options.mode ?? (dest === 'document' ? 'navigate' : 'cors');

  headers.set('User-Agent', options.userAgent ?? BROWSER_USER_AGENT);
  headers.set('Accept', options.accept ?? HTML_ACCEPT);
  headers.set('Accept-Language', BROWSER_ACCEPT_LANGUAGE);

  let refererUrl: URL | null = null;
  const rawReferer = options.referer ?? options.headers?.Referer ?? options.headers?.referer;
  if (rawReferer) {
    try {
      refererUrl = new URL(rawReferer, targetUrl);
      headers.set('Referer', refererUrl.toString());
    } catch {
      // Abaikan referer yang tidak valid; tetap gunakan header browser standar.
    }
  }

  let site = options.site;
  if (!site) {
    if (!refererUrl) site = 'none';
    else if (refererUrl.origin === targetUrl.origin) site = 'same-origin';
    else if (refererUrl.hostname === targetUrl.hostname) site = 'same-site';
    else site = 'cross-site';
  }

  headers.set('Sec-Fetch-Site', site);
  headers.set('Sec-Fetch-Mode', mode);
  headers.set('Sec-Fetch-Dest', dest);
  if (mode === 'navigate' || dest === 'document') {
    headers.set('Sec-Fetch-User', '?1');
  }
  if (!dest || dest === 'document' || dest === 'iframe') {
    headers.set('Upgrade-Insecure-Requests', '1');
  }

  // Header tambahan (mis. X-Requested-With, Origin, Content-Type, Cookie) menimpa default.
  if (options.headers) {
    for (const [key, value] of Object.entries(options.headers)) {
      headers.set(key, value);
    }
  }

  return headers;
}

async function cancelResponseBody(response: Response): Promise<void> {
  if (!response.body) return;
  try {
    await response.body.cancel();
  } catch {
    // Abaikan kegagalan pembatalan body.
  }
}

interface FetchOnceResult {
  response: Response;
  finalUrl: string;
  text?: string;
}

async function fetchOnce(
  url: string,
  options: TransportBaseOptions,
  headers: Headers,
  timeoutMs: number,
  stream: boolean
): Promise<FetchOnceResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const method = (options.method ?? 'GET').toUpperCase();

  try {
    const response = await fetch(url, {
      method,
      headers,
      body: method === 'GET' || method === 'HEAD' ? undefined : (options.body ?? undefined),
      redirect: options.redirect ?? 'follow',
      signal: controller.signal
    });

    if (stream) {
      clearTimeout(timer);
      return { response, finalUrl: response.url || url };
    }

    const text = await response.text();
    clearTimeout(timer);
    return { response, finalUrl: response.url || url, text };
  } catch (error) {
    clearTimeout(timer);
    throw error;
  }
}

async function executeAttempts(
  targetUrl: string,
  options: TransportBaseOptions,
  headers: Headers,
  viaProxy: boolean,
  stream: boolean
): Promise<TransportTextResult | TransportStreamResult> {
  const maxAttempts = Math.max(1, options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const baseDelayMs = options.retryBaseDelayMs ?? RETRY_BASE_DELAY_MS;

  let lastNetworkError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const { response, finalUrl, text } = await fetchOnce(
        targetUrl,
        options,
        headers,
        timeoutMs,
        stream
      );

      const verdict = detectChallenge(response.status, response.headers, stream ? undefined : text);
      if (verdict.blocked) {
        if (stream) await cancelResponseBody(response);
        throw new UpstreamBlockedError('Upstream memblokir permintaan (challenge terdeteksi)', {
          upstreamStatus: response.status,
          reason: verdict.reason,
          url: targetUrl,
          viaProxy
        });
      }

      const isManualRedirect =
        options.redirect === 'manual' && response.status >= 300 && response.status < 400;

      if (
        !isManualRedirect &&
        (response.status === 429 || response.status >= 500)
      ) {
        if (stream) await cancelResponseBody(response);
        throw new RetryableStatusError(response.status, parseRetryAfter(response.headers));
      }

      if (!isManualRedirect && !response.ok) {
        if (stream) await cancelResponseBody(response);
        throw new UpstreamHttpError(response.status, targetUrl);
      }

      if (stream) {
        return {
          ok: true,
          status: response.status,
          headers: response.headers,
          url: finalUrl,
          response,
          viaProxy,
          attempts: attempt
        };
      }

      return {
        ok: true,
        status: response.status,
        headers: response.headers,
        url: finalUrl,
        text: text ?? '',
        viaProxy,
        attempts: attempt
      };
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }

      if (error instanceof RetryableStatusError) {
        if (attempt >= maxAttempts) {
          if (error.upstreamStatus === 429) {
            throw new UpstreamRateLimitedError('Upstream membatasi laju permintaan (HTTP 429)', {
              upstreamStatus: error.upstreamStatus,
              attempts: attempt,
              url: targetUrl
            });
          }
          throw new UpstreamError(`Upstream mengembalikan HTTP ${error.upstreamStatus}`, {
            upstreamStatus: error.upstreamStatus,
            attempts: attempt,
            url: targetUrl
          });
        }
        const delay = computeBackoffDelay(attempt, error.retryAfterMs, baseDelayMs);
        if (delay > 0) await sleep(delay);
        continue;
      }

      lastNetworkError = error;
      if (attempt >= maxAttempts) {
        if (isAbortError(error)) {
          throw new UpstreamTimeoutError(
            `Upstream tidak merespons dalam ${Math.round(timeoutMs / 1000)} detik`,
            { url: targetUrl, attempts: attempt, viaProxy }
          );
        }
        throw new UpstreamError('Gagal terhubung ke upstream (error jaringan)', {
          url: targetUrl,
          attempts: attempt,
          viaProxy,
          cause: error instanceof Error ? error.message : String(error)
        });
      }

      const delay = computeBackoffDelay(attempt, null, baseDelayMs);
      if (delay > 0) await sleep(delay);
    }
  }

  throw new UpstreamError('Permintaan upstream gagal setelah beberapa percobaan', {
    url: targetUrl,
    viaProxy,
    cause: lastNetworkError instanceof Error ? lastNetworkError.message : String(lastNetworkError)
  });
}

function buildProxyRequest(
  targetUrl: string,
  headers: Headers,
  env: Env
): { url: string; headers: Headers } {
  const rawProxy = (env.UPSTREAM_PROXY_URL ?? '').trim();
  if (!rawProxy) {
    throw new UpstreamBlockedError('UPSTREAM_PROXY_URL tidak tersedia', { url: targetUrl });
  }

  let proxyUrl: string;
  try {
    if (rawProxy.includes('{url}')) {
      proxyUrl = rawProxy.replace(/\{url\}/g, encodeURIComponent(targetUrl));
    } else {
      const url = new URL(rawProxy);
      url.searchParams.set('url', targetUrl);
      proxyUrl = url.toString();
    }
  } catch (error) {
    throw new UpstreamBlockedError('UPSTREAM_PROXY_URL tidak valid', {
      url: targetUrl,
      cause: error instanceof Error ? error.message : String(error)
    });
  }

  const proxyHeaders = new Headers(headers);
  proxyHeaders.set('X-Target-Url', targetUrl);
  const token = (env.UPSTREAM_PROXY_TOKEN ?? '').trim();
  if (token) {
    proxyHeaders.set('Authorization', `Bearer ${token}`);
  }

  return { url: proxyUrl, headers: proxyHeaders };
}

function shouldFallbackToProxy(error: unknown): boolean {
  if (error instanceof UpstreamBlockedError) return true;
  if (error instanceof UpstreamTimeoutError) return true;
  if (error instanceof UpstreamError) {
    // Error jaringan/transport tidak memiliki upstreamStatus; error HTTP upstream tidak perlu fallback.
    return error.details?.upstreamStatus === undefined;
  }
  return false;
}

function hasUpstreamProxy(env: Env): boolean {
  return Boolean((env.UPSTREAM_PROXY_URL ?? '').trim());
}

function wrapProxyFallbackError(proxyError: unknown, originalError: unknown, targetUrl: string): AppError {
  if (!(proxyError instanceof AppError)) {
    return new UpstreamError('Upstream gagal dan fallback proxy juga gagal', {
      url: targetUrl,
      viaProxy: true,
      cause: proxyError instanceof Error ? proxyError.message : String(proxyError)
    });
  }

  if (proxyError instanceof UpstreamBlockedError) {
    return new UpstreamBlockedError('Upstream diblokir dan fallback proxy juga gagal', {
      upstreamStatus: proxyError.details?.upstreamStatus as number | undefined,
      url: targetUrl,
      viaProxy: true,
      cause: proxyError
    });
  }

  if (proxyError instanceof UpstreamTimeoutError) {
    return new UpstreamTimeoutError('Upstream timeout dan fallback proxy juga gagal merespons', {
      url: targetUrl,
      viaProxy: true,
      cause: proxyError,
      originalCode: originalError instanceof AppError ? originalError.code : undefined
    });
  }

  if (proxyError instanceof UpstreamError) {
    return new UpstreamError('Upstream gagal dan fallback proxy juga gagal', {
      url: targetUrl,
      viaProxy: true,
      cause: proxyError.details?.cause ?? proxyError.message,
      originalCode: originalError instanceof AppError ? originalError.code : undefined
    });
  }

  return proxyError;
}

async function executeTransport(
  input: string | URL,
  options: TransportBaseOptions,
  stream: boolean
): Promise<TransportTextResult | TransportStreamResult> {
  const targetUrl = input instanceof URL ? input.toString() : input;
  const target = new URL(targetUrl);
  const headers = buildBrowserHeaders(target, options);

  try {
    return await executeAttempts(targetUrl, options, headers, false, stream);
  } catch (error) {
    const canUseProxy =
      shouldFallbackToProxy(error) &&
      !options.skipProxyFallback &&
      hasUpstreamProxy(options.env);

    if (!canUseProxy) {
      throw error;
    }

    let proxy: { url: string; headers: Headers };
    try {
      proxy = buildProxyRequest(targetUrl, headers, options.env);
    } catch {
      // Konfigurasi proxy tidak valid: tetap kembalikan error upstream asli yang lebih jelas.
      throw error;
    }

    try {
      return await executeAttempts(
        proxy.url,
        { ...options, maxAttempts: Math.min(options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS, 2) },
        proxy.headers,
        true,
        stream
      );
    } catch (proxyError) {
      throw wrapProxyFallbackError(proxyError, error, targetUrl);
    }
  }
}

/** Satu-satunya pintu request teks/HTML/JSON keluar. */
export async function transportText(
  input: string | URL,
  options: TransportBaseOptions
): Promise<TransportTextResult> {
  return (await executeTransport(input, options, false)) as TransportTextResult;
}

/** Request streaming (dipakai proxy media) yang tetap melewati anti-blokir transport. */
export async function transportStream(
  input: string | URL,
  options: TransportBaseOptions
): Promise<TransportStreamResult> {
  return (await executeTransport(input, options, true)) as TransportStreamResult;
}
