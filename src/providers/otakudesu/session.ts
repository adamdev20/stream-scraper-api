import type { Env } from '../../config/env';
import { isAllowedUrl } from '../../config/allowlist';
import { buildCookieHeader, mergeCookiesFromHeaders } from '../../core/cookies';
import { base64ToUtf8, extractIframeSrc } from '../../core/encoding';
import {
  BadRequestError,
  NonceError,
  ParseError,
  UpstreamBlockedError,
  toAppError
} from '../../core/errors';
import { HTML_ACCEPT, transportText } from '../../core/transport';
import {
  DEFAULT_NONCE_ACTION,
  getOtakudesuConfig,
  OTAKUDESU_SESSION_SKEW_MS,
  OTAKUDESU_SESSION_TTL_MS
} from './config';
import { extractAjaxActions, parseDocumentHtml } from './parsers';

export const sessionCookieJar = new Map<string, Map<string, string>>();

function getCookieJar(origin: string): Map<string, string> {
  let jar = sessionCookieJar.get(origin);
  if (!jar) {
    jar = new Map<string, string>();
    sessionCookieJar.set(origin, jar);
  }
  return jar;
}

export function getActiveOrigin(referer: string | undefined, baseUrl: string): string {
  try {
    if (referer && referer.startsWith('http')) {
      return new URL(referer).origin;
    }
  } catch {
    // fallback ke baseUrl
  }
  return baseUrl;
}

export function resolveReferer(referer: string | undefined, baseUrl: string): string {
  try {
    return referer && referer.startsWith('http')
      ? referer
      : new URL(referer || '/', baseUrl).toString();
  } catch {
    return `${baseUrl}/`;
  }
}

export interface FetchHtmlOptions {
  referer?: string;
  stripHeavyTags?: boolean;
}

export async function fetchOtakudesuHtml(
  env: Env,
  pathname: string,
  options: FetchHtmlOptions = {}
): Promise<{ html: string; finalUrl: string }> {
  const { baseUrl } = getOtakudesuConfig(env);
  let url: URL;
  try {
    url = pathname.startsWith('http') ? new URL(pathname) : new URL(pathname, baseUrl);
  } catch {
    throw new BadRequestError('URL halaman Otakudesu tidak valid', 'INVALID_URL');
  }

  const referer = options.referer ? resolveReferer(options.referer, baseUrl) : baseUrl;
  let result;
  try {
    result = await transportText(url.toString(), {
      env,
      referer,
      accept: HTML_ACCEPT,
      dest: 'document',
      mode: 'navigate'
    });
  } catch (error) {
    throw toAppError(error);
  }

  mergeCookiesFromHeaders(getCookieJar(url.origin), result.headers);

  let html = result.text;
  if (!html.trim()) {
    throw new ParseError('Konten halaman Otakudesu kosong', { url: url.toString() });
  }

  if (options.stripHeavyTags) {
    html = html
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '');
  }

  return {
    html,
    finalUrl: result.url || url.toString()
  };
}

export async function postOtakudesuAdminAjax(
  env: Env,
  origin: string,
  referer: string,
  body: string | URLSearchParams,
  options: { errorMessage?: string; errorDetails?: Record<string, unknown> } = {}
): Promise<{ json: Record<string, unknown>; headers: Headers }> {
  const { baseUrl } = getOtakudesuConfig(env);
  const activeOrigin = getActiveOrigin(origin || referer, baseUrl);
  const fullReferer = resolveReferer(referer, activeOrigin);
  const ajaxUrl = new URL('/wp-admin/admin-ajax.php', activeOrigin).toString();
  const jar = getCookieJar(activeOrigin);
  const cookie = buildCookieHeader(jar);

  const headers: Record<string, string> = {
    'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
    'X-Requested-With': 'XMLHttpRequest',
    Accept: 'application/json, text/javascript, */*; q=0.01',
    Origin: activeOrigin,
    Referer: fullReferer
  };
  if (cookie) headers.Cookie = cookie;

  let result;
  try {
    result = await transportText(ajaxUrl, {
      env,
      method: 'POST',
      headers,
      body,
      referer: fullReferer,
      accept: 'application/json, text/javascript, */*; q=0.01',
      dest: 'empty',
      mode: 'cors',
      site: 'same-origin'
    });
  } catch (error) {
    if (error instanceof UpstreamBlockedError) throw error;
    const appError = toAppError(error);
    throw new NonceError(options.errorMessage || 'Gagal menghubungi admin-ajax.php Otakudesu', {
      ...(options.errorDetails ?? {}),
      cause: appError.code
    });
  }

  mergeCookiesFromHeaders(jar, result.headers);

  try {
    const parsed = JSON.parse(result.text) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { json: parsed as Record<string, unknown>, headers: result.headers };
    }
    throw new Error('Respons bukan object JSON');
  } catch (error) {
    throw new NonceError(options.errorMessage || 'Respons admin-ajax.php Otakudesu tidak valid', {
      ...(options.errorDetails ?? {}),
      cause: error instanceof Error ? error.message : String(error)
    });
  }
}

