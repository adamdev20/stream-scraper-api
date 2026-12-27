import type { HTMLElement } from 'node-html-parser';
import {
  base64ToUtf8,
  extractIframeSrc,
  normalizeStreamUrl,
  resolveAbsoluteUrl,
  utf8ToBase64Url
} from '../../core/encoding';
import { BadRequestError, NotFoundError, ParseError } from '../../core/errors';
import { Attr, extractParagraphList, Id, Num, Text } from '../../core/html';
import type { HtmlPage } from '../types';

export { Attr, Id, Num, Text };

export interface OploverzGenreItem {
  title: string;
  genreId: string;
  oploverzUrl: string;
  sourceUrl: string;
}

interface OploverzCardBase {
  title: string;
  poster: string;
  episodes: string;
  animeId: string;
  status: string;
  type: string;
  oploverzUrl: string;
  sourceUrl: string;
}

interface OploverzNavItem {
  title: string;
  episodeId: string;
  oploverzUrl: string;
  sourceUrl: string;
}

const SYNOPSIS_CONTAINER_SELECTORS = [
  '.bixbox.synp .entry-content[itemprop="description"]',
  '.bixbox.synp .entry-content',
  '.entry-content[itemprop="description"]',
  '.synp .entry-content',
  '.synp'
] as const;

const SYNOPSIS_BOILERPLATE_PATTERNS = [
  /^watch streaming\b/i,
  /^download\b/i,
  /^watch\b.*\bepisode\b/i,
  /don'?t forget to (?:click|watch|share)/i,
  /always updated at oploverz/i
];

/**
 * Normalisasi judul Oploverz: rapikan whitespace/tab/newline dan buang
 * segmen identik hasil duplikasi markup (mis. "Judul\t\t\tJudul").
 */
