import type { Context } from 'hono';
import type { AppBindings } from '../app-env';

/** Cache API Cloudflare; null di Node/test. */
export function getEdgeCache(): Cache | null {
  try {
    const storage = (globalThis as { caches?: CacheStorage }).caches;
    return storage?.default ?? null;
  } catch {
    return null;
  }
}

export function getWaitUntil(
  c: Context<AppBindings>
): ((promise: Promise<unknown>) => void) | undefined {
  try {
    const executionCtx = c.executionCtx;
    return (promise) => executionCtx.waitUntil(promise);
  } catch {
    return undefined;
  }
}
