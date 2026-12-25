import test from 'node:test';
import assert from 'node:assert/strict';
import { parse } from 'node-html-parser';
import {
  normalizeAnimeDetails,
  normalizeSearchedAnimes
} from '../src/providers/otakudesu/normalizers';
import { normalizeDonghuaDetails, normalizeHome } from '../src/providers/donghive/normalizers';
import {
  decodeMirrorOption,
  parseSeriesSlugFromEpisodePage,
  parseServerDetails
} from '../src/providers/donghive/parsers';
import { utf8ToBase64Url } from '../src/core/encoding';
import { makePage } from './helpers';
test('parser Donghive: normalisasi judul tanpa tab/duplikasi dan synopsis.paragraphList', () => {
  const homeHtml = `
    <div class="bixbox">
      <div class="listupd">
        <article class="bs">
          <div class="bsx">
            <a href="/warriors-brisk-in-snow-episode-04/" title="Warriors Brisk in Snow Episode 04 Subtitle Indonesia">
              <img data-src="/wp-content/uploads/warriors.jpg" />
              <div class="tt">Warriors Brisk in Snow\t\t\tWarriors Brisk in Snow</div>
              <div class="epx">Episode 04</div>
            </a>
          </div>
        </article>
      </div>
    </div>
  `;
  const home = normalizeHome(makePage(homeHtml, 'https://donghive.test/'), 'https://donghive.test');
  const ongoingCard = home.ongoing.animeList[0];
  assert.equal(ongoingCard.title, 'Warriors Brisk in Snow');
  assert.ok(!ongoingCard.title.includes('\t'));
  assert.equal(ongoingCard.poster, 'https://donghive.test/wp-content/uploads/warriors.jpg');
  assert.equal(
    ongoingCard.donghiveUrl,
    'https://donghive.test/warriors-brisk-in-snow-episode-04/'
  );
  assert.equal(ongoingCard.sourceUrl, ongoingCard.donghiveUrl);

  const detailHtml = `
    <h1 class="entry-title">Honor of Kings</h1>
    <div class="thumb"><img data-src="/poster.jpg" /></div>
    <div class="bixbox synp">
      <div class="releases"><h2>Synopsis Honor of Kings</h2></div>
      <div class="entry-content" itemprop="description">
        <p>Paragraf pertama sinopsis.</p>
        <p>Paragraf kedua sinopsis.</p>
      </div>
    </div>
    <div class="bixbox">
      <div class="listupd">
        <article class="bs">
          <div class="bsx">
            <a href="/honor-of-kings-destiny-arc/">
              <img data-src="/rec.jpg" />
              <div class="tt">Honor of Kings: Destiny Arc\t\t\tHonor of Kings: Destiny Arc</div>
            </a>
          </div>
        </article>
      </div>
    </div>
  `;
  const details = normalizeDonghuaDetails(
    makePage(detailHtml, 'https://donghive.test/honor-of-kings/'),
    'https://donghive.test'
  );
  assert.deepEqual(details.synopsis.paragraphList, [
    'Paragraf pertama sinopsis.',
    'Paragraf kedua sinopsis.'
  ]);
  const recommended = details.recommendedAnimeList[0];
  assert.equal(recommended.title, 'Honor of Kings: Destiny Arc');
  assert.ok(!recommended.title.includes('\t'));
  assert.equal(recommended.poster, 'https://donghive.test/rec.jpg');
  assert.equal(recommended.donghiveUrl, 'https://donghive.test/honor-of-kings-destiny-arc/');
  assert.equal(recommended.sourceUrl, recommended.donghiveUrl);
});

test('parser Donghive: daftar episode dari .eplister li dan sinopsis tanpa teks tema', () => {
  const detailHtml = `
    <h1 class="entry-title">Against the Gods</h1>
    <div class="bixbox synp">
      <div class="releases"><h2>Synopsis Against the Gods</h2></div>
      <div class="entry-content" itemprop="description">
        <p>Against the Gods Subtitle Indonesia</p>
      </div>
      <div class="mindesc"><div class="desc">
        Watch streaming <b>Against the Gods English Subbed</b> on Donghive.
        Don't forget to watch online streaming of various quality.
      </div></div>
    </div>
    <div class="bixbox">
      <div class="eplister">
        <div class="ephead"><div class="eph-num">Ep</div></div>
        <ul>
          <li><a href="/against-the-gods-episode-68-subtitle-indonesia/">
            <div class="epl-num">68</div><div class="epl-title">Against the Gods Episode 68</div><div class="epl-date">Desember 17, 2026</div>
          </a></li>
          <li><a href="/against-the-gods-episode-67-subtitle-indonesia/">
            <div class="epl-num">67</div><div class="epl-title">Against the Gods Episode 67</div><div class="epl-date">Desember 10, 2026</div>
          </a></li>
          <li><a href="/against-the-gods-episode-67-subtitle-indonesia/">
            <div class="epl-num">67</div><div class="epl-title">Against the Gods Episode 67</div><div class="epl-date">Desember 10, 2026</div>
          </a></li>
        </ul>
      </div>
    </div>
  `;
  const details = normalizeDonghuaDetails(
    makePage(detailHtml, 'https://donghive.test/against-the-gods/'),
    'https://donghive.test'
  );

  assert.equal(details.episodeList.length, 2);
  assert.equal(details.episodeList[0].title, '68');
  assert.equal(details.episodeList[0].episodeId, 'against-the-gods-episode-68-subtitle-indonesia');
  assert.equal(details.episodeList[1].releaseDate, 'Desember 10, 2026');

  // Sinopsis memakai konten .entry-content, bukan teks tema dari .desc.
  assert.deepEqual(details.synopsis.paragraphList, ['Against the Gods Subtitle Indonesia']);
});

