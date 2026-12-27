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
  assert.ok(allowed.has('oploverz.test'));
  assert.ok(allowed.has('*.oploverz.test'));
  assert.ok(allowed.has('desustream.com'));
  assert.ok(allowed.has('*.desustream.com'));
  assert.ok(allowed.has('desustream.net'));
  assert.ok(allowed.has('*.desustream.net'));
  assert.ok(allowed.has('googlevideo.com'));
  assert.ok(allowed.has('*.googlevideo.com'));
  assert.ok(allowed.has('upbolt.to'));
  assert.ok(allowed.has('*.blogger.com'));
  assert.ok(allowed.has('*.wp.com'));
  assert.ok(allowed.has('*.dailymotion.com'));
  assert.ok(allowed.has('*.doodcdn.io'));
  assert.ok(allowed.has('*.dood.video'));
  assert.ok(allowed.has('*.oploverz.xin'));
  assert.ok(allowed.has('*.acefile.co'));

  assert.equal(isAllowedUrl('https://otakudesu.test/anime/1', ENV), true);
  assert.equal(isAllowedUrl('https://cdn.otakudesu.test/a', ENV), true);
  assert.equal(isAllowedUrl('https://www.donghive.test/a', ENV), true);
  assert.equal(isAllowedUrl('https://oploverz.test/anime/1', ENV), true);
  assert.equal(isAllowedUrl('https://cdn.oploverz.test/a', ENV), true);
  assert.equal(isAllowedUrl('https://upbolt.to/e/abc', ENV), true);
  assert.equal(isAllowedUrl('https://i1.wp.com/oploverz.test/a.jpg', ENV), true);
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

  for (const url of [
    'https://geo.dailymotion.com/player/x.html?video=1',
    'https://www.dailymotion.com/embed/video/x',
    'https://static1.dmcdn.net/js/player.js',
    'https://pebed.dm-event.net/a',
    'https://mega.nz/embed/abc',
    'https://morencius.com/embed/abc',
    'https://odysee.com/$/embed/x',
    'https://player.odycdn.com/x.js',
    'https://play.d.tube/?v=abc',
    'https://player.abyssplayer.com/abc',
    'https://iamcdn.net/player-v5/abyssplayer.js',
    'https://abyss.to/',
    'https://myvidplay.com/e/abc',
    'https://playmogo.com/e/abc',
    'https://i.doodcdn.io/x.png',
    'https://static2.doodcdn.io/x.js',
    'https://odw7bf.dood.video/x',
    'https://imgds.net/x',
    'https://sxlzbz.com/1/abc',
    'https://td.antsyunboned.com/x',
    'https://w346ob.cloudatacdn.com/x',
    'https://pixibay.cc/x.png',
    'https://d2pf0ys5xus6n.cloudfront.net/?a=1',
    'https://cdnjs.cloudflare.com/ajax/libs/x.js',
    'https://challenges.cloudflare.com/turnstile/v0/api.js',
    'https://static.cloudflareinsights.com/beacon.min.js',
    'https://fonts.googleapis.com/css2?family=Inter',
    'https://fonts.gstatic.com/x.woff2',
    'https://www.google.com/recaptcha/api.js',
    'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js',
    'https://chrome.google.com/webstore/detail/x',
    'https://imasdk.googleapis.com/js/sdkloader/ima3.js',
    'https://youtube.googleapis.com/x',
    'https://video.google.com/x',
    'https://i9.ytimg.com/x.jpg',
    'https://cdn.jsdelivr.net/npm/x.js',
    'https://unpkg.com/video.js/dist/video.min.js',
    'https://www.googletagmanager.com/gtag/js',
    'https://mc.yandex.ru/watch/1',
    'https://narrow-wilson.s3.eu-west-par.io.cloud.ovh.net/x.webp',
    'https://link.desustream.com/?id=abc',
    'https://acefile.co/f/1/file.mp4',
    'https://vik1ngf1le.online/f/abc',
    'https://oploverz.xin/info-marine',
    'https://vikingfile.com/f/abc',
    'https://filedon.co/embed/abc'
  ]) {
    assert.equal(isAllowedUrl(url, ENV), true, `harus diizinkan: ${url}`);
  }

  for (const url of [
    'https://evil-dailymotion.com/a',
    'https://notmega.nz/a',
    'https://sub.evil.example/a',
    'http://acefile.co/f/1',
    'http://myvidplay.com/e/abc'
  ]) {
    assert.equal(isAllowedUrl(url, ENV), false, `harus ditolak: ${url}`);
  }

  const changedEnv: Env = {
    BASE_URL_OTAKUDESU: 'https://otakudesu-baru.example',
    BASE_URL_DONGHIVE: 'https://donghive-baru.example',
    BASE_URL_OPLOVERZ: 'https://oploverz-baru.example',
    ALLOWLIST_HOSTS: ''
  };
  assert.equal(isAllowedUrl('https://otakudesu-baru.example/a', changedEnv), true);
  assert.equal(isAllowedUrl('https://sub.donghive-baru.example/a', changedEnv), true);
  assert.equal(isAllowedUrl('https://oploverz-baru.example/a', changedEnv), true);
  assert.equal(isAllowedUrl('https://sub.oploverz-baru.example/a', changedEnv), true);
  assert.equal(isAllowedUrl('https://otakudesu.test/a', changedEnv), false);
});
