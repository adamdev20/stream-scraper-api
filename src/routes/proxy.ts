import type { Context } from 'hono';
import { z } from 'zod';
import type { AppBindings } from '../app-env';
import { assertAllowedUrl } from '../config/allowlist';
import type { Env } from '../config/env';
import { getDonghiveBaseUrl, getOtakudesuBaseUrl, getOploverzBaseUrl } from '../config/env';
import { UpstreamBlockedError, UpstreamError, ValidationError } from '../core/errors';
import { applyCorsHeaders } from '../core/response';
import { HTML_ACCEPT, transportStream, type TransportStreamResult } from '../core/transport';

const IMAGE_ACCEPT = 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8';
const VIDEO_ACCEPT = 'video/webm,video/ogg,video/*;q=0.9,*/*;q=0.8';
const IMAGE_CACHE_CONTROL =
  'public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800';
const MAX_REDIRECTS = 5;

const proxyQuerySchema = z.object({
  url: z
    .string({ required_error: 'Parameter "url" wajib diisi' })
    .trim()
    .min(1, 'Parameter "url" wajib diisi')
    .url('Parameter "url" tidak valid'),
  referer: z.preprocess(
    (value) => (value === '' || value === undefined || value === null ? undefined : value),
    z.string().trim().url('Parameter "referer" tidak valid').optional()
  )
});

type TargetKind = 'image' | 'video' | 'document';

interface TargetInfo {
  kind: TargetKind;
  accept: string;
  dest: string;
  mode: string;
  cacheSeconds: number;
}

function classifyTarget(url: URL, forceImage = false): TargetInfo {
  const pathname = url.pathname.toLowerCase();
  if (forceImage || /\.(png|jpe?g|webp|gif|avif|svg|ico|bmp)$/.test(pathname)) {
    return { kind: 'image', accept: IMAGE_ACCEPT, dest: 'image', mode: 'no-cors', cacheSeconds: 86400 };
  }
  if (/\.(mp4|webm|mkv|m3u8|mpd|m4s|ts|m4v)$/.test(pathname)) {
    return { kind: 'video', accept: VIDEO_ACCEPT, dest: 'video', mode: 'no-cors', cacheSeconds: 3600 };
  }
  return { kind: 'document', accept: HTML_ACCEPT, dest: 'document', mode: 'navigate', cacheSeconds: 300 };
}

function getBaseOrigin(baseUrl: string): string {
  try {
    return new URL(baseUrl).origin;
  } catch {
    return baseUrl.replace(/\/+$/, '');
  }
}

function getBaseHostname(baseUrl: string): string {
  try {
    return new URL(baseUrl).hostname.toLowerCase();
  } catch {
    return '';
  }
}

function isSameOrSubdomain(hostname: string, rootHostname: string): boolean {
  if (!rootHostname) return false;
  return hostname === rootHostname || hostname.endsWith(`.${rootHostname}`);
}

const OTAKUDESU_EMBED_HOSTS = [
  'desustream.net',
  'desustream.com',
  'filedon.co',
  'abyssplayer.com',
  'abyss.to',
  'iamcdn.net',
  'acefile.co'
];
const DONGHIVE_EMBED_HOSTS = [
  'morencius.com',
  'myvidplay.com',
  'playmogo.com',
  'dailymotion.com',
  'dmcdn.net',
  'dm-event.net',
  'd.tube',
  'odysee.com',
  'odycdn.com',
  'doodstream.com',
  'doodcdn.io',
  'dood.video',
  'imgds.net',
  'sxlzbz.com',
  'antsyunboned.com',
  'cloudatacdn.com',
  'pixibay.cc'
];
const OPLOVERZ_EMBED_HOSTS = [
  'upbolt.to',
  'blogger.com',
  'vik1ngf1le.online',
  'oploverz.xin',
  'vikingfile.com'
];

function isHostInGroup(hostname: string, roots: readonly string[]): boolean {
  const host = hostname.toLowerCase();
  return roots.some((root) => isSameOrSubdomain(host, root));
}

