import test from 'node:test';
import assert from 'node:assert/strict';
import app, { handleAppError } from '../src/index';
import type { Context } from 'hono';
import type { AppBindings } from '../src/app-env';
import { assertCorsHeaders, ENV, IMAGE_CACHE_CONTROL, withFetch, readableLinks } from './helpers';

class MemoryCache {
  store = new Map<string, { body: ArrayBuffer; status: number; headers: Headers }>();
  async match(request: Request): Promise<Response | undefined> {
    const hit = this.store.get(request.url);
    if (!hit) return undefined;
    return new Response(hit.body.slice(0), {
      status: hit.status,
      headers: hit.headers
    });
  }
  async put(request: Request, response: Response): Promise<void> {
    const body = await response.arrayBuffer();
    this.store.set(request.url, {
      body,
      status: response.status,
      headers: new Headers(response.headers)
    });
  }
}

function withMemoryCache<T>(run: (cache: MemoryCache) => Promise<T>): Promise<T> {
  const originalCaches = (globalThis as { caches?: unknown }).caches;
  const cache = new MemoryCache();
  (globalThis as { caches?: unknown }).caches = { default: cache };
  return run(cache).finally(() => {
    (globalThis as { caches?: unknown }).caches = originalCaches;
  });
}

function proxyTargetOf(rewritten: string): string {
  assert.ok(rewritten.startsWith('/proxy?'), `harus berupa URL /proxy: ${rewritten}`);
  return new URL(rewritten, 'https://proxy.test').searchParams.get('url') ?? '';
}

test('proxy HTML: strip X-Frame-Options, ganti CSP dengan sandbox, dan rewrite src/href + meta referrer', async () => {
  await withFetch(
    async (url, headers) => {
      assert.equal(url, 'https://desustream.net/embed/abc');
      assert.equal(headers.get('referer'), 'https://otakudesu.test/');
      assert.equal(headers.get('origin'), 'https://otakudesu.test');
      return new Response(
        '<html><head><title>Embed</title></head><body><iframe src="https://cdn.desustream.net/p/1"></iframe><a href="/relative">x</a></body></html>',
        {
          status: 200,
          headers: {
            'content-type': 'text/html; charset=utf-8',
            'x-frame-options': 'DENY',
            'content-security-policy': "frame-ancestors 'none'"
          }
        }
      );
    },
    async () => {
      const target = 'https://desustream.net/embed/abc';
      const res = await app.request(`/proxy?url=${encodeURIComponent(target)}`, {}, ENV);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('x-frame-options'), null);
      // CSP upstream dibuang, diganti sandbox milik proxy.
      assert.equal(res.headers.get('content-security-policy'), 'sandbox allow-scripts allow-forms allow-presentation');
      assertCorsHeaders(res.headers);

      const body = readableLinks(await res.text());
      assert.match(body, /<meta name="referrer" content="no-referrer">/);
      assert.ok(
        body.includes(
          `/proxy?url=${encodeURIComponent('https://cdn.desustream.net/p/1')}&referer=${encodeURIComponent('https://otakudesu.test/')}`
        )
      );
      assert.ok(
        body.includes(
          `/proxy?url=${encodeURIComponent('https://desustream.net/relative')}&referer=${encodeURIComponent('https://otakudesu.test/')}`
        )
      );
    }
  );
});

test('proxy HTML: decode &amp; pada URL sebelum rewrite ke /proxy', async () => {
  const upstreamHtml =
    '<video controls><source src="https://rr1---sn-test.googlevideo.com/videoplayback?expire=1&amp;ei=abc&#38;sig=xyz%3D%3D" type="video/mp4"></video>';
  await withFetch(
    async (url) => {
      assert.equal(url, 'https://desustream.net/dstream/moedesu/new/index.php?id=test');
      return new Response(upstreamHtml, {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' }
      });
    },
    async () => {
      const target = 'https://desustream.net/dstream/moedesu/new/index.php?id=test';
      const res = await app.request(`/proxy?url=${encodeURIComponent(target)}`, {}, ENV);
      assert.equal(res.status, 200);
      const body = readableLinks(await res.text());
      const match = body.match(/<source\s+src="([^"]+)"/i);
      assert.ok(match, 'source src harus di-rewrite ke /proxy');
      const rewrittenSrc = match[1];
      assert.ok(rewrittenSrc.startsWith('/proxy?'));
      assert.ok(!rewrittenSrc.includes('amp%3B'));
      const innerUrl = new URL(rewrittenSrc, 'https://proxy.test').searchParams.get('url');
      assert.equal(
        innerUrl,
        'https://rr1---sn-test.googlevideo.com/videoplayback?expire=1&ei=abc&sig=xyz%3D%3D'
      );
    }
  );
});

