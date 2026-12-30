import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/index';
import { parse } from 'node-html-parser';
import { utf8ToBase64Url } from '../src/core/encoding';
import {
  normalizeAllGenres,
  normalizeAllOploverz,
  normalizeAnimesByGenre,
  normalizeEpisodeDetails,
  normalizeHome,
  normalizeOngoingOploverz,
  normalizeOploverzDetails,
  normalizeSchedules
} from '../src/providers/oploverz/normalizers';
import {
  parsePagination,
  parseSeriesSlugFromEpisodePage,
  parseServerDetails
} from '../src/providers/oploverz/parsers';
import { ENV, makePage, withFetch, readableLinks } from './helpers';

const BASE = 'https://oploverz.test';

const listingCard = (options: { title: string; slug: string; epx: string; status: string }) => `
  <article class="bs">
    <div class="bsx">
      <a href="${BASE}/anime/${options.slug}/" title="${options.title}">
        <div class="limit">
          <div class="status ${options.status}">${options.status}</div>
          <div class="typez TV">TV</div>
          <div class="bt"><span class="epx">${options.epx}</span></div>
          <img data-src="/wp-content/uploads/${options.slug}.jpg" />
        </div>
        <div class="tt">${options.title}\t\t${options.title}<h2>${options.title}</h2></div>
      </a>
    </div>
  </article>
`;

const listingHtml = (options: { title: string; slug: string; epx: string; status: string }) => `
  <div class="listupd">${listingCard(options)}</div>
`;

const detailHtml = `
  <div class="bixbox animefull">
    <div class="thumb"><img data-src="/wp-content/uploads/one-piece.jpg" /></div>
    <div class="infox">
      <h1 class="entry-title" itemprop="name">One Piece\t\tOne Piece</h1>
      <div class="rating"><strong>Rating 8.48</strong></div>
      <div class="spe">
        <span><b>Status:</b> Ongoing</span>
        <span><b>Studio:</b> <a href="/studio/toei-animation/">Toei Animation</a></span>
        <span><b>Duration:</b> 24 min</span>
        <span><b>Season:</b> Fall 1999</span>
        <span><b>Type:</b> TV</span>
        <span><b>Posted by:</b> <i>Admin</i></span>
        <span><b>Released on:</b> <time>November 10, 2022</time></span>
      </div>
      <div class="genxed">
        <a href="${BASE}/genres/action/">Action</a>
        <a href="${BASE}/genres/adventure/">Adventure</a>
      </div>
    </div>
  </div>
  <div class="bixbox synp">
    <div class="entry-content" itemprop="description">
      <p>Watch streaming One Piece Sub Indo di Oploverz.</p>
      <p>Luffy mencari harta karun legendaris bernama One Piece.</p>
    </div>
  </div>
  <div class="bixbox bxcl epcheck">
    <div class="eplister">
      <ul>
        <li><a href="${BASE}/one-piece-episode-1180-subtitle-indonesia/">
          <div class="epl-num">1180</div>
          <div class="epl-title">One Piece Episode 1180 Subtitle Indonesia</div>
          <div class="epl-date">September 27, 2026</div>
        </a></li>
        <li><a href="${BASE}/one-piece-episode-1179-subtitle-indonesia/">
          <div class="epl-num">1179</div>
          <div class="epl-title">One Piece Episode 1179 Subtitle Indonesia</div>
          <div class="epl-date">September 20, 2026</div>
        </a></li>
        <li><a href="${BASE}/one-piece-episode-1179-subtitle-indonesia/">
          <div class="epl-num">1179</div>
          <div class="epl-title">One Piece Episode 1179 Subtitle Indonesia</div>
          <div class="epl-date">September 20, 2026</div>
        </a></li>
      </ul>
    </div>
  </div>
  <div class="bixbox">
    <div class="listupd">
      <article class="bs">
        <div class="bsx">
          <a href="${BASE}/anime/fullmetal-alchemist-brotherhood/">
            <img data-src="/wp-content/uploads/fmab.jpg" />
            <div class="tt">Fullmetal Alchemist: Brotherhood\tFullmetal Alchemist: Brotherhood</div>
          </a>
        </div>
      </article>
    </div>
  </div>
`;

