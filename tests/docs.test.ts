import assert from 'node:assert/strict';
import { test } from 'node:test';
import { app } from '../src/index';

test('GET / mengarahkan browser ke /docs/', async () => {
  const res = await app.request('/', { headers: { Accept: 'text/html' } }, {});
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), '/docs/');
});