test('proxy video: forward Range/If-Range/Accept dan pertahankan 206', async () => {
  await withFetch(
    async (_url, headers) => {
      assert.equal(headers.get('range'), 'bytes=100-199');
      assert.equal(headers.get('if-range'), '"etag-1"');
      assert.equal(headers.get('accept'), 'video/mp4');
      return new Response('abcdefghij', {
        status: 206,
        headers: {
          'content-type': 'video/mp4',
          'content-range': 'bytes 100-199/1000',
          'accept-ranges': 'bytes',
          'x-frame-options': 'SAMEORIGIN'
        }
      });
    },
    async () => {
      const target = 'https://cdn.desustream.net/video/ep01.mp4';
      const res = await app.request(
        `/proxy?url=${encodeURIComponent(target)}`,
        {
          headers: {
            Range: 'bytes=100-199',
            'If-Range': '"etag-1"',
            Accept: 'video/mp4'
          }
        },
        ENV
      );
      assert.equal(res.status, 206);
      assert.equal(res.headers.get('content-range'), 'bytes 100-199/1000');
      assert.equal(res.headers.get('accept-ranges'), 'bytes');
      assert.equal(res.headers.get('content-type'), 'video/mp4');
      assert.equal(res.headers.get('x-frame-options'), null);
      assertCorsHeaders(res.headers);
    }
  );
});

test('proxy m3u8: rewrite URL absolut/relatif dan URI tag ke /proxy', async () => {
  const playlist = [
    '#EXTM3U',
    '#EXT-X-KEY:METHOD=AES-128,URI="key.bin"',
    '#EXT-X-STREAM-INF:BANDWIDTH=800000',
    'low/index.m3u8',
    'https://cdn.desustream.net/hls/720p.m3u8'
  ].join('\n');

  await withFetch(
    async () =>
      new Response(playlist, {
        status: 200,
        headers: {
          'content-type': 'application/vnd.apple.mpegurl',
          'x-frame-options': 'DENY'
        }
      }),
    async () => {
      const target = 'https://cdn.desustream.net/hls/master.m3u8';
      const res = await app.request(`/proxy?url=${encodeURIComponent(target)}`, {}, ENV);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('content-type'), 'application/vnd.apple.mpegurl');
      assert.equal(res.headers.get('x-frame-options'), null);
      assertCorsHeaders(res.headers);

      const body = readableLinks(await res.text());
      const referer = encodeURIComponent('https://otakudesu.test/');
      assert.ok(
        body.includes(
          `URI="/proxy?url=${encodeURIComponent('https://cdn.desustream.net/hls/key.bin')}&referer=${referer}"`
        )
      );
      assert.ok(
        body.includes(
          `/proxy?url=${encodeURIComponent('https://cdn.desustream.net/hls/low/index.m3u8')}&referer=${referer}`
        )
      );
      assert.ok(
        body.includes(
          `/proxy?url=${encodeURIComponent('https://cdn.desustream.net/hls/720p.m3u8')}&referer=${referer}`
        )
      );
    }
  );
});