function resolveRefererAndOrigin(
  target: URL,
  env: Env,
  explicitReferer?: string
): { referer: string; origin: string } {
  if (explicitReferer) {
    let origin = target.origin;
    try {
      origin = new URL(explicitReferer).origin;
    } catch {
      // Referer sudah divalidasi schema; fallback ke origin target.
    }
    return { referer: explicitReferer, origin };
  }

  const otakudesuBase = getOtakudesuBaseUrl(env);
  const donghiveBase = getDonghiveBaseUrl(env);
  const oploverzBase = getOploverzBaseUrl(env);
  const host = target.hostname.toLowerCase();
  const otakudesuHost = getBaseHostname(otakudesuBase);
  const donghiveHost = getBaseHostname(donghiveBase);
  const oploverzHost = getBaseHostname(oploverzBase);

  let origin = target.origin;
  if (isHostInGroup(host, OTAKUDESU_EMBED_HOSTS) || isSameOrSubdomain(host, otakudesuHost)) {
    origin = getBaseOrigin(otakudesuBase);
  } else if (isHostInGroup(host, DONGHIVE_EMBED_HOSTS) || isSameOrSubdomain(host, donghiveHost)) {
    origin = getBaseOrigin(donghiveBase);
  } else if (isHostInGroup(host, OPLOVERZ_EMBED_HOSTS) || isSameOrSubdomain(host, oploverzHost)) {
    origin = getBaseOrigin(oploverzBase);
  }

  return { referer: `${origin}/`, origin };
}

function getEdgeCache(): Cache | null {
  try {
    const storage = (globalThis as { caches?: CacheStorage }).caches;
    if (!storage || !storage.default) return null;
    return storage.default;
  } catch {
    return null;
  }
}

function buildImageCacheKey(target: URL, referer: string): Request {
  const key = new URL('https://anime-scraper-api.internal/cache/proxy/image');
  key.searchParams.set('url', target.toString());
  key.searchParams.set('referer', referer);
  return new Request(key.toString(), { method: 'GET' });
}

function getWaitUntil(c: Context<AppBindings>): ((promise: Promise<unknown>) => void) | undefined {
  try {
    const executionCtx = c.executionCtx;
    return (promise) => executionCtx.waitUntil(promise);
  } catch {
    return undefined;
  }
}

function buildCachedImageResponse(hit: Response): Response {
  const headers = applyCorsHeaders(hit.headers);
  headers.set('Cache-Control', IMAGE_CACHE_CONTROL);
  headers.set('X-Cache', 'HIT');
  headers.set('X-Content-Type-Options', 'nosniff');
  return new Response(hit.body, {
    status: hit.status || 200,
    headers
  });
}

async function cancelBody(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // Abaikan kegagalan cancel body.
  }
}

async function fetchUpstreamWithSafeRedirects(
  startUrl: URL,
  env: Env,
  options: {
    referer: string;
    accept: string;
    dest: string;
    mode: string;
    headers: Record<string, string>;
    maxAttempts?: number;
  }
): Promise<TransportStreamResult> {
  let currentUrl = startUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const result = await transportStream(currentUrl.toString(), {
      env,
      referer: options.referer,
      accept: options.accept,
      dest: options.dest,
      mode: options.mode,
      headers: options.headers,
      maxAttempts: options.maxAttempts,
      redirect: 'manual'
    });

    if (result.status >= 300 && result.status < 400) {
      const location = result.headers.get('location');
      await cancelBody(result.response);
      if (!location) {
        throw new UpstreamError('Redirect upstream tidak memiliki header Location', {
          url: currentUrl.toString(),
          upstreamStatus: result.status
        });
      }

      let nextUrl: URL;
      try {
        nextUrl = new URL(location, result.url || currentUrl.toString());
      } catch {
        throw new UpstreamError('Location redirect upstream tidak valid', {
          url: currentUrl.toString(),
          location
        });
      }

      // Validasi setiap hop agar redirect tidak pernah keluar dari allowlist/https.
      assertAllowedUrl(nextUrl, env);
      currentUrl = nextUrl;
      continue;
    }

    return result;
  }

  throw new UpstreamError('Terlalu banyak redirect dari upstream', {
    url: startUrl.toString(),
    maxRedirects: MAX_REDIRECTS
  });
}

function toProxyUrl(rawUrl: string, baseUrl: string, referer: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return rawUrl;
  if (trimmed.startsWith('/proxy?')) return rawUrl;
  if (/^(?:data|blob|javascript|about|mailto|tel|skd|file):/i.test(trimmed)) return rawUrl;

  let resolved: URL;
  try {
    resolved = new URL(trimmed, baseUrl);
  } catch {
    return rawUrl;
  }
  if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return rawUrl;

  const params = new URLSearchParams({
    url: resolved.toString(),
    referer
  });
  return `/proxy?${params.toString()}`;
}

