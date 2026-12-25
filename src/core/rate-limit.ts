import type { RateLimitConfig } from '../config/env';

/**
 * Rate limiter fixed-window berbasis IP.
 *
 * Penyimpanan counter memakai Cache API jika tersedia supaya berlaku lintas
 * isolate dalam satu colo Cloudflare. Jika Cache API tidak ada (Node/test) atau
 * gagal, dipakai Map di memori. Semua kegagalan storage bersifat fail-open:
 * rate limit tidak boleh menjatuhkan API.
 */

export type RateLimitBucket = 'api' | 'proxy';

export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** Detik sampai jendela berikutnya (untuk Retry-After). */
  retryAfterSeconds: number;
  /** Epoch detik saat jendela di-reset. */
  resetAt: number;
  bucket: RateLimitBucket;
}

const CACHE_KEY_PREFIX = 'https://anime-scraper-api.internal/rate-limit';

interface Counter {
  count: number;
  expiresAt: number;
}

const memoryCounters = new Map<string, Counter>();

/** Dipakai unit test agar state antar test tidak bocor. */
export function resetRateLimitStore(): void {
  memoryCounters.clear();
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

function pruneMemory(now: number): void {
  if (memoryCounters.size < 1024) return;
  for (const [key, counter] of memoryCounters) {
    if (counter.expiresAt <= now) memoryCounters.delete(key);
  }
}

function readMemory(key: string, now: number): number | null {
  const counter = memoryCounters.get(key);
  if (!counter || counter.expiresAt <= now) return null;
  return counter.count;
}

function writeMemory(key: string, count: number, expiresAt: number): void {
  memoryCounters.set(key, { count, expiresAt });
}

/** Ambil identitas client dari header Cloudflare, dengan fallback yang aman. */
export function getClientIp(headers: Headers): string {
  const cfIp = headers.get('cf-connecting-ip');
  if (cfIp && cfIp.trim()) return cfIp.trim();

  const forwarded = headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }

  const realIp = headers.get('x-real-ip');
  if (realIp && realIp.trim()) return realIp.trim();

  // Tanpa IP (mis. dijalankan lokal tanpa header), semua request berbagi bucket.
  return 'unknown';
}

async function incrementCounter(
  key: string,
  windowMs: number,
  now: number
): Promise<number> {
  const expiresAt = now + windowMs;
  pruneMemory(now);

  const cache = getEdgeCache();
  if (!cache) {
    const next = (readMemory(key, now) ?? 0) + 1;
    writeMemory(key, next, expiresAt);
    return next;
  }

  const request = new Request(key, { method: 'GET' });
  let base: number | null = null;

  try {
    const hit = await cache.match(request);
    if (hit) {
      const parsed = (await hit.json()) as { count?: unknown };
      if (typeof parsed?.count === 'number' && Number.isFinite(parsed.count)) {
        base = parsed.count;
      }
    }
  } catch {
    // Cache tidak bisa dibaca; pakai memori.
  }

  if (base === null) base = readMemory(key, now);
  const next = (base ?? 0) + 1;
  writeMemory(key, next, expiresAt);

  try {
    await cache.put(
      request,
      new Response(JSON.stringify({ count: next }), {
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': `public, max-age=${Math.max(1, Math.ceil(windowMs / 1000))}`
        }
      })
    );
  } catch {
    // Gagal menulis cache tidak boleh menggagalkan request.
  }

  return next;
}

function resolveLimit(config: RateLimitConfig, bucket: RateLimitBucket): number {
  return bucket === 'proxy' ? config.proxyLimit : config.apiLimit;
}

export interface CheckRateLimitOptions {
  ip: string;
  bucket: RateLimitBucket;
  config: RateLimitConfig;
  now?: number;
}

export async function checkRateLimit(
  options: CheckRateLimitOptions
): Promise<RateLimitDecision> {
  const { ip, bucket, config } = options;
  const now = options.now ?? Date.now();
  const windowMs = config.windowSeconds * 1000;
  const limit = resolveLimit(config, bucket);

  const windowIndex = Math.floor(now / windowMs);
  const resetAt = Math.ceil(((windowIndex + 1) * windowMs) / 1000);
  const retryAfterSeconds = Math.max(1, resetAt - Math.floor(now / 1000));

  const base = { limit, bucket, resetAt, retryAfterSeconds };

  if (!config.enabled) {
    return { allowed: true, remaining: limit, ...base };
  }

  const subject = `ip:${ip}`;
  const key = `${CACHE_KEY_PREFIX}/${bucket}/${encodeURIComponent(subject)}/${windowIndex}`;

  let count: number;
  try {
    count = await incrementCounter(key, windowMs, now);
  } catch {
    // Fail-open: gangguan storage tidak boleh memblokir pengguna.
    return { allowed: true, remaining: limit, ...base };
  }

  const remaining = Math.max(0, limit - count);
  return { allowed: count <= limit, remaining, ...base };
}

/** Tentukan bucket dari path: media proxy punya kuota terpisah dari JSON API. */
export function resolveRateLimitBucket(path: string): RateLimitBucket {
  const normalized = path.toLowerCase();
  if (normalized === '/proxy' || normalized.startsWith('/proxy/')) return 'proxy';
  if (/\/image\/?$/.test(normalized)) return 'proxy';
  return 'api';
}