test('proxy gambar: Accept image, Content-Type asli, Cache-Control agresif, CORS, Cache API', async () => {
  await withMemoryCache(async () => {
    await withFetch(
      async (_url, headers) => {
        assert.equal(headers.get('accept'), 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8');
        return new Response(new Uint8Array([1, 2, 3, 4]), {
          status: 200,
          headers: {
            'content-type': 'image/jpeg',
            'x-frame-options': 'DENY'
          }
        });
      },
      async (calls) => {
        const target = 'https://cdn.desustream.net/posters/a.jpg';
        const first = await app.request(`/proxy?url=${encodeURIComponent(target)}`, {}, ENV);
        assert.equal(first.status, 200);
        assert.equal(first.headers.get('content-type'), 'image/jpeg');
        assert.equal(first.headers.get('cache-control'), IMAGE_CACHE_CONTROL);
        assert.equal(first.headers.get('x-cache'), 'MISS');
        assertCorsHeaders(first.headers);
        assert.equal((await first.arrayBuffer()).byteLength, 4);

        const second = await app.request(`/proxy?url=${encodeURIComponent(target)}`, {}, ENV);
        assert.equal(second.status, 200);
        assert.equal(second.headers.get('content-type'), 'image/jpeg');
        assert.equal(second.headers.get('cache-control'), IMAGE_CACHE_CONTROL);
        assert.equal(second.headers.get('x-cache'), 'HIT');
        assertCorsHeaders(second.headers);
        assert.equal((await second.arrayBuffer()).byteLength, 4);
        assert.equal(calls.length, 1);
      }
    );
  });
});

test('proxy gambar: URL tanpa ekstensi tetap memakai cache gambar', async () => {
  await withMemoryCache(async () => {
    await withFetch(
      async () =>
        new Response(new Uint8Array([9, 8, 7]), {
          status: 200,
          headers: {
            'content-type': 'image/png'
          }
        }),
      async (calls) => {
        const target = 'https://cdn.desustream.net/poster-dinamis?id=1';
        const first = await app.request(`/proxy?url=${encodeURIComponent(target)}`, {}, ENV);
        assert.equal(first.status, 200);
        assert.equal(first.headers.get('content-type'), 'image/png');
        assert.equal(first.headers.get('cache-control'), IMAGE_CACHE_CONTROL);
        assert.equal(first.headers.get('x-cache'), 'MISS');
        assert.equal((await first.arrayBuffer()).byteLength, 3);

        const second = await app.request(`/proxy?url=${encodeURIComponent(target)}`, {}, ENV);
        assert.equal(second.status, 200);
        assert.equal(second.headers.get('content-type'), 'image/png');
        assert.equal(second.headers.get('cache-control'), IMAGE_CACHE_CONTROL);
        assert.equal(second.headers.get('x-cache'), 'HIT');
        assert.equal((await second.arrayBuffer()).byteLength, 3);
        assert.equal(calls.length, 1);
      }
    );
  });
});

test('proxy video: ekstensi .m4s diperlakukan sebagai video dan meneruskan Range', async () => {
  await withFetch(
    async (url, headers) => {
      assert.equal(url, 'https://cdn.desustream.com/vod/seg-1.m4s');
      assert.equal(headers.get('accept'), 'video/webm,video/ogg,video/*;q=0.9,*/*;q=0.8');
      assert.equal(headers.get('range'), 'bytes=0-99');
      assert.equal(headers.get('sec-fetch-dest'), 'video');
      return new Response(new Uint8Array([1, 2, 3]), {
        status: 206,
        headers: {
          'content-type': 'video/mp4',
          'content-range': 'bytes 0-99/1000',
          'accept-ranges': 'bytes'
        }
      });
    },
    async () => {
      const target = 'https://cdn.desustream.com/vod/seg-1.m4s';
      const res = await app.request(
        `/proxy?url=${encodeURIComponent(target)}`,
        { headers: { Range: 'bytes=0-99' } },
        ENV
      );
      assert.equal(res.status, 206);
      assert.equal(res.headers.get('content-range'), 'bytes 0-99/1000');
      assert.equal(res.headers.get('content-type'), 'video/mp4');
      assertCorsHeaders(res.headers);
    }
  );
});

test('proxy manifest DASH .mpd: rewrite atribut segmen, BaseURL, dan Content-Type', async () => {
  const manifest = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<MPD xmlns="urn:mpeg:dash:schema:mpd:2011" type="static">',
    '  <Period>',
    '    <BaseURL>https://cdn.desustream.com/vod/</BaseURL>',
    '    <AdaptationSet mimeType="video/mp4">',
    '      <Representation id="1" bandwidth="800000">',
    '        <SegmentTemplate timescale="1000" initialization="init.m4s" media="seg-$Number$.m4s" />',
    '      </Representation>',
    '    </AdaptationSet>',
    '  </Period>',
    '</MPD>'
  ].join('\n');

  await withFetch(
    async (url, headers) => {
      assert.equal(url, 'https://cdn.desustream.com/vod/manifest.mpd');
      assert.equal(headers.get('referer'), 'https://otakudesu.test/');
      assert.equal(headers.get('origin'), 'https://otakudesu.test');
      return new Response(manifest, {
        status: 200,
        headers: { 'content-type': 'application/dash+xml' }
      });
    },
    async () => {
      const target = 'https://cdn.desustream.com/vod/manifest.mpd';
      const res = await app.request(`/proxy?url=${encodeURIComponent(target)}`, {}, ENV);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('content-type'), 'application/dash+xml');
      assertCorsHeaders(res.headers);
      const body = readableLinks(await res.text());

      const base = body.match(/<BaseURL>([^<]+)<\/BaseURL>/);
      const init = body.match(/initialization="([^"]+)"/);
      const media = body.match(/media="([^"]+)"/);
      assert.ok(base && init && media, 'BaseURL, initialization, dan media harus di-rewrite');

      assert.equal(proxyTargetOf(base[1]), 'https://cdn.desustream.com/vod/');
      assert.equal(proxyTargetOf(init[1]), 'https://cdn.desustream.com/vod/init.m4s');
      assert.equal(proxyTargetOf(media[1]), 'https://cdn.desustream.com/vod/seg-$Number$.m4s');
      for (const rewritten of [base[1], init[1], media[1]]) {
        const referer = new URL(rewritten, 'https://proxy.test').searchParams.get('referer');
        assert.equal(referer, 'https://otakudesu.test/');
      }
    }
  );
});