const episodeHtml = `
  <h1 class="entry-title">One Piece Episode 1180 Subtitle Indonesia</h1>
  <div class="naveps bignav">
    <div class="nvs"><a rel="prev" href="${BASE}/one-piece-episode-1179-subtitle-indonesia/">Prev</a></div>
    <div class="nvs nvsc"><a href="${BASE}/anime/one-piece/">All Episodes</a></div>
    <div class="nvs"><span class="nolink">Next</span></div>
  </div>
  <div class="mvelement">
    <div class="item meta">
      <div class="year"><span class="updated">September 27, 2026</span> · Posted by Admin</div>
    </div>
  </div>
  <div class="single-info bixbox">
    <div class="spe">
      <span><b>Status:</b> Ongoing</span>
      <span><b>Studio:</b> Toei Animation</span>
      <span><b>Duration:</b> 24 min</span>
      <span><b>Season:</b> Fall 1999</span>
      <span><b>Type:</b> TV</span>
    </div>
    <div class="genxed"><a href="${BASE}/genres/action/">Action</a></div>
  </div>
  <div id="embed_holder">
    <div id="pembed" class="player-embed">
      <iframe src="https://upbolt.to/e/otioz9dipguw"></iframe>
    </div>
  </div>
  <select class="mirror">
    <option value="">Select Video Server</option>
    <option value="${utf8ToBase64Url('<iframe src="https://upbolt.to/e/otioz9dipguw"></iframe>')}">google v2</option>
    <option value="${utf8ToBase64Url('<iframe src="https://www.blogger.com/video.g?token=abc"></iframe>')}">google v1</option>
  </select>
  <div class="mctnx">
    <div class="soraddlx soradlg">
      <div class="sorattlx"><h3>mkv</h3></div>
      <div class="soraurlx">
        <strong>480p</strong>
        <a href="https://acefile.co/f/1">GD</a>
        <a href="https://vikingfile.com/f/2">VIKING</a>
      </div>
      <div class="soraurlx">
        <strong>720p</strong>
        <a href="https://acefile.co/f/3">GD</a>
      </div>
    </div>
    <div class="soraddlx soradlg">
      <div class="sorattlx"><h3>mp4</h3></div>
      <div class="soraurlx">
        <strong>480p</strong>
        <a href="https://acefile.co/f/4">GD</a>
      </div>
    </div>
  </div>
`;

interface ApiEnvelope<T = unknown> {
  ok: boolean;
  source?: string | null;
  data: T | null;
  pagination?: Record<string, unknown> | null;
  query?: string;
  error: { code: string; message: string; details?: Record<string, unknown> } | null;
  meta?: Record<string, unknown>;
}

test('parser Oploverz: kartu listing, home, dan pagination', () => {
  const ongoing = normalizeOngoingOploverz(
    makePage(listingHtml({ title: 'One Piece', slug: 'one-piece', epx: 'Ongoing', status: 'Ongoing' }), BASE),
    BASE
  );
  assert.equal(ongoing.length, 1);
  assert.equal(ongoing[0].title, 'One Piece');
  assert.equal(ongoing[0].animeId, 'one-piece');
  assert.equal(ongoing[0].poster, `${BASE}/wp-content/uploads/one-piece.jpg`);
  assert.equal(ongoing[0].oploverzUrl, `${BASE}/anime/one-piece/`);
  assert.equal(ongoing[0].sourceUrl, ongoing[0].oploverzUrl);
  assert.equal(ongoing[0].status, 'Ongoing');
  assert.equal(ongoing[0].type, 'TV');

  const home = normalizeHome(
    makePage(listingHtml({ title: 'One Piece', slug: 'one-piece', epx: 'Ongoing', status: 'Ongoing' }), BASE),
    makePage(listingHtml({ title: 'Naruto', slug: 'naruto', epx: 'Completed', status: 'Completed' }), BASE),
    BASE
  );
  assert.equal(home.ongoing.animeList.length, 1);
  assert.equal(home.completed.animeList.length, 1);
  assert.equal(home.ongoing.sourceUrl, `${BASE}/anime/?status=ongoing&order=update`);
  assert.equal(home.completed.sourceUrl, `${BASE}/anime/?status=completed&order=update`);

  const paginationDoc = parse(`
    <div class="pagination">
      <a class="page-numbers prev" href="/page/1/?s=one">Prev</a>
      <a class="page-numbers current">2</a>
      <span class="page-numbers dots">…</span>
      <a class="page-numbers" href="/page/3/?s=one">3</a>
      <a class="page-numbers next" href="/page/3/?s=one">Next</a>
    </div>
  `);
  assert.deepEqual(parsePagination(paginationDoc, 2), {
    currentPage: 2,
    prevPage: 1,
    hasPrevPage: true,
    nextPage: 3,
    hasNextPage: true,
    totalPages: 3
  });

  const hpageDoc = parse(`
    <div class="hpage">
      <a class="l" href="?page=1&status=ongoing&order=update">Previous</a>
      <a class="r" href="?page=3&status=ongoing&order=update">Next</a>
    </div>
  `);
  assert.deepEqual(parsePagination(hpageDoc, 2), {
    currentPage: 2,
    prevPage: 1,
    hasPrevPage: true,
    nextPage: 3,
    hasNextPage: true,
    totalPages: null
  });
});

