import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/index';
import { checkRateLimit, resetRateLimitStore } from '../src/core/rate-limit';
import { getRateLimitConfig } from '../src/config/env';
import type { Env } from '../src/config/env';
import { assertCorsHeaders, ENV } from './helpers';
test('rate limit: config dari env dengan default dan validasi nilai', () => {
  assert.deepEqual(getRateLimitConfig({}), {
    enabled: true,
    apiLimit: 180,
    proxyLimit: 900,
    windowSeconds: 60
  });
  assert.deepEqual(
    getRateLimitConfig({
      RATE_LIMIT_ENABLED: 'false',
      RATE_LIMIT_REQUESTS: '10',
      RATE_LIMIT_PROXY_REQUESTS: 'abc',
      RATE_LIMIT_WINDOW_SECONDS: '0'
    }),
    { enabled: false, apiLimit: 10, proxyLimit: 900, windowSeconds: 60 }
  );
  // Nilai terlalu besar dibatasi (window maks 3600 detik).
  assert.equal(
    getRateLimitConfig({ RATE_LIMIT_WINDOW_SECONDS: '999999' }).windowSeconds,
    3600
  );
});

test('rate limit: blokir setelah limit tercapai, bucket proxy terpisah, reset di jendela baru', async () => {
  resetRateLimitStore();
  const config = getRateLimitConfig({
    RATE_LIMIT_REQUESTS: '3',
    RATE_LIMIT_PROXY_REQUESTS: '2',
    RATE_LIMIT_WINDOW_SECONDS: '60'
  });
  const ip = `203.0.113.${Math.floor(Math.random() * 200) + 1}`;
  const base = Date.UTC(2026, 0, 1, 0, 0, 0); // awal jendela tetap

  const apiDecisions = [];
  for (let i = 0; i < 4; i++) {
    apiDecisions.push(await checkRateLimit({ ip, bucket: 'api', config, now: base + i }));
  }
  assert.deepEqual(
    apiDecisions.map((d) => d.allowed),
    [true, true, true, false]
  );
  assert.deepEqual(
    apiDecisions.map((d) => d.remaining),
    [2, 1, 0, 0]
  );
  assert.equal(apiDecisions[3].limit, 3);
  assert.ok(apiDecisions[3].retryAfterSeconds > 0);

  // Bucket proxy punya kuota sendiri (2), mulai dari nol meski bucket api habis.
  const proxy1 = await checkRateLimit({ ip, bucket: 'proxy', config, now: base });
  const proxy2 = await checkRateLimit({ ip, bucket: 'proxy', config, now: base + 1 });
  const proxy3 = await checkRateLimit({ ip, bucket: 'proxy', config, now: base + 2 });
  assert.deepEqual([proxy1.allowed, proxy2.allowed, proxy3.allowed], [true, true, false]);

  // IP lain tidak terpengaruh.
  const otherIp = await checkRateLimit({ ip: '198.51.100.9', bucket: 'api', config, now: base });
  assert.equal(otherIp.allowed, true);

  // Jendela berikutnya (60 detik kemudian) counter kembali ke nol.
  const nextWindow = await checkRateLimit({ ip, bucket: 'api', config, now: base + 61_000 });
  assert.equal(nextWindow.allowed, true);
  assert.equal(nextWindow.remaining, 2);
});

test('rate limit: RATE_LIMIT_ENABLED=false selalu mengizinkan', async () => {
  resetRateLimitStore();
  const config = getRateLimitConfig({ RATE_LIMIT_ENABLED: 'false', RATE_LIMIT_REQUESTS: '1' });
  const ip = `192.0.2.${Math.floor(Math.random() * 200) + 1}`;
  for (let i = 0; i < 5; i++) {
    const decision = await checkRateLimit({ ip, bucket: 'api', config, now: Date.now() });
    assert.equal(decision.allowed, true);
  }
});

test('rate limit: endpoint API membalas header X-RateLimit dan 429 dengan Retry-After', async () => {
  resetRateLimitStore();
  const limitedEnv: Env = { ...ENV, RATE_LIMIT_REQUESTS: '2', RATE_LIMIT_WINDOW_SECONDS: '60' };
  const ip = `198.18.${Math.floor(Math.random() * 200) + 1}.${Math.floor(Math.random() * 200) + 1}`;
  const headers = { 'cf-connecting-ip': ip };

  const first = await app.request('/api/stream/providers', { headers }, limitedEnv);
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('x-ratelimit-limit'), '2');
  assert.equal(first.headers.get('x-ratelimit-remaining'), '1');
  assert.ok(first.headers.get('x-ratelimit-reset'));
  assertCorsHeaders(first.headers);

  const second = await app.request('/api/stream/providers', { headers }, limitedEnv);
  assert.equal(second.status, 200);
  assert.equal(second.headers.get('x-ratelimit-remaining'), '0');

  const third = await app.request('/api/stream/providers', { headers }, limitedEnv);
  assert.equal(third.status, 429);
  assert.ok(Number(third.headers.get('retry-after')) > 0);
  assert.equal(third.headers.get('x-ratelimit-limit'), '2');
  assert.equal(third.headers.get('x-ratelimit-remaining'), '0');
  assert.ok(third.headers.get('x-ratelimit-reset'));
  assertCorsHeaders(third.headers);
  const body = (await third.json()) as {
    ok: boolean;
    error: { code: string; details: { bucket: string; limit: number } };
  };
  assert.equal(body.ok, false);
  assert.equal(body.error.code, 'RATE_LIMITED');
  assert.equal(body.error.details.bucket, 'api');
  assert.equal(body.error.details.limit, 2);

  // Preflight OPTIONS tidak dihitung dan tetap 204.
  const preflight = await app.request('/api/stream/providers', { method: 'OPTIONS', headers }, limitedEnv);
  assert.equal(preflight.status, 204);
});