test('proxy: host desustream.com dipetakan ke origin Otakudesu', async () => {
  await withFetch(
    async (url, headers) => {
      assert.equal(url, 'https://edge.desustream.com/embed/xyz');
      assert.equal(headers.get('referer'), 'https://otakudesu.test/');
      assert.equal(headers.get('origin'), 'https://otakudesu.test');
      return new Response('<html><body>ok</body></html>', {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' }
      });
    },
    async () => {
      const target = 'https://edge.desustream.com/embed/xyz';
      const res = await app.request(`/proxy?url=${encodeURIComponent(target)}`, {}, ENV);
      assert.equal(res.status, 200);
    }
  );
});

test('proxy: redirect hop ke host allowlist (desustream -> acefile) diikuti dengan aman', async () => {
  const target = 'https://link.desustream.com/?id=abc';
  const redirected = 'https://acefile.co/f/112560316/otakudesu-io_tani-10_1080p-mp4';

  await withFetch(
    async (url, headers) => {
      assert.equal(headers.get('referer'), 'https://otakudesu.test/');
      assert.equal(headers.get('origin'), 'https://otakudesu.test');
      if (url === target) {
        return new Response(null, {
          status: 302,
          headers: { location: redirected }
        });
      }
      if (url === redirected) {
        return new Response(
          '<html><body><a href="https://acefile.co/f/112560316/file.mp4">download</a></body></html>',
          { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } }
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    },
    async (calls) => {
      const res = await app.request(`/proxy?url=${encodeURIComponent(target)}`, {}, ENV);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('x-proxy-upstream-status'), '200');
      assert.deepEqual(
        calls.map((call) => call.url),
        [target, redirected]
      );
      const body = readableLinks(await res.text());
      assert.ok(
        body.includes(
          `/proxy?url=${encodeURIComponent('https://acefile.co/f/112560316/file.mp4')}&referer=${encodeURIComponent('https://otakudesu.test/')}`
        )
      );
    }
  );
});

test('proxy: redirect ke host di luar allowlist ditolak 403 FORBIDDEN_HOST', async () => {
  const target = 'https://vik1ngf1le.online/f/abc';

  await withFetch(
    async (url) => {
      assert.equal(url, target);
      return new Response(null, {
        status: 302,
        headers: { location: 'https://evil.example/video.mp4' }
      });
    },
    async (calls) => {
      const res = await app.request(`/proxy?url=${encodeURIComponent(target)}`, {}, ENV);
      assert.equal(res.status, 403);
      assertCorsHeaders(res.headers);
      const body = (await res.json()) as { ok: boolean; error?: { code: string } };
      assert.equal(body.ok, false);
      assert.equal(body.error?.code, 'FORBIDDEN_HOST');
      assert.equal(calls.length, 1);
    }
  );
});

