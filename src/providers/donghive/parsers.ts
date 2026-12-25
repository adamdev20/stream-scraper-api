import type { HTMLElement } from 'node-html-parser';
import { base64ToUtf8, extractIframeSrc, normalizeStreamUrl, utf8ToBase64Url } from '../../core/encoding';
import { BadRequestError, NotFoundError, ParseError } from '../../core/errors';
import { Attr, extractParagraphList, Id, Num, Text } from '../../core/html';
import type { HtmlPage } from '../types';

export { Attr, Id, Num, Text };

/**
 * Normalisasi judul Donghive: rapikan whitespace/tab/newline dan buang
 * segmen identik hasil duplikasi markup (mis. "Judul\t\t\tJudul").
 */
export function normalizeDonghiveTitle(
  raw: string | null | undefined,
  options: { stripEpisodeSuffix?: boolean } = {}
): string {
  const value = String(raw ?? '')
    .replace(/\u00a0/g, ' ')
    .replace(/\r/g, '');

  const segments = value
    .split(/\t+|\n+/)
    .map((segment) => segment.replace(/\s+/g, ' ').trim())
    .map((segment) =>
      options.stripEpisodeSuffix
        ? segment.replace(/\s+Episode\s+\d+(?:\.\d+)?\b.*$/i, '').trim()
        : segment
    )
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

/** Ambil src gambar Donghive (lazy-load aware) sebagai URL absolut. */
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

/**
 * Halaman episode Donghive bukan halaman seri: tidak punya daftar episode dan
 * sinopsisnya hanya berisi judul episode. Tautan seri induk ada di navigasi
 * "All Episodes" (`div.nvs.nvsc a`). Kembalikan slug seri bila halaman ini
 * memang halaman episode, selain itu string kosong.
 */
export function parseSeriesSlugFromEpisodePage(document: HTMLElement): string {
  if (document.querySelector('.eplister')) return '';
  const seriesAnchor =
    document.querySelector('.naveps .nvsc a') ||
    document.querySelector('.single-info .infox h2 a');
  if (!seriesAnchor) return '';
  const href = Attr(seriesAnchor, 'href').replace(/[?#].*$/, '').replace(/\/+$/, '');
  const slug = href.split('/').filter(Boolean).pop() || '';
  return /-episode-\d+/i.test(slug) ? '' : slug;
}

const SYNOPSIS_CONTAINER_SELECTORS = [
  '.mctn',
  '.bixbox.synp .entry-content[itemprop="description"]',
  '.entry-content[itemprop="description"]',
  '.synp .entry-content',
  '.synp',
  '.sinopc',
  '.entry-content-single',
  '.entry-content',
  '.desc'
] as const;

/**
 * Teks tema yang sering ikut ter-scrape sebagai "sinopsis" (bukan cerita).
 * Baris yang berupa ajakan menonton/download dilewati.
 */
const SYNOPSIS_BOILERPLATE_PATTERNS = [
  /^watch streaming\b/i,
  /^download\b/i,
  /^watch\b.*\bepisode\b/i,
  /don'?t forget to (?:click|watch|share)/i,
  /always updated at donghive/i,
  /^[\w\s:.'-]+\s+(?:episode|eps)\s+\d+[\w\s:.'-]*$/i
];

function cleanSynopsisParagraphs(paragraphs: string[]): string[] {
  return paragraphs.filter(
    (paragraph) =>
      paragraph &&
      !SYNOPSIS_BOILERPLATE_PATTERNS.some((pattern) => pattern.test(paragraph.trim()))
  );
}

export const DonghiveSrc = (
  el: HTMLElement | null | undefined,
  baseUrl: string
): string => {
  const text = el?.getAttribute('href');
  if (!text) return '';
  try {
    return new URL(text, baseUrl).toString();
  } catch {
    return text;
  }
};

/** Normalisasi URL mirror/server menjadi https absolut; selain itu string kosong. */
function normalizeMirrorUrl(raw: string, baseUrl?: string): string {
  const normalized = normalizeStreamUrl(String(raw || '').trim());
  if (!normalized) return '';

  let parsed: URL;
  try {
    parsed = new URL(normalized, baseUrl);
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

export function parseDonghuaCard(el: HTMLElement, baseUrl: string) {
  const anchor = el.querySelector('.bsx a') || el.querySelector('a');
  const rawTitle =
    Text(el.querySelector('.tt')) || Attr(anchor, 'title') || Text(el.querySelector('h2'));
  const title = normalizeDonghiveTitle(rawTitle, { stripEpisodeSuffix: true });
  const rawEp = Text(el.querySelector('.epx'));
  const epMatch = rawEp.match(/(\d+(?:\.\d+)?)/);
  const sourceUrl = DonghiveSrc(anchor, baseUrl);

  return {
    title,
    poster: Src(el.querySelector('img'), baseUrl),
    episodes: epMatch ? epMatch[1] : rawEp,
    animeId: Id(anchor),
    status: Text(el.querySelector('.status')),
    type: Text(el.querySelector('.typez')),
    donghiveUrl: sourceUrl,
    sourceUrl
  };
}

export function parseTextCard(el: HTMLElement, baseUrl: string) {
  const sourceUrl = DonghiveSrc(el, baseUrl);
  return {
    title: normalizeDonghiveTitle(Text(el)),
    id: Id(el),
    donghiveUrl: sourceUrl,
    sourceUrl
  };
}

export function parseTextGenreList(elems: HTMLElement[], baseUrl: string) {
  return elems.map((el) => {
    const { id, title, donghiveUrl, sourceUrl } = parseTextCard(el, baseUrl);
    return {
      title,
      genreId: id,
      donghiveUrl,
      sourceUrl
    };
  });
}

export function parseSpeMap(document: HTMLElement): Record<string, string> {
  const map: Record<string, string> = {};
  const spans = document.querySelectorAll('.spe span');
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

export function parseHome(page: HtmlPage, baseUrl: string) {
  const { document } = page;
  const sections = document.querySelectorAll('.bixbox');
  const cardGroups = sections
    .map((section) => section.querySelectorAll('.listupd .bs'))
    .filter((items) => items.length > 0);

  const ongoingElems = cardGroups[0] || [];
  const completedElems = cardGroups[1] || [];

  const ongoingUrl = `${baseUrl}/anime/?status=ongoing&order=update`;
  const completedUrl = `${baseUrl}/anime/?status=completed&order=update`;

  return {
    ongoing: {
      donghiveUrl: ongoingUrl,
      sourceUrl: ongoingUrl,
      animeList: ongoingElems.map((el) => parseDonghuaCard(el, baseUrl))
    },
    completed: {
      donghiveUrl: completedUrl,
      sourceUrl: completedUrl,
      animeList: completedElems.map((el) => parseDonghuaCard(el, baseUrl))
    }
  };
}

export function parseSchedules(page: HtmlPage, baseUrl: string) {
  const { document } = page;
  const dayBoxes = document.querySelectorAll('.bixbox.schedulepage, .sch_list');
  const scheduleList = dayBoxes
    .map((box) => {
      const title = normalizeDonghiveTitle(
        Text(box.querySelector('.releases h3')) ||
          Text(box.querySelector('.releases h2')) ||
          Text(box.querySelector('h3')) ||
          Text(box.querySelector('h2'))
      );
      const itemElems = box.querySelectorAll('.listupd .bs');
      const animeList = itemElems.map((el) => {
        const anchor = el.querySelector('.bsx a') || el.querySelector('a');
        const sourceUrl = DonghiveSrc(anchor, baseUrl);
        return {
          title: normalizeDonghiveTitle(Text(el.querySelector('.tt')) || Attr(anchor, 'title')),
          animeId: Id(anchor),
          poster: Src(el.querySelector('img'), baseUrl),
          episodes: Text(el.querySelector('.sb')) || Text(el.querySelector('.epx')),
          releaseTime: Text(el.querySelector('.epx')),
          donghiveUrl: sourceUrl,
          sourceUrl
        };
      });

      return { title, animeList };
    })
    .filter((day) => day.title && day.animeList.length > 0);

  if (scheduleList.length === 0) {
    throw new ParseError('Jadwal rilis donghua tidak ditemukan pada halaman Donghive');
  }

  return scheduleList;
}

export function parseOngoingDonghuas(page: HtmlPage, baseUrl: string) {
  const items = page.document.querySelectorAll('.listupd .bs');
  const animeList = items.map((el) => parseDonghuaCard(el, baseUrl));

  if (animeList.length === 0) {
    throw new ParseError('Daftar donghua ongoing tidak ditemukan pada halaman Donghive');
  }

  return animeList;
}

export function parseCompletedDonghuas(page: HtmlPage, baseUrl: string) {
  const items = page.document.querySelectorAll('.listupd .bs');
  const animeList = items.map((el) => ({
    ...parseDonghuaCard(el, baseUrl),
    score: Text(el.querySelector('.numscore'))
  }));

  if (animeList.length === 0) {
    throw new ParseError('Daftar donghua completed tidak ditemukan pada halaman Donghive');
  }

  return animeList;
}

export function parseSearchedDonghuas(page: HtmlPage, baseUrl: string) {
  const items = page.document.querySelectorAll('.listupd .bs');
  const animeList = items.map((el) => ({
    ...parseDonghuaCard(el, baseUrl),
    score: Text(el.querySelector('.numscore')),
    genreList: [] as Array<{ title: string; genreId: string; donghiveUrl: string; sourceUrl: string }>
  }));

  if (animeList.length === 0) {
    throw new NotFoundError('Donghua yang dicari tidak ditemukan');
  }

  return animeList;
}

export function parseDonghuaDetails(page: HtmlPage, baseUrl: string) {
  const { document } = page;
  const title = normalizeDonghiveTitle(Text(document.querySelector('h1.entry-title')));
  if (!title) {
    throw new ParseError('Detail donghua tidak ditemukan pada halaman Donghive');
  }

  const spe = parseSpeMap(document);
  const synopsis = {
    paragraphList: cleanSynopsisParagraphs(
      extractParagraphList(document, SYNOPSIS_CONTAINER_SELECTORS)
    )
  };

  const genreElems = document.querySelectorAll('.genxed a');
  const genreList = parseTextGenreList(genreElems, baseUrl);

  // Donghive merender daftar episode sebagai `.eplister > ul > li`; selector
  // gabungan `.eplister ul li` gagal di DOM parser, jadi pakai container lalu li.
  const epElems = document.querySelectorAll('.eplister li');
  const seenEpisodes = new Set<string>();
  const episodeList = epElems
    .map((li) => {
      const anchor = li.querySelector('a');
      if (!anchor) return null;
      const epNum = Text(li.querySelector('.epl-num'));
      const epSubTitle = normalizeDonghiveTitle(Text(li.querySelector('.epl-title')));
      const releaseDate = Text(li.querySelector('.epl-date'));
      const sourceUrl = DonghiveSrc(anchor, baseUrl);

      return {
        title: epNum || epSubTitle || '0',
        episodeTitle: epSubTitle,
        releaseDate,
        episodeId: Id(anchor),
        donghiveUrl: sourceUrl,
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
  const recommendedAnimeList = recElems.map((el) => {
    const anchor = el.querySelector('.bsx a') || el.querySelector('a');
    const sourceUrl = DonghiveSrc(anchor, baseUrl);
    return {
      title: normalizeDonghiveTitle(Text(el.querySelector('.tt')) || Attr(anchor, 'title')),
      animeId: Id(anchor),
      poster: Src(el.querySelector('img'), baseUrl),
      donghiveUrl: sourceUrl,
      sourceUrl
    };
  });

  const rawRating = Text(document.querySelector('.rating strong'), /Rating\s*([\d.]+)/i);

  return {
    title,
    japanese: Text(document.querySelector('.alter')),
    score: rawRating || Text(document.querySelector('.numscore')),
    producers: spe.network || '',
    type: spe.type || 'Donghua',
    status: spe.status || '',
    episodes: spe.episodes || String(episodeList.length || ''),
    duration: spe.duration || '',
    aired: spe.released || '',
    studios: spe.studio || '',
    poster: Src(document.querySelector('.thumb img'), baseUrl),
    synopsis,
    batch: null,
    genreList,
    episodeList,
    recommendedAnimeList
  };
}

export function parseEpisodeDetails(page: HtmlPage, baseUrl: string) {
  const { document } = page;
  const title = normalizeDonghiveTitle(Text(document.querySelector('h1.entry-title')));
  if (!title) {
    throw new ParseError('Detail episode donghua tidak ditemukan pada halaman Donghive');
  }

  const navAnchors = document.querySelectorAll('.naveps .nvs a');
  let prevEpisode: {
    title: string;
    episodeId: string;
    donghiveUrl: string;
    sourceUrl: string;
  } | null = null;
  let nextEpisode: {
    title: string;
    episodeId: string;
    donghiveUrl: string;
    sourceUrl: string;
  } | null = null;

  navAnchors.forEach((a) => {
    const rel = Attr(a, 'rel').toLowerCase();
    const label = Text(a).toLowerCase();
    const sourceUrl = DonghiveSrc(a, baseUrl);
    const obj = {
      episodeId: Id(a),
      donghiveUrl: sourceUrl,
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
    document.querySelector('.single-info .infox h2 a');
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
      serverList.length > 0
        ? [{ title: 'Default', serverList }]
        : []
  };

  const iframeSrc = Src(
    document.querySelector('#pembed iframe, .player-embed iframe'),
    baseUrl
  );
  const defaultStreamingUrl = iframeSrc || firstMirrorUrl || '';

  const downloadBlocks = document.querySelectorAll('.soraddlx .soraurlx');
  const download = {
    title: 'Download',
    qualityList: downloadBlocks.map((block) => ({
      title: Text(block.querySelector('strong')),
      size: '',
      urlList: block.querySelectorAll('a').map((a) => ({
        title: Text(a),
        url: Attr(a, 'href')
      }))
    }))
  };

  const spe = parseSpeMap(document);
  const genreList = parseTextGenreList(
    document.querySelectorAll('.single-info .genxed a'),
    baseUrl
  );

  const sideEpAnchors = document.querySelectorAll('#singlepisode .episodelist ul li a');
  const episodeList = sideEpAnchors.map((a) => {
    const epText = Text(a.querySelector('.playinfo h4')) || Text(a);
    const match = epText.match(/Episode\s+(\d+(?:\.\d+)?)/i);
    const sourceUrl = DonghiveSrc(a, baseUrl);
    return {
      title: match ? match[1] : epText,
      episodeId: Id(a),
      donghiveUrl: sourceUrl,
      sourceUrl
    };
  });

  const releaseTime = (
    Text(document.querySelector('.updated')) || Text(document.querySelector('.year'))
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
      credit: spe.fansub || spe.posted || '',
      encoder: spe.studio || '',
      duration: spe.duration || '',
      type: spe.type || 'Donghua',
      genreList,
      episodeList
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
  const paginationEl = document.querySelector('.pagination');
  if (paginationEl) {
    const cur = Num(paginationEl.querySelector('.page-numbers.current')) || currentPage;
    const prevEl = paginationEl.querySelector('.page-numbers.prev');
    const nextEl = paginationEl.querySelector('.page-numbers.next');
    const nums = paginationEl
      .querySelectorAll('.page-numbers')
      .map((el) => Num(el))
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
