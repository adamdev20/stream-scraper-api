import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/index';
import { ENV, withFetch, readableLinks } from './helpers';

test('proxy HTML player: injeksi CSS stabilizer dan rewrite atribut poster', async () => {
  const upstreamHtml =
    '<html><head><style>video{height:90vh}</style></head><body>' +
    '<video controls poster="https://cdn.desustream.net/thumbs/1.jpg">' +
    '<source src="https://rr1---sn-test.googlevideo.com/videoplayback?expire=1" type="video/mp4"></video>' +
    '</body></html>';
  await withFetch(
    async () =>
      new Response(upstreamHtml, {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' }
      }),
    async () => {
      const target = 'https://desustream.net/dstream/moedesu/new/hd/index.php?id=test';
      const res = await app.request(`/proxy?url=${encodeURIComponent(target)}`, {}, ENV);
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-security-policy') ?? '', /^sandbox /);
      const body = readableLinks(await res.text());
      assert.match(body, /<style id="proxy-player-stabilizer">/);
      assert.match(body, /video\{width:100%!important;height:auto!important/);
      const poster = body.match(/poster="([^"]+)"/i);
      assert.ok(poster, 'poster harus ada');
      assert.ok(poster[1].startsWith('/proxy?'), 'poster harus di-rewrite ke /proxy');
    }
  );
});

test('proxy HTML non-player: tidak menyuntik CSS stabilizer', async () => {
  await withFetch(
    async () =>
      new Response('<html><head><title>x</title></head><body><p>halo</p></body></html>', {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' }
      }),
    async () => {
      const target = 'https://desustream.net/halaman-biasa';
      const res = await app.request(`/proxy?url=${encodeURIComponent(target)}`, {}, ENV);
      const body = readableLinks(await res.text());
      assert.ok(!body.includes('proxy-player-stabilizer'));
    }
  );
});

test('proxy video: tidak retry saat upstream gagal (maxAttempts=1)', async () => {
  let calls = 0;
  await withFetch(
    async () => {
      calls += 1;
      return new Response('busy', { status: 500 });
    },
    async () => {
      const target = 'https://cdn.desustream.net/video/ep02.mp4';
      const res = await app.request(`/proxy?url=${encodeURIComponent(target)}`, {}, ENV);
      // Upstream 500 dibungkus envelope error (502), tapi yang diuji: tidak ada retry.
      assert.equal(res.status, 502);
      assert.equal(calls, 1);
    }
  );
});

