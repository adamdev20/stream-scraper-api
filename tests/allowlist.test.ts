import test from 'node:test';
import assert from 'node:assert/strict';
import { getAllowedHosts, isAllowedUrl } from '../src/config/allowlist';
import type { Env } from '../src/config/env';
import { ENV } from './helpers';

test('allowlist dinamis dari BASE_URL_* dan wildcard desustream.net', () => {
  const allowed = getAllowedHosts(ENV);
  assert.ok(allowed.has('otakudesu.test'));
  assert.ok(allowed.has('*.otakudesu.test'));
  assert.ok(allowed.has('donghive.test'));
  assert.ok(allowed.has('*.donghive.test'));
  assert.ok(allowed.has('desustream.com'));
  assert.ok(allowed.has('*.desustream.com'));
  assert.ok(allowed.has('desustream.net'));
  assert.ok(allowed.has('*.desustream.net'));
  assert.ok(allowed.has('googlevideo.com'));
  assert.ok(allowed.has('*.googlevideo.com'));

  assert.equal(isAllowedUrl('https://otakudesu.test/anime/1', ENV), true);
  assert.equal(isAllowedUrl('https://cdn.otakudesu.test/a', ENV), true);
  assert.equal(isAllowedUrl('https://www.donghive.test/a', ENV), true);
  assert.equal(isAllowedUrl('https://desustream.com/embed/1', ENV), true);
  assert.equal(isAllowedUrl('https://cdn.desustream.com/embed/1', ENV), true);
  assert.equal(isAllowedUrl('https://desustream.net/embed/1', ENV), true);
  assert.equal(isAllowedUrl('https://cdn.desustream.net/video/1.m3u8', ENV), true);
  assert.equal(
    isAllowedUrl('https://rr2---sn-ojnpo5-cj.googlevideo.com/videoplayback?expire=1', ENV),
    true
  );
  assert.equal(isAllowedUrl('https://evil.example/a', ENV), false);
  assert.equal(isAllowedUrl('http://desustream.net/embed/1', ENV), false);

  const changedEnv: Env = {
    BASE_URL_OTAKUDESU: 'https://otakudesu-baru.example',
    BASE_URL_DONGHIVE: 'https://donghive-baru.example',
    ALLOWLIST_HOSTS: ''
  };
  assert.equal(isAllowedUrl('https://otakudesu-baru.example/a', changedEnv), true);
  assert.equal(isAllowedUrl('https://sub.donghive-baru.example/a', changedEnv), true);
  assert.equal(isAllowedUrl('https://otakudesu.test/a', changedEnv), false);
});