function rewriteM3u8(content: string, baseUrl: string, referer: string): string {
  return content
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;

      if (trimmed.startsWith('#')) {
        return line.replace(/URI=(["'])(.*?)\1/gi, (match, quote: string, uri: string) => {
          const rewritten = toProxyUrl(uri, baseUrl, referer);
          return rewritten === uri ? match : `URI=${quote}${rewritten}${quote}`;
        });
      }

      const leading = line.match(/^\s*/)?.[0] ?? '';
      const trailing = line.match(/\s*$/)?.[0] ?? '';
      const rewritten = toProxyUrl(trimmed, baseUrl, referer);
      return rewritten === trimmed ? line : `${leading}${rewritten}${trailing}`;
    })
    .join('\n');
}

/**
 * Rewrite manifest DASH (.mpd) agar seluruh URL segmen/inisialisasi melewati
 * /proxy. URL relatif di-resolve terhadap <BaseURL> (jika ada) atau URL manifest,
 * lalu atribut XML ditulis ulang menjadi path /proxy absolut.
 */
function rewriteMpd(content: string, baseUrl: string, referer: string): string {
  let effectiveBase = baseUrl;
  const baseMatch = content.match(/<BaseURL[^>]*>\s*([^<]+?)\s*<\/BaseURL>/i);
  if (baseMatch) {
    try {
      effectiveBase = new URL(decodeHtmlEntities(baseMatch[1].trim()), baseUrl).toString();
    } catch {
      // BaseURL tidak valid; tetap gunakan URL manifest sebagai basis.
    }
  }

  return content
    .replace(
      /\b(media|initialization|sourceURL|href|src|poster)\s*=\s*(["'])([^"']*)\2/gi,
      (match: string, attr: string, quote: string, rawValue: string) => {
        const value = decodeHtmlEntities(rawValue.trim());
        if (!value) return match;
        const rewritten = toProxyUrl(value, effectiveBase, referer);
        if (rewritten === value) return match;
        return `${attr}=${quote}${rewritten}${quote}`;
      }
    )
    .replace(
      /<BaseURL[^>]*>\s*([^<]+?)\s*<\/BaseURL>/gi,
      (match: string, rawValue: string) => {
        const value = decodeHtmlEntities(rawValue.trim());
        if (!value) return match;
        const rewritten = toProxyUrl(value, baseUrl, referer);
        if (rewritten === value) return match;
        return `<BaseURL>${rewritten}</BaseURL>`;
      }
    );
}

const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: '&',
  quot: '"',
  apos: "'",
  lt: '<',
  gt: '>'
};

/**
 * Decode entity HTML pada nilai atribut sebelum URL dibungkus ke /proxy.
 * Tanpa ini, URL upstream yang ditulis dengan &amp; (umum di halaman player)
 * akan dikirim ke upstream dengan nama query "amp;..." dan ditolak.
 */
function decodeHtmlEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]+);/gi, (match, entity: string) => {
    if (entity.startsWith('#')) {
      const isHex = entity[1]?.toLowerCase() === 'x';
      const codePoint = Number.parseInt(entity.slice(isHex ? 2 : 1), isHex ? 16 : 10);
      if (!Number.isFinite(codePoint) || codePoint <= 0 || codePoint > 0x10ffff) return match;
      try {
        return String.fromCodePoint(codePoint);
      } catch {
        return match;
      }
    }
    return NAMED_HTML_ENTITIES[entity.toLowerCase()] ?? match;
  });
}

/**
 * CSS penstabil layout player upstream. DesuStream hanya memakai
 * `video { height: 90vh }` tanpa width, sehingga sebelum metadata video siap
 * elemen video memakai ukuran default 300x150 dan tampak portrait (9:16).
 * Aturan ini membuat video selalu mengisi lebar container dengan rasio asli.
 */
const PLAYER_STABILIZER_MARKER = 'proxy-player-stabilizer';
const PLAYER_STABILIZER_STYLE =
  `<style id="${PLAYER_STABILIZER_MARKER}">` +
  'video{width:100%!important;height:auto!important;max-width:100%;max-height:100vh;object-fit:contain;background:#000}' +
  '</style>';
const VIDEO_ELEMENT_RE = /<video[\s>]/i;