test('proxy: host embed/CDN baru dipetakan ke origin provider terkait', async () => {
  const cases: Array<[string, string]> = [
    ['https://myvidplay.com/e/abc', 'https://donghive.test'],
    ['https://playmogo.com/e/abc', 'https://donghive.test'],
    ['https://geo.dailymotion.com/player/x.html?video=1', 'https://donghive.test'],
    ['https://player.odycdn.com/x.js', 'https://donghive.test'],
    ['https://play.d.tube/?v=abc', 'https://donghive.test'],
    ['https://morencius.com/embed/abc', 'https://donghive.test'],
    ['https://i.doodcdn.io/x.png', 'https://donghive.test'],
    ['https://odw7bf.dood.video/x', 'https://donghive.test'],
    ['https://pixibay.cc/x.png', 'https://donghive.test'],
    ['https://vik1ngf1le.online/f/abc', 'https://oploverz.test'],
    ['https://oploverz.xin/info-marine', 'https://oploverz.test'],
    ['https://vikingfile.com/f/abc', 'https://oploverz.test'],
    ['https://acefile.co/f/1/file.mp4', 'https://otakudesu.test'],
    ['https://filedon.co/embed/abc', 'https://otakudesu.test'],
    ['https://player.abyssplayer.com/abc', 'https://otakudesu.test'],
    ['https://iamcdn.net/player-v5/abyssplayer.js', 'https://otakudesu.test'],
    ['https://cdnjs.cloudflare.com/ajax/libs/x.js', 'https://cdnjs.cloudflare.com']
  ];

  for (const [target, expectedOrigin] of cases) {
    await withFetch(
      async (url, headers) => {
        assert.equal(url, target);
        assert.equal(headers.get('origin'), expectedOrigin, target);
        assert.equal(headers.get('referer'), `${expectedOrigin}/`, target);
        return new Response('ok', {
          status: 200,
          headers: { 'content-type': 'application/octet-stream' }
        });
      },
      async () => {
        const res = await app.request(`/proxy?url=${encodeURIComponent(target)}`, {}, ENV);
        assert.equal(res.status, 200, target);
      }
    );
  }
});

test('CORS pada error 403/404/500 dan preflight OPTIONS 204', async () => {
  const forbidden = await app.request(
    `/proxy?url=${encodeURIComponent('https://evil.example/video.mp4')}`,
    {},
    ENV
  );
  assert.equal(forbidden.status, 403);
  assertCorsHeaders(forbidden.headers);
  const forbiddenBody = (await forbidden.json()) as {
    ok: boolean;
    error: { code: string };
  };
  assert.equal(forbiddenBody.ok, false);
  assert.equal(forbiddenBody.error.code, 'FORBIDDEN_HOST');

  const notFound = await app.request('/endpoint-tidak-ada', {}, ENV);
  assert.equal(notFound.status, 404);
  assertCorsHeaders(notFound.headers);
  const notFoundBody = (await notFound.json()) as {
    ok: boolean;
    error: { code: string };
  };
  assert.equal(notFoundBody.ok, false);
  assert.equal(notFoundBody.error.code, 'ENDPOINT_NOT_FOUND');

  const fakeContext = {
    req: {
      param: () => undefined,
      path: '/__smoke_boom'
    }
  } as unknown as Context<AppBindings>;
  const serverError = handleAppError(new Error('boom'), fakeContext);
  assert.equal(serverError.status, 500);
  assertCorsHeaders(serverError.headers);
  const serverErrorBody = (await serverError.json()) as {
    ok: boolean;
    error: { code: string };
  };
  assert.equal(serverErrorBody.ok, false);
  assert.equal(serverErrorBody.error.code, 'INTERNAL_ERROR');

  const preflight = await app.request(
    '/proxy',
    {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://stream.adamsnyder.my.id',
        'Access-Control-Request-Method': 'GET',
        'Access-Control-Request-Headers': 'range'
      }
    },
    ENV
  );
  assert.equal(preflight.status, 204);
  assertCorsHeaders(preflight.headers);
});

