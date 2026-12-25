import test from 'node:test';
import assert from 'node:assert/strict';
import { runWithCache } from '../src/core/cache';
import { ENV } from './helpers';
test('cache: request bersamaan untuk key sama hanya memanggil loader sekali', async () => {
  let calls = 0;
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });

  const options = {
    env: ENV,
    providerId: 'cache-test',
    action: 'search' as const,
    params: { q: `coalesce-${Date.now()}` },
    ttlSeconds: 60,
    loader: async () => {
      calls++;
      await gate;
      return { data: { value: 42 } };
    }
  };

  const first = runWithCache(options);
  const second = runWithCache(options);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(calls, 1);
  release();

  const [r1, r2] = await Promise.all([first, second]);
  assert.deepEqual(r1.data, { value: 42 });
  assert.deepEqual(r2.data, { value: 42 });
  assert.equal(calls, 1);
});