export interface OtakudesuSession {
  nonce: string;
  nonceAction: string;
  videoAction: string;
  expiresAt: number;
}

const sessionCache = new Map<string, OtakudesuSession>();

export function invalidateOtakudesuSession(origin: string): void {
  sessionCache.delete(origin);
}

export interface EnsureSessionOptions {
  env: Env;
  origin: string;
  referer: string;
  nonceAction: string;
  videoAction?: string;
  forceRefresh?: boolean;
}

export async function ensureOtakudesuSession(
  options: EnsureSessionOptions
): Promise<OtakudesuSession> {
  const { env, origin, referer, nonceAction } = options;
  const cached = sessionCache.get(origin);
  const now = Date.now();

  if (
    !options.forceRefresh &&
    cached &&
    cached.nonce &&
    cached.nonceAction === nonceAction &&
    cached.expiresAt > now + OTAKUDESU_SESSION_SKEW_MS
  ) {
    if (!cached.videoAction && options.videoAction) {
      cached.videoAction = options.videoAction;
    }
    return cached;
  }

  const body = new URLSearchParams({ action: nonceAction }).toString();
  let response: { json: Record<string, unknown>; headers: Headers };
  try {
    response = await postOtakudesuAdminAjax(env, origin, referer, body, {
      errorMessage: 'Gagal mengambil nonce player Otakudesu',
      errorDetails: { nonceAction }
    });
  } catch (error) {
    if (error instanceof UpstreamBlockedError) throw error;
    const appError = toAppError(error);
    if (appError.code === 'NONCE_FAILED') throw appError;
    throw new NonceError('Gagal mengambil nonce player Otakudesu', {
      nonceAction,
      cause: appError.code
    });
  }

  const data = response.json.data;
  const nonce = typeof data === 'string' ? data.trim() : '';
  if (!nonce) {
    throw new NonceError('Nonce player Otakudesu kosong atau tidak valid', { nonceAction });
  }

  const next: OtakudesuSession = {
    nonce,
    nonceAction,
    videoAction: options.videoAction || cached?.videoAction || '',
    expiresAt: Date.now() + OTAKUDESU_SESSION_TTL_MS
  };
  sessionCache.set(origin, next);
  return next;
}

export interface SafeServerPayload {
  referer: string;
  id?: string;
  i?: string;
  q?: string;
  nonce?: string;
  action?: string;
  nonceAction?: string;
}

