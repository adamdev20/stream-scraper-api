import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/index';
import { openToken, sealTarget } from '../src/proxy/token';
import { ENV } from './helpers';

const SECRET_ENV = { ...ENV, MEDIA_SECRET: 'rahasia-test' };
const URL_ASLI = 'https://desustream.net/embed/1';

test('link media terenkripsi: tidak memuat URL asli, stabil, dan bisa dibuka', async () => {
  const token = await sealTarget({ url: URL_ASLI }, SECRET_ENV);
  assert.ok(!Buffer.from(token, 'base64url').toString().includes('desustream'));
  assert.equal(await sealTarget({ url: URL_ASLI }, SECRET_ENV), token);
  assert.equal((await openToken(token, SECRET_ENV)).url, URL_ASLI);
});

test('link media: token palsu ditolak saat secret aktif', async () => {
  const unsigned = await sealTarget({ url: URL_ASLI }, ENV);
  const res = await app.request(`/m/${unsigned}`, {}, SECRET_ENV);
  assert.equal(res.status, 400);
});

test('link media: error tidak membocorkan host upstream', async () => {
  const token = await sealTarget({ url: 'https://host-terlarang.example/a' }, SECRET_ENV);
  const res = await app.request(`/m/${token}`, {}, SECRET_ENV);
  assert.equal(res.status, 403);
  assert.ok(!(await res.text()).includes('host-terlarang'));
});
