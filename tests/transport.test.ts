import test from 'node:test';
import assert from 'node:assert/strict';
import { detectChallenge } from '../src/core/challenge';
import { transportText } from '../src/core/transport';
import { ENV, withFetch } from './helpers';

test('challenge: 503 biasa tidak dianggap blokir, challenge tetap terdeteksi', () => {
  assert.deepEqual(detectChallenge(503, new Headers()), { blocked: false });
  assert.deepEqual(
    detectChallenge(
      503,
      new Headers({ 'content-type': 'text/html' }),
      '<html><body>Service Unavailable</body></html>'
    ),
    { blocked: false }
  );
  assert.deepEqual(detectChallenge(503, new Headers({ 'cf-mitigated': 'challenge' })), {
    blocked: true,
    reason: 'cf-mitigated'
  });
  assert.deepEqual(
    detectChallenge(503, new Headers(), '<title>Just a moment...</title>'),
    { blocked: true, reason: 'challenge-text' }
  );
  assert.deepEqual(detectChallenge(403, new Headers()), { blocked: true, reason: 'status' });
});

test('transport: 503 sementara di-retry hingga sukses', async () => {
  let calls = 0;
  await withFetch(
    async () => {
      calls += 1;
      if (calls < 3) {
        return new Response('<html>Service Unavailable</html>', {
          status: 503,
          headers: { 'content-type': 'text/html' }
        });
      }
      return new Response('ok', {
        status: 200,
        headers: { 'content-type': 'text/plain' }
      });
    },
    async () => {
      const result = await transportText('https://otakudesu.test/test-503-retry', {
        env: ENV,
        retryBaseDelayMs: 0,
        maxAttempts: 3
      });
      assert.equal(result.text, 'ok');
      assert.equal(result.attempts, 3);
      assert.equal(calls, 3);
    }
  );
});

test('transport: 503 dengan challenge tidak di-retry dan menjadi UPSTREAM_BLOCKED', async () => {
  let calls = 0;
  await withFetch(
    async () => {
      calls += 1;
      return new Response('<title>Just a moment...</title>', {
        status: 503,
        headers: { 'content-type': 'text/html' }
      });
    },
    async () => {
      await assert.rejects(
        () =>
          transportText('https://otakudesu.test/test-challenge', {
            env: ENV,
            retryBaseDelayMs: 0,
            maxAttempts: 3
          }),
        (error: unknown) => (error as { code?: string }).code === 'UPSTREAM_BLOCKED'
      );
      assert.equal(calls, 1);
    }
  );
});