test('parser Oploverz: jadwal rilis, genre, dan daftar semua anime', () => {
  const schedule = normalizeSchedules(
    makePage(
      `
        <div class="bixbox schedulepage sch_saturday">
          <div class="releases"><h3>Saturday</h3></div>
          <div class="listupd">
            <article class="bs">
              <div class="bsx">
                <a href="${BASE}/anime/tougen-anki-s2/">
                  <img data-src="/wp-content/uploads/tougen.jpg" />
                  <div class="tt">Tougen Anki S2</div>
                  <span class="sb">13</span>
                  <span class="epx cndwn">at 15:12</span>
                </a>
              </div>
            </article>
          </div>
        </div>
        <div class="bixbox schedulepage sch_wednesday">
          <div class="releases"><h3>Wednesday</h3></div>
          <div class="listupd"></div>
        </div>
      `,
      BASE
    ),
    BASE
  );
  assert.equal(schedule.length, 1);
  assert.equal(schedule[0].title, 'Saturday');
  assert.equal(schedule[0].animeList[0].title, 'Tougen Anki S2');
  assert.equal(schedule[0].animeList[0].episodes, '13');
  assert.equal(schedule[0].animeList[0].releaseTime, 'at 15:12');

  const genres = normalizeAllGenres(
    makePage(
      `
        <div class="quickfilter">
          <input type="checkbox" id="genre-action" name="genre[]" value="action" />
          <label for="genre-action">Action</label>
          <input type="checkbox" id="genre-empty" name="genre[]" value="" />
          <label for="genre-empty">Pilih semua</label>
          <input type="checkbox" id="genre-scifi" name="genre[]" value="sci-fi" />
          <label for="genre-scifi">Sci-Fi</label>
        </div>
      `,
      BASE
    ),
    BASE
  );
  assert.deepEqual(genres, [
    {
      title: 'Action',
      genreId: 'action',
      oploverzUrl: `${BASE}/genres/action/`,
      sourceUrl: `${BASE}/genres/action/`
    },
    {
      title: 'Sci-Fi',
      genreId: 'sci-fi',
      oploverzUrl: `${BASE}/genres/sci-fi/`,
      sourceUrl: `${BASE}/genres/sci-fi/`
    }
  ]);

  const all = normalizeAllOploverz(
    makePage(
      `
        <div class="soralist">
          <div class="blix">
            <span>#</span>
            <ul><li><a href="${BASE}/anime/86-eighty-six/">86 Eighty-Six</a></li></ul>
          </div>
          <div class="blix">
            <span>A</span>
            <ul>
              <li><a href="${BASE}/anime/action/">Action</a></li>
              <li><a href="${BASE}/anime/another/">Another</a></li>
            </ul>
          </div>
        </div>
      `,
      BASE
    ),
    BASE
  );
  assert.equal(all.length, 2);
  assert.equal(all[0].startWith, '#');
  assert.equal(all[0].animeList[0].title, '86 Eighty-Six');
  assert.equal(all[1].startWith, 'A');
  assert.equal(all[1].animeList.length, 2);
  assert.equal(all[1].animeList[0].sourceUrl, `${BASE}/anime/action/`);

  const byGenre = normalizeAnimesByGenre(
    makePage(listingHtml({ title: 'One Piece', slug: 'one-piece', epx: 'Ongoing', status: 'Ongoing' }), BASE),
    BASE
  );
  assert.equal(byGenre[0].title, 'One Piece');
});

