import type { Context } from 'hono';
import { z } from 'zod';
import type { AppBindings } from '../app-env';
import { assertAllowedUrl } from '../config/allowlist';
import { UpstreamBlockedError, ValidationError } from '../core/errors';
import { applyCorsHeaders } from '../core/response';
import { getEdgeCache, getWaitUntil } from '../core/runtime';
import type { TransportStreamResult } from '../core/transport';
import { cancelBody, fetchUpstreamWithSafeRedirects } from './fetch';
import { buildCachedImageResponse, buildImageCacheKey, IMAGE_CACHE_CONTROL } from './image-cache';
import { createLinkCollector } from './links';
import { rewriteHtmlDocument } from './rewrite/html';
import { rewriteM3u8 } from './rewrite/m3u8';
import { rewriteMpd } from './rewrite/mpd';
import { classifyTarget, IMAGE_ACCEPT, resolveRefererAndOrigin } from './targets';
import { openToken, type MediaTarget } from './token';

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

// Konten upstream tidak dipercaya: sandbox tanpa allow-same-origin.
const SANDBOX_POLICY = 'sandbox allow-scripts allow-forms allow-presentation';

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

async function handleProxy(c: Context<AppBindings>, input: MediaTarget): Promise<Response> {
  // Validasi https + allowlist (termasuk wildcard subdomain dinamis).
  const target = assertAllowedUrl(input.url, c.env);

  const isImageAlias = /\/image\/?$/i.test(c.req.path);
  const incomingAccept = c.req.header('accept') || '';
  const acceptsImage = incomingAccept.trim().toLowerCase().startsWith('image/');
  const targetInfo = classifyTarget(target, isImageAlias || acceptsImage);
  const { referer, origin } = resolveRefererAndOrigin(target, c.env, input.referer);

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
    const links = createLinkCollector(referer);
    const rewritten = await links.apply(rewriteM3u8(playlist, upstreamUrl, links), c.env);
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
    const links = createLinkCollector(referer);
    const rewritten = await links.apply(rewriteMpd(manifest, upstreamUrl, links), c.env);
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
    const links = createLinkCollector(referer);
    const rewritten = await links.apply(rewriteHtmlDocument(html, upstreamUrl, links), c.env);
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

async function serve(c: Context<AppBindings>, input: MediaTarget): Promise<Response> {
  const response = await handleProxy(c, input);
  const headers = new Headers(response.headers);
  headers.set('Content-Security-Policy', SANDBOX_POLICY);
  return new Response(response.body, { status: response.status, headers });
}

/** GET /m/:token, dipakai semua link di respons API. */
export async function mediaHandler(c: Context<AppBindings>): Promise<Response> {
  return serve(c, await openToken(c.req.param('token') ?? '', c.env));
}

/** GET /proxy?url=..., dipertahankan untuk link lama. */
export async function proxyHandler(c: Context<AppBindings>): Promise<Response> {
  const parsed = proxyQuerySchema.safeParse(c.req.query());
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message
    }));
    throw new ValidationError('Query proxy tidak valid', { issues });
  }
  return serve(c, parsed.data);
}
