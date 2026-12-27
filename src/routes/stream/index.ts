import { Hono, type Context } from 'hono';
import type { AppBindings } from '../../app-env';
import { NotFoundError, ValidationError } from '../../core/errors';
import { runWithCache, getCacheTtl } from '../../core/cache';
import { successResponse } from '../../core/response';
import { listProviders, resolveProvider } from '../../providers/registry';
import type { StreamAction, StreamProvider } from '../../providers/types';
import { proxyHandler } from '../proxy';
import { providersHandler } from '../health';
import { parseActionParams } from './schemas';

async function getRawParams(c: Context<AppBindings>): Promise<Record<string, unknown>> {
  const params: Record<string, unknown> = { ...c.req.query() };

  if (c.req.method.toUpperCase() !== 'POST') return params;

  const contentType = (c.req.header('content-type') || '').toLowerCase();
  if (contentType.includes('application/json')) {
    try {
      const body = (await c.req.json()) as unknown;
      if (body && typeof body === 'object' && !Array.isArray(body)) {
        Object.assign(params, body as Record<string, unknown>);
      }
    } catch {
      throw new ValidationError('Body JSON tidak valid');
    }
  } else if (contentType.includes('application/x-www-form-urlencoded')) {
    try {
      const body = await c.req.parseBody();
      for (const [key, value] of Object.entries(body)) {
        if (typeof value === 'string') params[key] = value;
      }
    } catch {
      // Abaikan body form yang tidak valid; query string tetap dipakai.
    }
  }

  return params;
}

function getWaitUntil(c: Context<AppBindings>): ((promise: Promise<unknown>) => void) | undefined {
  try {
    const executionCtx = c.executionCtx;
    return (promise) => executionCtx.waitUntil(promise);
  } catch {
    return undefined;
  }
}

async function handleStreamRequest(
  c: Context<AppBindings>,
  fixedProvider?: string
): Promise<Response> {
  const providerKey = fixedProvider ?? c.req.param('provider') ?? '';
  const actionParam = c.req.param('action') ?? '';
  const provider: StreamProvider | null = resolveProvider(providerKey);

  if (!provider) {
    throw new NotFoundError(
      `Provider "${providerKey}" tidak ditemukan. Provider tersedia: ${listProviders()
        .map((item) => item.id)
        .join(', ')}`,
      'PROVIDER_NOT_FOUND',
      { availableProviders: listProviders().map((item) => item.id) }
    );
  }

  if (!provider.actions.includes(actionParam as StreamAction)) {
    throw new NotFoundError(`Aksi "${actionParam}" tidak didukung provider ${provider.id}`, 'ACTION_NOT_SUPPORTED', {
      provider: provider.id,
      availableActions: [...provider.actions]
    });
  }

  const action = actionParam as StreamAction;
  const rawParams = await getRawParams(c);
  const params = parseActionParams(action, rawParams);

  const ttlSeconds = getCacheTtl(provider.id, action);
  const result = await runWithCache({
    env: c.env,
    providerId: provider.id,
    action,
    params: params as unknown as Record<string, unknown>,
    ttlSeconds,
    waitUntil: getWaitUntil(c),
    loader: () =>
      provider.execute(action, {
        action,
        params,
        request: c.req.raw,
        env: c.env
      })
  });

  const cacheHeader = result.meta.stale ? 'STALE' : result.meta.cached ? 'HIT' : 'MISS';
  // Cache di browser/CDN mengikuti TTL internal, kecuali action "server" dan
  // "episode" yang berisi nonce/sesi sementara sehingga wajib no-store.
  const isTokenBearing = action === 'server' || action === 'episode';
  const cacheControl =
    ttlSeconds > 0 && !isTokenBearing
      ? `public, max-age=${ttlSeconds}, stale-while-revalidate=${Math.min(ttlSeconds, 300)}`
      : 'no-store';

  return successResponse({
    data: result.data,
    legacy: result.legacy,
    meta: result.meta,
    headers: {
      'X-Cache': cacheHeader,
      'Cache-Control': cacheControl
    }
  });
}

export function createStreamRoutes(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();

  app.get('/api/stream/providers', providersHandler);

  // Backward-compatible alias proxy gambar Donghive.
  app.get('/api/stream/donghua/image', proxyHandler);
  app.get('/api/stream/donghive/image', proxyHandler);
  app.get('/api/donghua/image', proxyHandler);

  app.get('/api/stream/:provider/:action', (c) => handleStreamRequest(c));
  app.post('/api/stream/:provider/:action', (c) => handleStreamRequest(c));

  // Alias lama / pengelompokan: anime = Otakudesu, donghua = Donghive.
  app.get('/api/anime/:action', (c) => handleStreamRequest(c, 'otakudesu'));
  app.post('/api/anime/:action', (c) => handleStreamRequest(c, 'otakudesu'));
  app.get('/api/donghua/:action', (c) => handleStreamRequest(c, 'donghive'));
  app.post('/api/donghua/:action', (c) => handleStreamRequest(c, 'donghive'));
  // Route utama per provider.
  app.get('/api/otakudesu/:action', (c) => handleStreamRequest(c, 'otakudesu'));
  app.post('/api/otakudesu/:action', (c) => handleStreamRequest(c, 'otakudesu'));
  app.get('/api/donghive/:action', (c) => handleStreamRequest(c, 'donghive'));
  app.post('/api/donghive/:action', (c) => handleStreamRequest(c, 'donghive'));
  app.get('/api/oploverz/:action', (c) => handleStreamRequest(c, 'oploverz'));
  app.post('/api/oploverz/:action', (c) => handleStreamRequest(c, 'oploverz'));

  return app;
}
