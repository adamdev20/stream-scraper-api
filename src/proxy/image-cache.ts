import { applyCorsHeaders } from '../core/response';

export const IMAGE_CACHE_CONTROL =
  'public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800';

export function buildImageCacheKey(target: URL, referer: string): Request {
  const key = new URL('https://anime-scraper-api.internal/cache/proxy/image');
  key.searchParams.set('url', target.toString());
  key.searchParams.set('referer', referer);
  return new Request(key.toString(), { method: 'GET' });
}

export function buildCachedImageResponse(hit: Response): Response {
  const headers = applyCorsHeaders(hit.headers);
  headers.set('Cache-Control', IMAGE_CACHE_CONTROL);
  headers.set('X-Cache', 'HIT');
  headers.set('X-Content-Type-Options', 'nosniff');
  return new Response(hit.body, {
    status: hit.status || 200,
    headers
  });
}