test('parser Donghive: halaman episode menunjuk ke seri induknya', () => {
  const episodeHtml = `
    <h1 class="entry-title">Renegade Immortal Episode 172 Subtitle Indonesia</h1>
    <div class="naveps bignav">
      <div class="nvs"><a rel="prev" href="https://donghive.test/renegade-immortal-episode-171-subtitle-indonesia/">Prev</a></div>
      <div class="nvs nvsc"><a href="https://donghive.test/renegade-immortal/" aria-label="All Episodes">All Episodes</a></div>
    </div>
    <div class="mctn"><p>Renegade Immortal Episode 172 Subtitle Indonesia</p></div>
  `;
  assert.equal(
    parseSeriesSlugFromEpisodePage(parse(episodeHtml)),
    'renegade-immortal'
  );

  // Halaman seri (punya .eplister) tidak dianggap halaman episode.
  const seriesHtml = `
    <h1 class="entry-title">Renegade Immortal</h1>
    <div class="naveps bignav"><div class="nvs nvsc"><a href="https://donghive.test/renegade-immortal/">All Episodes</a></div></div>
    <div class="eplister"><ul><li><a href="/renegade-immortal-episode-172-subtitle-indonesia/"><div class="epl-num">172</div></a></li></ul></div>
  `;
  assert.equal(parseSeriesSlugFromEpisodePage(parse(seriesHtml)), '');

  // Tautan yang isinya episode (bukan seri) tidak dipakai.
  const weirdHtml = `
    <div class="naveps"><div class="nvs nvsc"><a href="https://donghive.test/renegade-immortal-episode-171-subtitle-indonesia/">Semua Episode</a></div></div>
  `;
  assert.equal(parseSeriesSlugFromEpisodePage(parse(weirdHtml)), '');
});

test('parser Otakudesu: synopsis.paragraphList dan base URL dinamis', () => {
  const html = `
    <div class="infozingle">
      <p><b>Title:</b> Hotaru no Yomeiri</p>
      <p><b>Japanese:</b> Hotaru no Yomeiri</p>
    </div>
    <div class="fotoanime"><img data-src="/img/poster.jpg" /></div>
    <div class='sinopc'>
      <p>Paragraf pertama Otakudesu.</p>
      <p>Paragraf kedua Otakudesu.</p>
    </div>
    <div class="isi-recommend-anime-series">
      <div class="isi-konten">
        <div class="isi-anime"><a href="/anime/rekomendasi/"><img data-src="/img/rec.jpg" /></a></div>
        <div class="judul-anime">Rekomendasi</div>
      </div>
    </div>
  `;
  const details = normalizeAnimeDetails(
    makePage(html, 'https://otakudesu.test/anime/hotaru/'),
    'https://otakudesu.test'
  );
  assert.deepEqual(details.synopsis.paragraphList, [
    'Paragraf pertama Otakudesu.',
    'Paragraf kedua Otakudesu.'
  ]);
  assert.equal(details.poster, 'https://otakudesu.test/img/poster.jpg');
  assert.equal(
    details.recommendedAnimeList[0].poster,
    'https://otakudesu.test/img/rec.jpg'
  );
  assert.equal(
    details.recommendedAnimeList[0].otakudesuUrl,
    'https://otakudesu.test/anime/rekomendasi/'
  );
});