test('parser Oploverz: detail anime, episode, mirror, download, dan redirect seri', () => {
  const details = normalizeOploverzDetails(makePage(detailHtml, `${BASE}/anime/one-piece/`), BASE);
  assert.equal(details.title, 'One Piece');
  assert.equal(details.score, '8.48');
  assert.equal(details.status, 'Ongoing');
  assert.equal(details.studios, 'Toei Animation');
  assert.equal(details.duration, '24 min');
  assert.equal(details.type, 'TV');
  assert.equal(details.aired, 'November 10, 2022');
  assert.equal(details.episodes, '2');
  assert.equal(details.poster, `${BASE}/wp-content/uploads/one-piece.jpg`);
  assert.deepEqual(details.synopsis.paragraphList, [
    'Luffy mencari harta karun legendaris bernama One Piece.'
  ]);
  assert.equal(details.genreList[0].genreId, 'action');
  assert.equal(details.genreList[0].sourceUrl, `${BASE}/genres/action/`);
  assert.equal(details.episodeList.length, 2);
  assert.equal(details.episodeList[0].title, '1180');
  assert.equal(details.episodeList[0].episodeId, 'one-piece-episode-1180-subtitle-indonesia');
  assert.equal(details.episodeList[0].releaseDate, 'September 27, 2026');
  assert.equal(details.recommendedAnimeList.length, 1);
  assert.equal(details.recommendedAnimeList[0].title, 'Fullmetal Alchemist: Brotherhood');
  assert.equal(details.recommendedAnimeList[0].animeId, 'fullmetal-alchemist-brotherhood');

  const episode = normalizeEpisodeDetails(makePage(episodeHtml, `${BASE}/one-piece-episode-1180-subtitle-indonesia/`), BASE);
  assert.equal(episode.title, 'One Piece Episode 1180 Subtitle Indonesia');
  assert.equal(episode.animeId, 'one-piece');
  assert.equal(episode.releaseTime, 'SEPTEMBER 27, 2026');
  assert.equal(episode.defaultStreamingUrl, 'https://upbolt.to/e/otioz9dipguw');
  assert.equal(episode.hasPrevEpisode, true);
  assert.equal(episode.prevEpisode?.episodeId, 'one-piece-episode-1179-subtitle-indonesia');
  assert.equal(episode.prevEpisode?.sourceUrl, `${BASE}/one-piece-episode-1179-subtitle-indonesia/`);
  assert.equal(episode.hasNextEpisode, false);
  assert.equal(episode.nextEpisode, null);
  assert.equal(episode.server.qualityList[0].serverList.length, 2);
  const firstServer = episode.server.qualityList[0].serverList[0];
  assert.equal(firstServer.title, 'google v2');
  assert.equal(parseServerDetails(firstServer.serverId).url, 'https://upbolt.to/e/otioz9dipguw');
  const secondServer = episode.server.qualityList[0].serverList[1];
  assert.equal(parseServerDetails(secondServer.serverId).url, 'https://www.blogger.com/video.g?token=abc');

  assert.deepEqual(
    episode.download.qualityList.map((quality) => ({
      title: quality.title,
      hosts: quality.urlList.map((item) => item.title)
    })),
    [
      { title: 'mkv 480p', hosts: ['GD', 'VIKING'] },
      { title: 'mkv 720p', hosts: ['GD'] },
      { title: 'mp4 480p', hosts: ['GD'] }
    ]
  );
  assert.equal(episode.info.encoder, 'Toei Animation');
  assert.equal(episode.info.duration, '24 min');
  assert.equal(episode.info.type, 'TV');
  assert.equal(episode.info.genreList[0].genreId, 'action');

  assert.equal(
    parseSeriesSlugFromEpisodePage(parse(episodeHtml)),
    'one-piece'
  );
  assert.equal(parseSeriesSlugFromEpisodePage(parse(detailHtml)), '');
});