export function normalizeOploverzTitle(raw: string | null | undefined): string {
  const value = String(raw ?? '')
    .replace(/\u00a0/g, ' ')
    .replace(/\r/g, '');

  const segments = value
    .split(/\t+|\n+/)
    .map((segment) => segment.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const seen = new Set<string>();
  const unique: string[] = [];
  for (const segment of segments) {
    const key = segment.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(segment);
  }

  return unique.join(' ').replace(/\s+/g, ' ').trim();
}

/** Ambil src gambar Oploverz (lazy-load aware) sebagai URL absolut. */
export const Src = (el: HTMLElement | null | undefined, baseUrl: string): string => {
  const raw =
    ['data-lazy-src', 'data-src', 'data-original', 'src']
      .map((attribute) => el?.getAttribute(attribute))
      .find((value) => value && !value.startsWith('data:')) ||
    el?.getAttribute('srcset')?.trim().split(/\s+/)[0] ||
    '';
  const url = normalizeStreamUrl(raw);
  if (!url) return '';
  try {
    return new URL(url, baseUrl).toString();
  } catch {
    return url;
  }
};

export const OploverzSrc = (el: HTMLElement | null | undefined, baseUrl: string): string => {
  const href = el?.getAttribute('href');
  if (!href) return '';
  return resolveAbsoluteUrl(href, baseUrl);
};

function cleanSynopsisParagraphs(paragraphs: string[]): string[] {
  return paragraphs.filter(
    (paragraph) =>
      paragraph &&
      !SYNOPSIS_BOILERPLATE_PATTERNS.some((pattern) => pattern.test(paragraph.trim()))
  );
}

/** Normalisasi URL mirror/server menjadi https absolut; selain itu string kosong. */
function normalizeMirrorUrl(raw: string, baseUrl?: string): string {
  const normalized = normalizeStreamUrl(String(raw || '').trim());
  if (!normalized) return '';

  let parsed: URL;
  try {
    parsed = baseUrl ? new URL(normalized, baseUrl) : new URL(normalized);
  } catch {
    return '';
  }
  if (parsed.protocol === 'http:') parsed.protocol = 'https:';
  if (parsed.protocol !== 'https:') return '';
  return parsed.toString();
}

export function decodeMirrorOption(rawValue = '', baseUrl: string): string {
  const trimmed = String(rawValue || '').trim();
  if (!trimmed) return '';

  if (/^(?:https?:)?\/\//i.test(trimmed) || trimmed.startsWith('/')) {
    return normalizeMirrorUrl(trimmed, baseUrl);
  }

  try {
    const decoded = base64ToUtf8(trimmed).trim();
    if (decoded.includes('<iframe')) {
      return normalizeMirrorUrl(extractIframeSrc(decoded), baseUrl);
    }
    if (/^(?:https?:)?\/\//i.test(decoded) || decoded.startsWith('/')) {
      return normalizeMirrorUrl(decoded, baseUrl);
    }
  } catch {
    return '';
  }

  return '';
}

export function parseOploverzCard(el: HTMLElement, baseUrl: string): OploverzCardBase {
  const anchor = el.querySelector('.bsx a') || el.querySelector('a');
  const rawTitle =
    Text(el.querySelector('h2')) || Attr(anchor, 'title') || Text(el.querySelector('.tt'));
  const title = normalizeOploverzTitle(rawTitle);
  const rawEp = Text(el.querySelector('.epx'));
  const epMatch = rawEp.match(/Ep(?:isode)?\s*(\d+(?:\.\d+)?)/i) || rawEp.match(/(\d+(?:\.\d+)?)/);
  const statusLabel = Text(el.querySelector('.status'));
  const status =
    statusLabel || (/^(?:ongoing|completed)$/i.test(rawEp.trim()) ? rawEp.trim() : '');
  const sourceUrl = OploverzSrc(anchor, baseUrl);

  return {
    title,
    poster: Src(el.querySelector('img'), baseUrl),
    episodes: epMatch ? epMatch[1] : rawEp,
    animeId: Id(anchor),
    status,
    type: Text(el.querySelector('.typez')),
    oploverzUrl: sourceUrl,
    sourceUrl
  };
}

export function parseTextCard(el: HTMLElement, baseUrl: string) {
  const sourceUrl = OploverzSrc(el, baseUrl);
  return {
    title: normalizeOploverzTitle(Text(el)),
    id: Id(el),
    oploverzUrl: sourceUrl,
    sourceUrl
  };
}

export function parseTextGenreList(elems: HTMLElement[], baseUrl: string): OploverzGenreItem[] {
  return elems.map((el) => {
    const { id, title, oploverzUrl, sourceUrl } = parseTextCard(el, baseUrl);
    return {
      title,
      genreId: id,
      oploverzUrl,
      sourceUrl
    };
  });
}

export function parseSpeMap(root: HTMLElement): Record<string, string> {
  const map: Record<string, string> = {};
  const spans = root.querySelectorAll('.spe span');
  spans.forEach((span) => {
    const labelEl = span.querySelector('b');
    if (!labelEl) return;
    const key = Text(labelEl).replace(/:/g, '').trim().toLowerCase();
    const fullText = Text(span);
    const val = fullText.replace(Text(labelEl), '').replace(/^:\s*/, '').trim();
    if (key) map[key] = val;
  });
  return map;
}

export function parseOngoingOploverz(page: HtmlPage, baseUrl: string): OploverzCardBase[] {
  const items = page.document.querySelectorAll('.listupd .bs');
  const animeList = items.map((el) => parseOploverzCard(el, baseUrl));

  if (animeList.length === 0) {
    throw new ParseError('Daftar anime ongoing tidak ditemukan pada halaman Oploverz');
  }

  return animeList;
}

export function parseCompletedOploverz(page: HtmlPage, baseUrl: string) {
  const items = page.document.querySelectorAll('.listupd .bs');
  const animeList = items.map((el) => ({
    ...parseOploverzCard(el, baseUrl),
    score: Text(el.querySelector('.numscore')) || Text(el.querySelector('.scr'))
  }));

  if (animeList.length === 0) {
    throw new ParseError('Daftar anime completed tidak ditemukan pada halaman Oploverz');
  }

  return animeList;
}

export function parseHome(
  ongoingPage: HtmlPage,
  completedPage: HtmlPage,
  baseUrl: string
) {
  const ongoingUrl = `${baseUrl}/anime/?status=ongoing&order=update`;
  const completedUrl = `${baseUrl}/anime/?status=completed&order=update`;

  return {
    ongoing: {
      oploverzUrl: ongoingUrl,
      sourceUrl: ongoingUrl,
      animeList: parseOngoingOploverz(ongoingPage, baseUrl)
    },
    completed: {
      oploverzUrl: completedUrl,
      sourceUrl: completedUrl,
      animeList: parseCompletedOploverz(completedPage, baseUrl)
    }
  };
}

export function parseSchedules(page: HtmlPage, baseUrl: string) {
  const { document } = page;
  const dayBoxes = document.querySelectorAll('.bixbox.schedulepage, .sch_list');
  const scheduleList = dayBoxes
    .map((box) => {
      const title = normalizeOploverzTitle(
        Text(box.querySelector('.releases h3')) ||
          Text(box.querySelector('.releases h2')) ||
          Text(box.querySelector('h3')) ||
          Text(box.querySelector('h2'))
      );
      const itemElems = box.querySelectorAll('.listupd .bs');
      const animeList = itemElems
        .map((el) => {
          const anchor = el.querySelector('.bsx a') || el.querySelector('a');
          const sourceUrl = OploverzSrc(anchor, baseUrl);
          return {
            title: normalizeOploverzTitle(
              Text(el.querySelector('.tt')) || Attr(anchor, 'title')
            ),
            animeId: Id(anchor),
            poster: Src(el.querySelector('img'), baseUrl),
            episodes: Text(el.querySelector('.sb')) || Text(el.querySelector('.epx')),
            releaseTime: Text(el.querySelector('.epx')),
            oploverzUrl: sourceUrl,
            sourceUrl
          };
        })
        .filter((anime) => anime.title && anime.animeId);

      return { title, animeList };
    })
    .filter((day) => day.title && day.animeList.length > 0);

  if (scheduleList.length === 0) {
    throw new ParseError('Jadwal rilis anime tidak ditemukan pada halaman Oploverz');
  }

  return scheduleList;
}

export function parseSearchedOploverz(page: HtmlPage, baseUrl: string) {
  const items = page.document.querySelectorAll('.listupd .bs');
  const animeList = items.map((el) => ({
    ...parseOploverzCard(el, baseUrl),
    score: Text(el.querySelector('.numscore')) || Text(el.querySelector('.scr')),
    genreList: [] as OploverzGenreItem[]
  }));

  if (animeList.length === 0) {
    throw new NotFoundError('Anime yang dicari tidak ditemukan');
  }

  return animeList;
}

export function parseAllOploverz(page: HtmlPage, baseUrl: string) {
  const { document } = page;
  const primaryGroups = document.querySelectorAll('.soralist .blix');
  const groupElems = primaryGroups.length > 0 ? primaryGroups : document.querySelectorAll('.blix');

  const list = groupElems
    .map((group) => {
      const startWith = normalizeOploverzTitle(Text(group.querySelector('span')));
      const animeElems = group.querySelectorAll('ul a');
      const animeList = animeElems
        .map((el) => {
          const sourceUrl = OploverzSrc(el, baseUrl);
          return {
            title: normalizeOploverzTitle(Text(el)),
            animeId: Id(el),
            oploverzUrl: sourceUrl,
            sourceUrl
          };
        })
        .filter((item) => item.title && item.animeId);

      return { startWith, animeList };
    })
    .filter((group) => group.startWith || group.animeList.length > 0);

  if (list.length === 0) {
    throw new ParseError('Daftar anime tidak ditemukan pada halaman Oploverz');
  }

  return list;
}

export function parseAllGenres(page: HtmlPage, baseUrl: string): OploverzGenreItem[] {
  const { document } = page;
  const inputs = document.querySelectorAll('.quickfilter input[name="genre[]"]');
  const genreList = inputs
    .map((input) => {
      const genreId = Attr(input, 'value').trim();
      if (!genreId) return null;
      const inputId = Attr(input, 'id');
      const label = inputId ? document.querySelector(`label[for="${inputId}"]`) : null;
      const title = normalizeOploverzTitle(Text(label)) || genreId;
      const sourceUrl = `${baseUrl}/genres/${genreId}/`;
      return {
        title,
        genreId,
        oploverzUrl: sourceUrl,
        sourceUrl
      };
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item));

  if (genreList.length === 0) {
    throw new ParseError('Daftar genre tidak ditemukan pada halaman Oploverz');
  }

  return genreList;
}

export function parseAnimesByGenre(page: HtmlPage, baseUrl: string) {
  const items = page.document.querySelectorAll('.listupd .bs');
  const animeList = items.map((el) => parseOploverzCard(el, baseUrl));

  if (animeList.length === 0) {
    throw new ParseError('Anime untuk genre tersebut tidak ditemukan');
  }

  return animeList;
}

export function parseOploverzDetails(page: HtmlPage, baseUrl: string) {
  const { document } = page;
  const title = normalizeOploverzTitle(
    Text(document.querySelector('.animefull h1.entry-title')) ||
      Text(document.querySelector('h1.entry-title'))
  );
  if (!title) {
    throw new ParseError('Detail anime tidak ditemukan pada halaman Oploverz');
  }

  const infoRoot = document.querySelector('.animefull') || document;
  const spe = parseSpeMap(infoRoot);
  const synopsis = {
    paragraphList: cleanSynopsisParagraphs(
      extractParagraphList(document, SYNOPSIS_CONTAINER_SELECTORS)
    )
  };

  const primaryGenreElems = document.querySelectorAll('.animefull .genxed a');
  const genreElems =
    primaryGenreElems.length > 0 ? primaryGenreElems : document.querySelectorAll('.genxed a');
  const genreList = parseTextGenreList(genreElems, baseUrl);

  const epElems = document.querySelectorAll('.eplister li');
  const seenEpisodes = new Set<string>();
  const episodeList = epElems
    .map((li) => {
      const anchor = li.querySelector('a');
      if (!anchor) return null;
      const epNum = Text(li.querySelector('.epl-num'));
      const epSubTitle = normalizeOploverzTitle(Text(li.querySelector('.epl-title')));
      const releaseDate = Text(li.querySelector('.epl-date'));
      const sourceUrl = OploverzSrc(anchor, baseUrl);

      return {
        title: epNum || epSubTitle || '0',
        episodeTitle: epSubTitle,
        releaseDate,
        episodeId: Id(anchor),
        oploverzUrl: sourceUrl,
        sourceUrl
      };
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
    .filter((item) => {
      const key = item.episodeId || item.title;
      if (seenEpisodes.has(key)) return false;
      seenEpisodes.add(key);
      return true;
    });

  const recElems = document.querySelectorAll('.bixbox .listupd .bs');
  const recommendedAnimeList = recElems
    .map((el) => {
      const anchor = el.querySelector('.bsx a') || el.querySelector('a');
      const sourceUrl = OploverzSrc(anchor, baseUrl);
      return {
        title: normalizeOploverzTitle(
          Text(el.querySelector('h2')) || Attr(anchor, 'title') || Text(el.querySelector('.tt'))
        ),
        animeId: Id(anchor),
        poster: Src(el.querySelector('img'), baseUrl),
        oploverzUrl: sourceUrl,
        sourceUrl
      };
    })
    .filter((anime) => anime.title && anime.animeId);

  const rawRating = Text(document.querySelector('.rating strong'), /Rating\s*([\d.]+)/i);
  const metaRating = Attr(document.querySelector('meta[itemprop="ratingValue"]'), 'content');

  return {
    title,
    japanese: Text(document.querySelector('.alter')),
    score: rawRating || metaRating || Text(document.querySelector('.numscore')),
    producers: spe.producers || spe.casts || '',
    type: spe.type || 'TV',
    status: spe.status || '',
    episodes: spe.episodes || String(episodeList.length || ''),
    duration: spe.duration || '',
    aired: spe['released on'] || spe.released || '',
    studios: spe.studio || spe.studios || '',
    poster: Src(
      document.querySelector('.animefull .thumb img') || document.querySelector('.thumb img'),
      baseUrl
    ),
    synopsis,
    batch: null,
    genreList,
    episodeList,
    recommendedAnimeList
  };
}

export function parseSeriesSlugFromEpisodePage(document: HTMLElement): string {
  if (document.querySelector('.eplister')) return '';
  const seriesAnchor =
    document.querySelector('.naveps .nvsc a') ||
    document.querySelector('.single-info .infox h2 a') ||
    document.querySelector('.single-info .infolimit h2 a') ||
    document.querySelector('.year a[href*="/anime/"]');
  if (!seriesAnchor) return '';
  const href = Attr(seriesAnchor, 'href').replace(/[?#].*$/, '').replace(/\/+$/, '');
  const slug = href.split('/').filter(Boolean).pop() || '';
  return /-episode-\d+/i.test(slug) ? '' : slug;
}

export function parseEpisodeDetails(page: HtmlPage, baseUrl: string) {
  const { document } = page;
  const title = normalizeOploverzTitle(Text(document.querySelector('h1.entry-title')));
  if (!title) {
    throw new ParseError('Detail episode anime tidak ditemukan pada halaman Oploverz');
  }

  const navAnchors = document.querySelectorAll('.naveps .nvs a');
  let prevEpisode: OploverzNavItem | null = null;
  let nextEpisode: OploverzNavItem | null = null;

  navAnchors.forEach((a) => {
    const rel = Attr(a, 'rel').toLowerCase();
    const label = Text(a).toLowerCase();
    const sourceUrl = OploverzSrc(a, baseUrl);
    const obj = {
      episodeId: Id(a),
      oploverzUrl: sourceUrl,
      sourceUrl
    };

    if (rel === 'prev' || label.includes('prev')) {
      prevEpisode = { ...obj, title: 'Prev' };
    } else if (rel === 'next' || label.includes('next')) {
      nextEpisode = { ...obj, title: 'Next' };
    }
  });

  const seriesAnchor =
    document.querySelector('.naveps .nvsc a') ||
    document.querySelector('.single-info .infox h2 a') ||
    document.querySelector('.single-info .infolimit h2 a') ||
    document.querySelector('.year a[href*="/anime/"]');
  const animeId = Id(seriesAnchor);

  const mirrorOptions = document.querySelectorAll('select.mirror option');
  let firstMirrorUrl = '';
  const serverList = mirrorOptions
    .map((opt) => {
      const rawVal = Attr(opt, 'value');
      const label = Text(opt);
      if (!rawVal || !label) return null;

      const embedUrl = decodeMirrorOption(rawVal, baseUrl);
      if (!embedUrl) return null;
      if (!firstMirrorUrl) firstMirrorUrl = embedUrl;

      const serverId = utf8ToBase64Url(
        JSON.stringify({
          url: embedUrl,
          title: label
        })
      );

      return { title: label, serverId };
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item));

  const server = {
    title: 'Server',
    qualityList:
      serverList.length > 0 ? [{ title: 'Default', serverList }] : []
  };

  const iframeSrc = normalizeMirrorUrl(
    Src(document.querySelector('#pembed iframe, .player-embed iframe, #embed_holder iframe'), baseUrl),
    baseUrl
  );
  const defaultStreamingUrl = iframeSrc || firstMirrorUrl || '';

  type DownloadQualityItem = {
    title: string;
    size: string;
    urlList: Array<{ title: string; url: string }>;
  };
  const downloadQualityList: DownloadQualityItem[] = [];
  const formatBlocks = document.querySelectorAll('.soraddlx');
  if (formatBlocks.length > 0) {
    formatBlocks.forEach((block) => {
      const format = normalizeOploverzTitle(
        Text(block.querySelector('.sorattlx h3')) || Text(block.querySelector('.sorattlx'))
      );
      block.querySelectorAll('.soraurlx').forEach((row) => {
        const quality = normalizeOploverzTitle(Text(row.querySelector('strong')));
        const urlList = row
          .querySelectorAll('a')
          .map((a) => ({ title: Text(a), url: Attr(a, 'href') }))
          .filter((item) => Boolean(item.url));
        if (urlList.length === 0) return;
        downloadQualityList.push({
          title: [format, quality].filter(Boolean).join(' '),
          size: '',
          urlList
        });
      });
    });
  } else {
    document.querySelectorAll('.soraurlx').forEach((row) => {
      const quality = normalizeOploverzTitle(Text(row.querySelector('strong')));
      const urlList = row
        .querySelectorAll('a')
        .map((a) => ({ title: Text(a), url: Attr(a, 'href') }))
        .filter((item) => Boolean(item.url));
      if (urlList.length === 0) return;
      downloadQualityList.push({ title: quality, size: '', urlList });
    });
  }

  const download = {
    title: 'Download',
    qualityList: downloadQualityList
  };

  const spe = parseSpeMap(document.querySelector('.single-info') || document);
  const primaryGenreElems = document.querySelectorAll('.single-info .genxed a');
  const genreElems =
    primaryGenreElems.length > 0 ? primaryGenreElems : document.querySelectorAll('.genxed a');
  const genreList = parseTextGenreList(genreElems, baseUrl);

  const releaseTime = (
    Text(document.querySelector('.year .updated')) ||
    Text(document.querySelector('.updated'))
  ).toUpperCase();

  return {
    title,
    animeId,
    releaseTime,
    defaultStreamingUrl,
    hasPrevEpisode: Boolean(prevEpisode),
    prevEpisode,
    hasNextEpisode: Boolean(nextEpisode),
    nextEpisode,
    server,
    download,
    info: {
      credit: spe.fansub || spe['posted by'] || '',
      encoder: spe.studio || '',
      duration: spe.duration || '',
      type: spe.type || 'TV',
      genreList,
      episodeList: [] as OploverzNavItem[]
    }
  };
}

export function parseServerDetails(serverId: string): { url: string } {
  let payload: unknown;
  try {
    payload = JSON.parse(base64ToUtf8(serverId)) as unknown;
  } catch {
    throw new BadRequestError('Parameter id/serverId tidak valid', 'INVALID_SERVER_ID');
  }

  const rawUrl =
    payload && typeof payload === 'object' && 'url' in payload
      ? (payload as { url?: unknown }).url
      : '';
  const rawText = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!rawText) {
    throw new NotFoundError('URL server video tidak ditemukan');
  }

  const url = normalizeMirrorUrl(rawText);
  if (!url) {
    throw new BadRequestError('URL server video tidak valid atau bukan https', 'INVALID_SERVER_ID');
  }

  return { url };
}

export function parsePagination(document: HTMLElement, currentPage = 1) {
  function pageFromHref(el: HTMLElement | null | undefined): number | null {
    const href = el?.getAttribute('href') || '';
    const match = href.match(/[?&]page=(\d+)/) || href.match(/\/page\/(\d+)\/?/);
    return match ? Number(match[1]) || null : null;
  }

  const paginationEl = document.querySelector('.pagination');
  if (paginationEl) {
    const curEl = paginationEl.querySelector('.page-numbers.current');
    const cur = Num(curEl) || pageFromHref(curEl) || currentPage;
    const prevEl = paginationEl.querySelector('.page-numbers.prev');
    const nextEl = paginationEl.querySelector('.page-numbers.next');
    const nums = paginationEl
      .querySelectorAll('.page-numbers')
      .map((el) => Num(el) || pageFromHref(el))
      .filter((value): value is number => Boolean(value));
    const totalPages = nums.length > 0 ? Math.max(...nums) : cur;

    return {
      currentPage: cur,
      prevPage: prevEl ? Math.max(1, cur - 1) : null,
      hasPrevPage: Boolean(prevEl),
      nextPage: nextEl ? cur + 1 : null,
      hasNextPage: Boolean(nextEl),
      totalPages
    };
  }

  const hpageEl = document.querySelector('.hpage');
  if (hpageEl) {
    const prevBtn = hpageEl.querySelector('a.l');
    const nextBtn = hpageEl.querySelector('a.r');
    return {
      currentPage,
      prevPage: prevBtn ? Math.max(1, currentPage - 1) : null,
      hasPrevPage: Boolean(prevBtn),
      nextPage: nextBtn ? currentPage + 1 : null,
      hasNextPage: Boolean(nextBtn),
      totalPages: null
    };
  }

  return null;
}