function injectPlayerStabilizer(html: string): string {
  // Hanya dokumen yang benar-benar memuat player video.
  if (!VIDEO_ELEMENT_RE.test(html) || html.includes(PLAYER_STABILIZER_MARKER)) return html;
  if (/<head[^>]*>/i.test(html)) {
    return html.replace(/<head[^>]*>/i, (head) => `${head}${PLAYER_STABILIZER_STYLE}`);
  }
  if (/<html[^>]*>/i.test(html)) {
    return html.replace(/<html[^>]*>/i, (htmlTag) => `${htmlTag}<head>${PLAYER_STABILIZER_STYLE}</head>`);
  }
  return `${PLAYER_STABILIZER_STYLE}${html}`;
}

function rewriteHtmlDocument(html: string, baseUrl: string, referer: string): string {
  let result = html.replace(
    /\b(src|href|poster)\s*=\s*(["'])([^"']*)\2/gi,
    (match, attr: string, quote: string, rawValue: string) => {
      const rawTrimmed = rawValue.trim();
      if (!rawTrimmed || rawTrimmed.startsWith('#')) return match;
      if (rawTrimmed.startsWith('/proxy?')) return match;

      const value = decodeHtmlEntities(rawTrimmed);
      if (/^(?:javascript|data|blob|mailto|tel|about):/i.test(value)) return match;

      const rewritten = toProxyUrl(value, baseUrl, referer);
      if (rewritten === rawTrimmed || rewritten === value) return match;
      return `${attr}=${quote}${rewritten}${quote}`;
    }
  );

  const metaTag = '<meta name="referrer" content="no-referrer">';
  if (!/<meta[^>]+name=["']referrer["']/i.test(result)) {
    if (/<head[^>]*>/i.test(result)) {
      result = result.replace(/<head[^>]*>/i, (head) => `${head}${metaTag}`);
    } else if (/<html[^>]*>/i.test(result)) {
      result = result.replace(/<html[^>]*>/i, (htmlTag) => `${htmlTag}<head>${metaTag}</head>`);
    } else {
      result = `${metaTag}${result}`;
    }
  }

  return injectPlayerStabilizer(result);
}

function createTransformedResponse(
  body: string,
  result: TransportStreamResult,
  contentType: string,
  cacheSeconds: number
): Response {
  const headers = applyCorsHeaders();
  headers.set('Content-Type', contentType);
  headers.set('Cache-Control', `public, max-age=${cacheSeconds}`);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Proxy-Upstream-Status', String(result.status));
  headers.set('X-Cache', 'MISS');
  return new Response(body, {
    status: result.status,
    headers
  });
}

async function handleProxy(c: Context<AppBindings>): Promise<Response> {
  const parsed = proxyQuerySchema.safeParse(c.req.query());
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message
    }));
    throw new ValidationError('Query proxy tidak valid', { issues });
  }

  // Validasi https + allowlist (termasuk wildcard subdomain dinamis).
  const target = assertAllowedUrl(parsed.data.url, c.env);

  const isImageAlias = /\/image\/?$/i.test(c.req.path);
  const incomingAccept = c.req.header('accept') || '';
  const acceptsImage = incomingAccept.trim().toLowerCase().startsWith('image/');
  const targetInfo = classifyTarget(target, isImageAlias || acceptsImage);
  const { referer, origin } = resolveRefererAndOrigin(target, c.env, parsed.data.referer);

  // Cache gambar juga dipakai untuk target non-video tanpa ekstensi gambar
  // (mis. endpoint poster dinamis) selama respons upstream bertipe image/*.
  const canUseImageCache = targetInfo.kind !== 'video';
  const imageCache = canUseImageCache ? getEdgeCache() : null;
  const imageCacheKey = imageCache ? buildImageCacheKey(target, referer) : null;

  if (imageCache && imageCacheKey) {
    try {
      const hit = await imageCache.match(imageCacheKey);
      if (hit) return buildCachedImageResponse(hit);
    } catch {
      // Cache API gagal dibaca; lanjutkan ke upstream.
    }
  }

  const accept =
    targetInfo.kind === 'image' ? IMAGE_ACCEPT : incomingAccept || targetInfo.accept;

  const upstreamHeaders: Record<string, string> = {
    Origin: origin
  };
  const range = c.req.header('range');
  if (range) upstreamHeaders.Range = range;
  const ifRange = c.req.header('if-range');
  if (ifRange) upstreamHeaders['If-Range'] = ifRange;

  const result = await fetchUpstreamWithSafeRedirects(target, c.env, {
    referer,
    accept,
    dest: targetInfo.dest,
    mode: targetInfo.mode,
    headers: upstreamHeaders,
    // Video stream: jangan retry. Range request yang lambat akan menembus
    // timeout dan memicu fetch ulang berkali-kali (boros bandwidth + latency).
    // Gambar tetap boleh retry: ukurannya kecil dan kegagalan koneksi singkat
    // (mis. saat banyak poster dimuat serentak) cukup diulang sekali.
    maxAttempts: targetInfo.kind === 'document' ? undefined : targetInfo.kind === 'image' ? 2 : 1
  });

  const upstreamUrl = result.url || target.toString();
  const contentType = result.headers.get('content-type') || '';
  const lowerContentType = contentType.toLowerCase();
  const isImageResponse =
    targetInfo.kind === 'image' || lowerContentType.startsWith('image/');

  if (
    targetInfo.kind === 'image' &&
    (lowerContentType.includes('text/html') || lowerContentType.includes('application/xhtml+xml'))
  ) {
    await cancelBody(result.response);
    throw new UpstreamBlockedError('Upstream mengembalikan HTML untuk permintaan gambar', {
      upstreamStatus: result.status,
      reason: 'image-html-response',
      url: target.toString()
    });
  }

  const isM3u8Response =
    lowerContentType.includes('mpegurl') || /\.m3u8$/i.test(new URL(upstreamUrl).pathname);
  if (isM3u8Response) {
    const playlist = await result.response.text();
    const rewritten = rewriteM3u8(playlist, upstreamUrl, referer);
    return createTransformedResponse(
      rewritten,
      result,
      contentType || 'application/vnd.apple.mpegurl',
      targetInfo.cacheSeconds
    );
  }

  const isMpdResponse =
    lowerContentType.includes('dash+xml') || /\.mpd$/i.test(new URL(upstreamUrl).pathname);
  if (isMpdResponse) {
    const manifest = await result.response.text();
    const rewritten = rewriteMpd(manifest, upstreamUrl, referer);
    const mpdContentType = /xml/i.test(lowerContentType) ? contentType : 'application/dash+xml';
    return createTransformedResponse(
      rewritten,
      result,
      mpdContentType,
      targetInfo.cacheSeconds
    );
  }

  const isHtmlResponse =
    !isImageResponse &&
    (lowerContentType.includes('text/html') || lowerContentType.includes('application/xhtml+xml'));
  if (isHtmlResponse) {
    const html = await result.response.text();
    const rewritten = rewriteHtmlDocument(html, upstreamUrl, referer);
    return createTransformedResponse(
      rewritten,
      result,
      contentType || 'text/html; charset=utf-8',
      targetInfo.cacheSeconds
    );
  }

  const headers = applyCorsHeaders();
  const forwardableHeaders = [
    'content-type',
    'content-length',
    'content-range',
    'accept-ranges',
    'last-modified',
    'etag'
  ];
  for (const headerName of forwardableHeaders) {
    const value = result.headers.get(headerName);
    if (value) headers.set(headerName, value);
  }
  if (!headers.has('content-type')) {
    headers.set('content-type', 'application/octet-stream');
  }
  headers.set(
    'Cache-Control',
    isImageResponse ? IMAGE_CACHE_CONTROL : `public, max-age=${targetInfo.cacheSeconds}`
  );
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Proxy-Upstream-Status', String(result.status));
  headers.set('X-Cache', 'MISS');

  const response = new Response(result.response.body, {
    status: result.status,
    headers
  });

  if (canUseImageCache && isImageResponse && result.status === 200) {
    const cache = imageCache ?? getEdgeCache();
    const cacheKey = imageCacheKey ?? (cache ? buildImageCacheKey(target, referer) : null);
    if (cache && cacheKey) {
      try {
        const putPromise = cache.put(cacheKey, response.clone()).catch(() => undefined);
        const waitUntil = getWaitUntil(c);
        if (waitUntil) waitUntil(putPromise);
        else await putPromise;
      } catch {
        // Kegagalan menyimpan cache tidak boleh menggagalkan response gambar.
      }
    }
  }

  return response;
}

// Konten upstream tidak dipercaya: sandbox tanpa allow-same-origin membuat script
// pihak ketiga tidak berjalan atas nama domain API ini.
const SANDBOX_POLICY = 'sandbox allow-scripts allow-forms allow-presentation';

export async function proxyHandler(c: Context<AppBindings>): Promise<Response> {
  const response = await handleProxy(c);
  const headers = new Headers(response.headers);
  headers.set('Content-Security-Policy', SANDBOX_POLICY);
  return new Response(response.body, { status: response.status, headers });
}