test('Oploverz search via alias: page diteruskan ke upstream dan pagination dikembalikan', async () => {
  const html = `
    ${listingHtml({ title: 'One Piece', slug: 'one-piece', epx: 'Completed', status: 'Completed' })}
    <div class="pagination">
      <a class="page-numbers prev" href="${BASE}/page/1/?s=one">Prev</a>
      <a class="page-numbers current">2</a>
      <a class="page-numbers" href="${BASE}/page/3/?s=one">3</a>
      <a class="page-numbers next" href="${BASE}/page/3/?s=one">Next</a>
    </div>
  `;

  await withFetch(
    async (url, headers) => {
      assert.equal(url, `${BASE}/page/2/?s=one`);
      assert.match(headers.get('referer') || '', /^https:\/\/oploverz\.test\/?$/);
      assert.equal(headers.get('sec-fetch-mode'), 'navigate');
      assert.equal(headers.get('sec-fetch-dest'), 'document');
      return new Response(html, {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' }
      });
    },
    async (calls) => {
      const res = await app.request('/api/oploverz/search?q=one&page=2', {}, ENV);
      assert.equal(res.status, 200);
      const body = (await res.json()) as ApiEnvelope<{
        animeList: { title: string; animeId: string; oploverzUrl: string; sourceUrl: string }[];
      }>;
      assert.equal(body.ok, true);
      assert.equal(body.source, 'oploverz');
      assert.equal(body.query, 'one');
      assert.equal(body.data?.animeList.length, 1);
      assert.equal(body.data?.animeList[0].title, 'One Piece');
      assert.equal(body.data?.animeList[0].animeId, 'one-piece');
      assert.equal(body.data?.animeList[0].oploverzUrl, `${BASE}/anime/one-piece/`);
      assert.equal(body.data?.animeList[0].sourceUrl, body.data?.animeList[0].oploverzUrl);
      assert.deepEqual(body.pagination, {
        currentPage: 2,
        prevPage: 1,
        hasPrevPage: true,
        nextPage: 3,
        hasNextPage: true,
        totalPages: 3
      });
      assert.equal(body.meta?.provider, 'oploverz');
      assert.equal(calls.length, 1);
    }
  );
});

test('Oploverz home: mengambil daftar ongoing dan completed dari halaman listing', async () => {
  await withFetch(
    async (url) => {
      const isOngoing = url.includes('status=ongoing');
      const html = isOngoing
        ? listingHtml({ title: 'One Piece', slug: 'one-piece', epx: 'Ongoing', status: 'Ongoing' })
        : listingHtml({ title: 'Naruto', slug: 'naruto', epx: 'Completed', status: 'Completed' });
      return new Response(html, {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' }
      });
    },
    async (calls) => {
      const res = await app.request('/api/oploverz/home', {}, ENV);
      assert.equal(res.status, 200);
      const body = (await res.json()) as ApiEnvelope<{
        ongoing: { animeList: { title: string; sourceUrl: string }[]; sourceUrl: string };
        completed: { animeList: { title: string; sourceUrl: string }[]; sourceUrl: string };
      }>;
      assert.equal(body.ok, true);
      assert.equal(body.data?.ongoing.animeList[0].title, 'One Piece');
      assert.equal(body.data?.completed.animeList[0].title, 'Naruto');
      assert.equal(body.data?.ongoing.sourceUrl, `${BASE}/anime/?status=ongoing&order=update`);
      assert.equal(body.data?.completed.sourceUrl, `${BASE}/anime/?status=completed&order=update`);
      assert.deepEqual(
        calls.map((call) => call.url).sort(),
        [
          `${BASE}/anime/?status=completed&order=update`,
          `${BASE}/anime/?status=ongoing&order=update`
        ]
      );
    }
  );
});

test('Oploverz detail: slug episode diarahkan ke halaman seri induknya', async () => {
  const episodeSlug = 'one-piece-episode-12-subtitle-indonesia';
  await withFetch(
    async (url) => {
      if (url === `${BASE}/anime/${episodeSlug}/`) {
        return new Response('Not Found', { status: 404, headers: { 'content-type': 'text/html' } });
      }
      if (url === `${BASE}/${episodeSlug}/`) {
        return new Response(
          `<h1 class="entry-title">One Piece Episode 12</h1>
           <div class="naveps"><div class="nvs nvsc"><a href="${BASE}/anime/one-piece/">All Episodes</a></div></div>`,
          { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } }
        );
      }
      if (url === `${BASE}/anime/one-piece/`) {
        return new Response(detailHtml, {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' }
        });
      }
      throw new Error(`URL tidak terduga: ${url}`);
    },
    async (calls) => {
      const res = await app.request(`/api/stream/oploverz/detail?id=${episodeSlug}`, {}, ENV);
      assert.equal(res.status, 200);
      const body = (await res.json()) as ApiEnvelope<{
        details: { title: string; requestedEpisodeId?: string; episodeList: unknown[] };
      }>;
      assert.equal(body.ok, true);
      assert.equal(body.data?.details.title, 'One Piece');
      assert.equal(body.data?.details.requestedEpisodeId, episodeSlug);
      assert.equal(body.data?.details.episodeList.length, 2);
      assert.deepEqual(
        calls.map((call) => call.url),
        [
          `${BASE}/anime/${episodeSlug}/`,
          `${BASE}/${episodeSlug}/`,
          `${BASE}/anime/one-piece/`
        ]
      );
    }
  );
});

