import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/index';
import { utf8ToBase64Url } from '../src/core/encoding';
import { ENV, withFetch, readableLinks } from './helpers';

interface ApiEnvelope<T = unknown> {
  ok: boolean;
  data: T | null;
  pagination?: Record<string, unknown> | null;
  query?: string;
  error: { code: string; message: string; details?: Record<string, unknown> } | null;
}

test('Otakudesu search: parameter page diteruskan ke upstream dan pagination dikembalikan', async () => {
  const html = `
    <ul class="chivsrc">
      <li>
        <a href="https://otakudesu.test/anime/tokyo-revengers/">
          <h2>Tokyo Revengers</h2>
          <img data-src="/img/tokyo.jpg" />
        </a>
        <div class="lch"></div>
        <div class="smokelabel">Completed</div>
        <div class="set">7.90</div>
      </li>
    </ul>
    <div class="pagination"><div class="pagenavix">
      <a class="page-numbers prev" href="https://otakudesu.test/page/1/?s=tokyo-revengers&amp;post_type=anime">Prev</a>
      <a class="page-numbers current">2</a>
      <a class="page-numbers" href="https://otakudesu.test/page/3/?s=tokyo-revengers&amp;post_type=anime">3</a>
      <a class="page-numbers next" href="https://otakudesu.test/page/3/?s=tokyo-revengers&amp;post_type=anime">Next</a>
    </div></div>
  `;

  await withFetch(
    async (url) => {
      assert.equal(url, 'https://otakudesu.test/page/2/?s=tokyo-revengers&post_type=anime');
      return new Response(html, {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' }
      });
    },
    async (calls) => {
      const res = await app.request('/api/anime/search?q=tokyo-revengers&page=2', {}, ENV);
      assert.equal(res.status, 200);
      const body = (await res.json()) as ApiEnvelope<{
        animeList: { title: string; animeId: string }[];
      }>;
      assert.equal(body.ok, true);
      assert.equal(body.query, 'tokyo-revengers');
      assert.equal(body.data?.animeList.length, 1);
      assert.equal(body.data?.animeList[0].animeId, 'tokyo-revengers');
      assert.equal(
        readableLinks(String((body.data?.animeList[0] as { poster?: string }).poster)),
        'http://localhost/proxy?url=https%3A%2F%2Fotakudesu.test%2Fimg%2Ftokyo.jpg'
      );
      assert.deepEqual(body.pagination, {
        currentPage: 2,
        prevPage: 1,
        hasPrevPage: true,
        nextPage: 3,
        hasNextPage: true,
        totalPages: 3
      });
      assert.equal(calls.length, 1);
    }
  );
});

test('Donghive server: serverId wajib https dan lolos allowlist', async () => {
  const forbiddenId = utf8ToBase64Url(JSON.stringify({ url: 'https://evil.example/embed/1' }));
  const forbidden = await app.request(
    `/api/donghua/server?id=${encodeURIComponent(forbiddenId)}`,
    {},
    ENV
  );
  assert.equal(forbidden.status, 403);
  const forbiddenBody = (await forbidden.json()) as ApiEnvelope;
  assert.equal(forbiddenBody.ok, false);
  assert.equal(forbiddenBody.error?.code, 'FORBIDDEN_HOST');

  const allowedId = utf8ToBase64Url(
    JSON.stringify({ url: 'http://cdn.desustream.net/embed/1' })
  );
  for (const path of ['/api/stream/donghive/server', '/api/donghive/server']) {
    const allowed = await app.request(
      `${path}?id=${encodeURIComponent(allowedId)}`,
      {},
      ENV
    );
    assert.equal(allowed.status, 200);
    const allowedBody = (await allowed.json()) as ApiEnvelope<{ url: string }>;
    assert.equal(allowedBody.ok, true);
    assert.equal(
      readableLinks(String(allowedBody.data?.url)),
      'http://localhost/proxy?url=https%3A%2F%2Fcdn.desustream.net%2Fembed%2F1'
    );
  }

  const badId = utf8ToBase64Url('bukan-json');
  const bad = await app.request(
    `/api/donghua/server?id=${encodeURIComponent(badId)}`,
    {},
    ENV
  );
  assert.equal(bad.status, 400);
  const badBody = (await bad.json()) as ApiEnvelope;
  assert.equal(badBody.error?.code, 'INVALID_SERVER_ID');
});

test('Route utama provider /api/otakudesu dan alias /api/anime mengarah ke Otakudesu', async () => {
  const html = `
    <ul class="chivsrc">
      <li>
        <a href="https://otakudesu.test/anime/tokyo-revengers/">
          <h2>Tokyo Revengers</h2>
          <img data-src="/img/tokyo.jpg" />
        </a>
      </li>
    </ul>
  `;

  await withFetch(
    async () =>
      new Response(html, {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' }
      }),
    async () => {
      for (const path of [
        '/api/otakudesu/search?q=tokyo-revengers',
        '/api/anime/search?q=tokyo-revengers'
      ]) {
        const res = await app.request(path, {}, ENV);
        assert.equal(res.status, 200);
        const body = (await res.json()) as ApiEnvelope<{
          animeList: { title: string; animeId: string }[];
        }>;
        assert.equal(body.ok, true);
        assert.equal(body.data?.animeList[0].title, 'Tokyo Revengers');
        assert.equal(body.data?.animeList[0].animeId, 'tokyo-revengers');
      }
    }
  );
});
