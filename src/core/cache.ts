import type { Env } from '../config/env';
import type { StreamAction } from '../providers/types';
import { toAppError } from './errors';

const STALE_WINDOW_SECONDS = 24 * 60 * 60;

const TTL_BY_ACTION: Record<StreamAction, number> = {
  home: 300,
  ongoing: 300,
  completed: 600,
  schedule: 1800,
  search: 120,
  detail: 600,
  episode: 90,
  server: 0,
  genre: 300,
  genres: 3600,
  list: 3600,
  batch: 1800
};

export function getCacheTtl(providerId: string, action: StreamAction): number {
  // Server resolve tidak di-cache karena token/nonce bersifat sementara.
  if (action === 'server') return 0;
  // Donghive lebih dinamis untuk halaman home.
  if (providerId === 'donghive' && action === 'home') return 180;
  return TTL_BY_ACTION[action] ?? 300;
}

interface CacheEntry {
  storedAt: number;
  ttlSeconds: number;
  data: unknown;
  legacy?: Record<string, unknown>;
  meta?: Record<string, unknown>;
}

interface MemoryEntry extends CacheEntry {
  expiresAt: number;
}

const memoryCache = new Map<string, MemoryEntry>();

// Coalesce request bersamaan untuk cache key yang sama agar upstream tidak
// dipanggil berkali-kali (cache stampede) saat cache masih kosong/kedaluwarsa.
const inFlightLoads = new Map<string, Promise<RunWithCacheResult<unknown>>>();

function buildCacheKey(providerId: string, action: StreamAction, params: Record<string, unknown>): string {
  const sortedParams = Object.keys(params)
    .filter((key) => params[key] !== undefined && params[key] !== null && params[key] !== '')
    .sort()
    .map((key) => [key, String(params[key])] as [string, string]);

  const search = new URLSearchParams(sortedParams).toString();
  const suffix = search ? `?${search}` : '';
  return `https://anime-scraper-api.internal/cache/stream/${providerId}/${action}${suffix}`;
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

async function readEntry(key: string): Promise<CacheEntry | null> {
  const cache = getEdgeCache();

  if (!cache) {
    const memory = memoryCache.get(key);
    if (!memory) return null;
    if (memory.expiresAt <= Date.now()) {
      memoryCache.delete(key);
      return null;
    }
    return memory;
  }

  try {
    const hit = await cache.match(new Request(key, { method: 'GET' }));
    if (!hit) return null;
    const parsed = (await hit.json()) as CacheEntry;
    if (
      !parsed ||
      typeof parsed.storedAt !== 'number' ||
      typeof parsed.ttlSeconds !== 'number'
    ) {
      return null;
    }
    // Batasi umur entry agar stale fallback tidak melewati jendela stale 24 jam.
    if (Date.now() - parsed.storedAt > (parsed.ttlSeconds + STALE_WINDOW_SECONDS) * 1000) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

async function writeEntry(
  key: string,
  entry: CacheEntry,
  waitUntil?: (promise: Promise<unknown>) => void
): Promise<void> {
  const maxAge = Math.max(60, entry.ttlSeconds + STALE_WINDOW_SECONDS);
  const cache = getEdgeCache();

  if (!cache) {
    memoryCache.set(key, { ...entry, expiresAt: Date.now() + maxAge * 1000 });
    return;
  }

  const store = cache
    .put(
      new Request(key, { method: 'GET' }),
      new Response(JSON.stringify(entry), {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': `public, max-age=${maxAge}`
        }
      })
    )
    .catch(() => undefined);

  if (waitUntil) {
    waitUntil(store);
  } else {
    await store;
  }
}

export interface RunWithCacheOptions<T> {
  env: Env;
  providerId: string;
  action: StreamAction;
  params: Record<string, unknown>;
  ttlSeconds: number;
  loader: () => Promise<{
    data: T;
    legacy?: Record<string, unknown>;
    meta?: Record<string, unknown>;
  }>;
  waitUntil?: (promise: Promise<unknown>) => void;
}

export interface RunWithCacheResult<T> {
  data: T;
  legacy?: Record<string, unknown>;
  meta: Record<string, unknown>;
}

export async function runWithCache<T>(
  options: RunWithCacheOptions<T>
): Promise<RunWithCacheResult<T>> {
  const { providerId, action, params, ttlSeconds } = options;
  const key = buildCacheKey(providerId, action, params);
  const baseMeta = {
    provider: providerId,
    action,
    cacheTtl: ttlSeconds
  };

  if (ttlSeconds <= 0) {
    const result = await options.loader();
    return {
      data: result.data,
      legacy: result.legacy,
      meta: {
        ...baseMeta,
        cached: false,
        stale: false,
        fetchedAt: new Date().toISOString(),
        ...(result.meta ?? {})
      }
    };
  }

  const entry = await readEntry(key);
  const now = Date.now();

  if (entry && now - entry.storedAt <= entry.ttlSeconds * 1000) {
    return {
      data: entry.data as T,
      legacy: entry.legacy,
      meta: {
        ...baseMeta,
        ...(entry.meta ?? {}),
        cached: true,
        stale: false,
        fetchedAt: new Date(entry.storedAt).toISOString()
      }
    };
  }

  try {
    let refresh = inFlightLoads.get(key);
    if (!refresh) {
      refresh = (async (): Promise<RunWithCacheResult<unknown>> => {
        const fresh = await options.loader();
        const storedAt = Date.now();
        const nextEntry: CacheEntry = {
          storedAt,
          ttlSeconds,
          data: fresh.data,
          legacy: fresh.legacy,
          meta: fresh.meta
        };

        await writeEntry(key, nextEntry, options.waitUntil);

        return {
          data: fresh.data,
          legacy: fresh.legacy,
          meta: {
            ...baseMeta,
            ...(fresh.meta ?? {}),
            cached: false,
            stale: false,
            fetchedAt: new Date(storedAt).toISOString()
          }
        };
      })().finally(() => {
        inFlightLoads.delete(key);
      });
      inFlightLoads.set(key, refresh);
    }

    return (await refresh) as RunWithCacheResult<T>;
  } catch (error) {
    const appError = toAppError(error);

    if (entry) {
      return {
        data: entry.data as T,
        legacy: entry.legacy,
        meta: {
          ...baseMeta,
          ...(entry.meta ?? {}),
          cached: true,
          stale: true,
          fetchedAt: new Date(entry.storedAt).toISOString(),
          staleReason: appError.code
        }
      };
    }

    throw error;
  }
}