test('parser Otakudesu: placeholder pembatas-episode difilter dari daftar episode', () => {
  const html = `
    <div class="infozingle">
      <p><b>Title:</b> One Piece</p>
    </div>
    <div class="fotoanime"><img data-src="/img/one-piece.jpg" /></div>
    <div class="smokelister">Episode</div>
    <div>
      <ul>
        <li><a href="https://otakudesu.test/episode/wpoiec-episode-2-sub-indo/">Episode 2</a></li>
        <li><a href="https://otakudesu.test/episode/pembatas-episode-episode-1-900-dalam-proses/">Episode 1</a></li>
        <li><a href="https://otakudesu.test/episode/wpoiec-episode-1-sub-indo/">Episode 1</a></li>
      </ul>
    </div>
  `;
  const details = normalizeAnimeDetails(
    makePage(html, 'https://otakudesu.test/anime/one-piece/'),
    'https://otakudesu.test'
  );
  assert.deepEqual(
    details.episodeList.map((episode) => episode.episodeId),
    ['wpoiec-episode-2-sub-indo', 'wpoiec-episode-1-sub-indo']
  );
});

test('parser Donghive: normalisasi URL mirror/server wajib https', () => {
  // URL http dinaikkan ke https; path relatif di-resolve terhadap baseUrl.
  assert.equal(
    decodeMirrorOption('http://cdn.donghive.test/embed/1', 'https://donghive.test'),
    'https://cdn.donghive.test/embed/1'
  );
  assert.equal(
    decodeMirrorOption('/embed/abc', 'https://donghive.test'),
    'https://donghive.test/embed/abc'
  );
  assert.equal(
    decodeMirrorOption(utf8ToBase64Url('https://cdn.donghive.test/e/2'), 'https://donghive.test'),
    'https://cdn.donghive.test/e/2'
  );
  assert.equal(
    decodeMirrorOption(
      utf8ToBase64Url('<iframe src="https://cdn.donghive.test/e/3"></iframe>'),
      'https://donghive.test'
    ),
    'https://cdn.donghive.test/e/3'
  );
  assert.equal(decodeMirrorOption('ftp://cdn.donghive.test/e/4', 'https://donghive.test'), '');
  assert.equal(decodeMirrorOption('javascript:alert(1)', 'https://donghive.test'), '');

  const parsed = parseServerDetails(
    utf8ToBase64Url(JSON.stringify({ url: 'http://cdn.donghive.test/embed/5' }))
  );
  assert.equal(parsed.url, 'https://cdn.donghive.test/embed/5');
  assert.throws(
    () => parseServerDetails(utf8ToBase64Url(JSON.stringify({ url: 'ftp://cdn.donghive.test/5' }))),
    (error: unknown) => (error as { code?: string }).code === 'INVALID_SERVER_ID'
  );
  assert.throws(
    () => parseServerDetails('bukan-base64-json'),
    (error: unknown) => (error as { code?: string }).code === 'INVALID_SERVER_ID'
  );
});

test('parser Otakudesu: search menghasilkan daftar anime dari markup pencarian', () => {
  const html = `
    <ul class="chivsrc">
      <li>
        <a href="https://otakudesu.test/anime/tokyo-revengers/">
          <h2>Tokyo Revengers</h2>
          <img data-src="/img/tokyo.jpg" />
        </a>
        <div class="lch"><a href="https://otakudesu.test/genres/action/">Action</a></div>
        <div class="smokelabel">Completed</div>
        <div class="set">7.90</div>
      </li>
    </ul>
  `;
  const list = normalizeSearchedAnimes(
    makePage(html, 'https://otakudesu.test/?s=tokyo&post_type=anime'),
    'https://otakudesu.test'
  );
  assert.equal(list[0].title, 'Tokyo Revengers');
  assert.equal(list[0].animeId, 'tokyo-revengers');
  assert.equal(list[0].poster, 'https://otakudesu.test/img/tokyo.jpg');
  assert.equal(list[0].status, 'Completed');
  assert.equal(list[0].score, '7.90');
});

test('parser Otakudesu: episode dengan nomor sama dideduplikasi', () => {
  const html = `
    <div class="infozingle">
      <p><b>Title:</b> One Piece</p>
    </div>
    <div class="fotoanime"><img src="/img/one-piece.jpg" /></div>
    <div class="smokelister">Episode</div>
    <div>
      <ul>
        <li><a href="https://otakudesu.test/episode/wpoiec-episode-3-sub-indo/">Episode 3</a></li>
        <li><a href="https://otakudesu.test/episode/wpoiec-episode-2-sub-indo/">Episode 2</a></li>
        <li><a href="https://otakudesu.test/episode/wpoiec-episode-2-dup-sub-indo/">Episode 2</a></li>
        <li><a href="https://otakudesu.test/episode/wpoiec-episode-1-sub-indo/">Episode 1</a></li>
      </ul>
    </div>
  `;
  const details = normalizeAnimeDetails(
    makePage(html, 'https://otakudesu.test/anime/one-piece/'),
    'https://otakudesu.test'
  );
  assert.deepEqual(
    details.episodeList.map((episode) => episode.title),
    ['3', '2', '1']
  );
});