test('Oploverz server: serverId wajib https dan lolos allowlist dinamis', async () => {
  const forbiddenId = utf8ToBase64Url(
    JSON.stringify({ url: 'https://evil.example/embed/1', title: 'evil' })
  );
  const forbidden = await app.request(
    `/api/stream/oploverz/server?id=${encodeURIComponent(forbiddenId)}`,
    {},
    ENV
  );
  assert.equal(forbidden.status, 403);
  const forbiddenBody = (await forbidden.json()) as ApiEnvelope;
  assert.equal(forbiddenBody.ok, false);
  assert.equal(forbiddenBody.error?.code, 'FORBIDDEN_HOST');

  for (const rawUrl of [
    'http://upbolt.to/e/abc',
    'https://www.blogger.com/video.g?token=abc'
  ]) {
    const allowedId = utf8ToBase64Url(JSON.stringify({ url: rawUrl, title: 'server' }));
    const allowed = await app.request(
      `/api/oploverz/server?id=${encodeURIComponent(allowedId)}`,
      {},
      ENV
    );
    assert.equal(allowed.status, 200);
    const allowedBody = (await allowed.json()) as ApiEnvelope<{ url: string }>;
    assert.equal(allowedBody.ok, true);
    assert.equal(
      readableLinks(String(allowedBody.data?.url)),
      `http://localhost/proxy?${new URLSearchParams({ url: rawUrl.replace(/^http:/, 'https:') })}`
    );
  }

  const badId = utf8ToBase64Url('bukan-json');
  const bad = await app.request(
    `/api/stream/oploverz/server?id=${encodeURIComponent(badId)}`,
    {},
    ENV
  );
  assert.equal(bad.status, 400);
  const badBody = (await bad.json()) as ApiEnvelope;
  assert.equal(badBody.error?.code, 'INVALID_SERVER_ID');

  const missing = await app.request('/api/stream/oploverz/server', {}, ENV);
  assert.equal(missing.status, 400);
  const missingBody = (await missing.json()) as ApiEnvelope;
  assert.equal(missingBody.error?.code, 'VALIDATION_ERROR');
});

test('Oploverz proxy: embed upbolt dan blogger memakai referer/origin dinamis Oploverz', async () => {
  for (const target of [
    'https://upbolt.to/e/abc',
    'https://www.blogger.com/video.g?token=abc'
  ]) {
    await withFetch(
      async (url, headers) => {
        assert.equal(url, target);
        assert.equal(headers.get('referer'), `${BASE}/`);
        assert.equal(headers.get('origin'), BASE);
        return new Response('<html><body>player</body></html>', {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' }
        });
      },
      async () => {
        const res = await app.request(
          `/proxy?url=${encodeURIComponent(target)}`,
          {},
          ENV
        );
        assert.equal(res.status, 200);
        assert.ok((readableLinks(await res.text())).includes('player'));
      }
    );
  }
});

test('registry: provider oploverz terdaftar beserta aksinya', async () => {
  const res = await app.request('/api/stream/providers', {}, ENV);
  assert.equal(res.status, 200);
  const body = (await res.json()) as ApiEnvelope<{
    providers: { id: string; actions: string[] }[];
  }>;
  const provider = body.data?.providers.find((item) => item.id === 'oploverz');
  assert.ok(provider);
  assert.deepEqual(provider?.actions, [
    'home',
    'ongoing',
    'completed',
    'schedule',
    'search',
    'detail',
    'episode',
    'server',
    'genre',
    'genres',
    'list'
  ]);
});
