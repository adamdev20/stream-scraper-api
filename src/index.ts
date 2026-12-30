import { Hono, type Context } from 'hono';
import type { AppBindings } from './app-env';
import { getRateLimitConfig } from './config/env';
import { AppError, NotFoundError, RateLimitedError } from './core/errors';
import { checkRateLimit, getClientIp, resolveRateLimitBucket } from './core/rate-limit';
import { CORS_HEADERS, errorResponse, successResponse, withCorsHeaders } from './core/response';
import { getProviderIds, resolveProvider } from './providers/registry';
import { healthHandler } from './routes/health';
import { mediaHandler, proxyHandler } from './proxy/handler';
import { createStreamRoutes } from './routes/stream';

const app = new Hono<AppBindings>();

// Preflight + CORS global. Response error ditangani onError dengan envelope JSON + CORS.
app.use('*', async (c, next) => {
  if (c.req.method.toUpperCase() === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        ...CORS_HEADERS,
        'Access-Control-Max-Age': '86400'
      }
    });
  }

  await next();

  for (const [key, value] of Object.entries(CORS_HEADERS)) {
    c.res.headers.set(key, value);
  }
});

// Rate limit per IP. Bucket media proxy dipisah dari JSON API agar banyak
// poster/video tidak menghabiskan kuota metadata.
app.use('*', async (c, next) => {
  const decision = await checkRateLimit({
    ip: getClientIp(c.req.raw.headers),
    bucket: resolveRateLimitBucket(c.req.path),
    config: getRateLimitConfig(c.env)
  });

  if (!decision.allowed) {
    throw new RateLimitedError('Terlalu banyak permintaan. Coba lagi setelah beberapa saat.', {
      bucket: decision.bucket,
      limit: decision.limit,
      retryAfterSeconds: decision.retryAfterSeconds,
      resetAt: decision.resetAt
    });
  }

  await next();

  c.res.headers.set('X-RateLimit-Limit', String(decision.limit));
  c.res.headers.set('X-RateLimit-Remaining', String(decision.remaining));
  c.res.headers.set('X-RateLimit-Reset', String(decision.resetAt));
});

app.get('/', (c) => {
  // Browser diarahkan ke dokumentasi; client API tetap menerima JSON.
  if (c.req.header('accept')?.includes('text/html')) return c.redirect('/docs/', 302);
  return successResponse({
    data: {
      service: 'anime-scraper-api',
      version: '1.0.0',
      description:
        'API scraper multi-provider untuk web streaming anime, donghua, dan sumber lain.',
      providers: getProviderIds(),
      endpoints: [
        'GET /health',
        'GET /m/:token',
        'GET /api/stream/providers',
        'GET /api/stream/:provider/:action',
        'GET /api/otakudesu/:action',
        'GET /api/donghive/:action',
        'GET /api/oploverz/:action',
        'GET /api/anime/:action',
        'GET /api/donghua/:action'
      ]
    },
    meta: {
      timestamp: new Date().toISOString()
    }
  });
});

app.get('/health', healthHandler);
app.get('/api/health', healthHandler);
app.get('/m/:token', mediaHandler);
app.get('/proxy', proxyHandler);
app.route('/', createStreamRoutes());

app.notFound((c) =>
  withCorsHeaders(
    errorResponse(
      new NotFoundError(
        `Endpoint ${c.req.method} ${c.req.path} tidak ditemukan`,
        'ENDPOINT_NOT_FOUND',
        {
          path: c.req.path
        }
      ),
      { meta: {} }
    )
  )
);

export function handleAppError(error: unknown, c: Context<AppBindings>): Response {
  if (!(error instanceof AppError)) {
    console.error('Unhandled error:', error);
  }

  // /api/<provider>/... atau /api/stream/<provider>/...
  const [, root, first, second] = c.req.path.split('/');
  const rawProvider = root === 'api' ? (first === 'stream' ? second : first) : undefined;
  const provider = rawProvider ? resolveProvider(rawProvider)?.id : undefined;
  const action = c.req.param('action');

  const meta: Record<string, unknown> = {};
  if (provider) meta.provider = provider;
  if (action) meta.action = action;

  // Detail error link media bisa memuat URL/host upstream; jangan dikirim.
  const safeError =
    c.req.path.startsWith('/m/') && error instanceof AppError && error.code !== 'RATE_LIMITED'
      ? new AppError(error.code, error.message, { status: error.status })
      : error;

  const response = errorResponse(safeError, { meta });

  // Beri tahu client kapan boleh mencoba lagi saat kena rate limit, sekaligus
  // lengkapi header kuota yang sama seperti response sukses (karena middleware
  // setelah next() tidak sempat berjalan ketika error dilempar).
  if (error instanceof AppError && error.code === 'RATE_LIMITED') {
    const retryAfter = error.details?.retryAfterSeconds;
    if (typeof retryAfter === 'number' && retryAfter > 0) {
      response.headers.set('Retry-After', String(Math.ceil(retryAfter)));
    }
    const limit = error.details?.limit;
    if (typeof limit === 'number') {
      response.headers.set('X-RateLimit-Limit', String(limit));
    }
    response.headers.set('X-RateLimit-Remaining', '0');
    const resetAt = error.details?.resetAt;
    if (typeof resetAt === 'number') {
      response.headers.set('X-RateLimit-Reset', String(resetAt));
    }
  }

  return withCorsHeaders(response);
}

app.onError(handleAppError);

export { app };
export default app;