export function decodeAndValidateServerId(env: Env, serverId: string): SafeServerPayload {
  const { baseUrl, hostname: baseHostname } = getOtakudesuConfig(env);

  let serverIdObj: unknown;
  try {
    serverIdObj = JSON.parse(base64ToUtf8(serverId)) as unknown;
  } catch {
    throw new BadRequestError('Parameter id/serverId tidak valid', 'INVALID_SERVER_ID');
  }

  if (!serverIdObj || typeof serverIdObj !== 'object' || Array.isArray(serverIdObj)) {
    throw new BadRequestError('Payload serverId tidak valid', 'INVALID_SERVER_ID');
  }

  const record = serverIdObj as Record<string, unknown>;
  let referer: URL;
  try {
    referer = new URL(typeof record.referer === 'string' ? record.referer : baseUrl, baseUrl);
  } catch {
    throw new BadRequestError('Parameter id/serverId tidak valid', 'INVALID_SERVER_ID');
  }

  const allowedExtraHosts = [baseHostname, new URL(baseUrl).hostname];
  if (referer.protocol !== 'https:' || !isAllowedUrl(referer, env, { extraHosts: allowedExtraHosts })) {
    throw new BadRequestError('Sumber pada serverId tidak diizinkan', 'INVALID_SERVER_ID');
  }

  const clean: SafeServerPayload & Record<string, string> = { referer: referer.toString() };
  const allowedKeys = ['id', 'i', 'q', 'nonce', 'action', 'nonceAction'] as const;
  for (const key of allowedKeys) {
    const value = record[key];
    if (typeof value === 'string' || typeof value === 'number') {
      clean[key] = String(value);
    }
  }

  return clean;
}

export async function resolveOtakudesuServerUrl(env: Env, serverId: string): Promise<string> {
  const payload = decodeAndValidateServerId(env, serverId);
  let referer = payload.referer;
  let nonceAction = payload.nonceAction || '';
  let videoAction = payload.action || '';

  if (!payload.nonce || !payload.action || !nonceAction) {
    try {
      const { html, finalUrl } = await fetchOtakudesuHtml(env, referer, {
        referer: getOtakudesuConfig(env).baseUrl
      });
      referer = finalUrl;
      const extracted = extractAjaxActions(parseDocumentHtml(html));
      videoAction = videoAction || extracted.videoAction;
      nonceAction = nonceAction || extracted.nonceAction;
    } catch (error) {
      if (error instanceof UpstreamBlockedError) throw error;
      nonceAction = nonceAction || DEFAULT_NONCE_ACTION;
    }
  }

  const origin = getActiveOrigin(referer, getOtakudesuConfig(env).baseUrl);

  const tryResolve = async (forceRefresh: boolean): Promise<string> => {
    const session = await ensureOtakudesuSession({
      env,
      origin,
      referer,
      nonceAction,
      videoAction,
      forceRefresh
    });
    const action = payload.action || session.videoAction || videoAction;
    if (!action) {
      throw new NonceError('Action video server Otakudesu tidak ditemukan');
    }

    const params = new URLSearchParams();
    for (const key of ['id', 'i', 'q'] as const) {
      const value = payload[key];
      if (value !== undefined) params.set(key, value);
    }
    params.set('nonce', session.nonce);
    params.set('action', action);
    params.set('nonceAction', session.nonceAction);

    const serverResponse = await postOtakudesuAdminAjax(
      env,
      origin,
      referer,
      params.toString(),
      {
        errorMessage: 'Gagal mengambil URL server video Otakudesu',
        errorDetails: { action }
      }
    );

    const encodedData = serverResponse.json.data;
    if (typeof encodedData !== 'string' || !encodedData.trim()) {
      throw new ParseError('Respons server video Otakudesu tidak berisi data');
    }

    let decodedHtml: string;
    try {
      decodedHtml = base64ToUtf8(encodedData);
    } catch (error) {
      throw new ParseError('Respons server video Otakudesu tidak dapat didekode', {
        cause: error instanceof Error ? error.message : String(error)
      });
    }

    const embedUrl = extractIframeSrc(decodedHtml);
    if (!embedUrl) {
      throw new ParseError('Iframe server video Otakudesu tidak ditemukan');
    }
    return embedUrl;
  };

  try {
    return await tryResolve(false);
  } catch (error) {
    if (error instanceof UpstreamBlockedError) throw error;
    // Auto-refresh nonce/cookie sekali jika sesi lama gagal dipakai.
    try {
      invalidateOtakudesuSession(origin);
      return await tryResolve(true);
    } catch (retryError) {
      throw toAppError(retryError);
    }
  }
}

export function clearOtakudesuSession(origin?: string): void {
  if (origin) {
    sessionCache.delete(origin);
    sessionCookieJar.delete(origin);
    return;
  }
  sessionCache.clear();
  sessionCookieJar.clear();
}
