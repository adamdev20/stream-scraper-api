import { parse, type HTMLElement } from 'node-html-parser';
import { base64ToUtf8, resolveAbsoluteUrl, utf8ToBase64Url } from '../../core/encoding';
import { NotFoundError, ParseError } from '../../core/errors';
import { Attr, extractParagraphList, Id, Num, Text } from '../../core/html';
import type { HtmlPage } from '../types';
import { DEFAULT_NONCE_ACTION, DEFAULT_VIDEO_ACTION } from './config';

export { Attr, Id, Num, Text };

const SYNOPSIS_CONTAINER_SELECTORS = [
  '.sinopc',
  '.entry-content-single',
  '.animeinfo .sinopc',
  '.entry-content[itemprop="description"]',
  '.synopsis',
  '.desc'
] as const;

export const Src = (el: HTMLElement | null | undefined, baseUrl?: string): string => {
  const raw = el?.getAttribute('data-src') || el?.getAttribute('src') || '';
  if (!raw) return '';
  return baseUrl ? resolveAbsoluteUrl(raw, baseUrl) : raw;
};

export const AnimeSrc = (el: HTMLElement | null | undefined, baseUrl: string): string => {
  const text = el?.getAttribute('href');
  if (!text) return '';
  try {
    return new URL(text, baseUrl).toString();
  } catch {
    return text;
  }
};

export function extractAjaxActions(document: HTMLElement): {
  videoAction: string;
  nonceAction: string;
} {
  const scriptSource = document
    .querySelectorAll('script')
    .map((el) => el.rawText || el.text || '')
    .join('\n');

  const hexMatches = [
    ...new Set([...scriptSource.matchAll(/["']([a-f0-9]{32})["']/gi)].map((m) => m[1]))
  ];

  return {
    videoAction: hexMatches[0] || DEFAULT_VIDEO_ACTION,
    nonceAction: hexMatches[1] || DEFAULT_NONCE_ACTION
  };
}

export function parseOngoingCard(el: HTMLElement, baseUrl: string) {
  return {
    title: Text(el.querySelector('h2.jdlflm')),
    poster: Src(el.querySelector('.thumbz img'), baseUrl),
    episodes: Text(el.querySelector('.epz'), /Episode (\S+)/),
    animeId: Id(el.querySelector('.thumb a')),
    latestReleaseDate: Text(el.querySelector('.newnime')),
    releaseDay: Text(el.querySelector('.epztipe')),
    otakudesuUrl: AnimeSrc(el.querySelector('.thumb a'), baseUrl)
  };
}

export function parseCompletedCard(el: HTMLElement, baseUrl: string) {
  return {
    title: Text(el.querySelector('h2.jdlflm')),
    poster: Src(el.querySelector('.thumbz img'), baseUrl),
    episodes: Text(el.querySelector('.epz'), /(\S+) Episode/),
    animeId: Id(el.querySelector('.thumb a')),
    score: Text(el.querySelector('.epztipe')),
    lastReleaseDate: Text(el.querySelector('.newnime')),
    otakudesuUrl: AnimeSrc(el.querySelector('.thumb a'), baseUrl)
  };
}

export function parseTextCard(el: HTMLElement, baseUrl: string) {
  return {
    title: Text(el),
    id: Id(el),
    otakudesuUrl: AnimeSrc(el, baseUrl)
  };
}

export function parseInfo(elems: HTMLElement[]) {
  return (index: number): string => Text(elems[index]?.nextSibling, /:\s*(.+)/);
}

export function parseTextGenreList(elems: HTMLElement[], baseUrl: string) {
  return elems.map((el) => {
    const { id, title, otakudesuUrl } = parseTextCard(el, baseUrl);
    return {
      title,
      genreId: id,
      otakudesuUrl
    };
  });
}

export function parseTextEpisodeList(elems: HTMLElement[], baseUrl: string) {
  return elems.map((el) => {
    const { id, title, otakudesuUrl } = parseTextCard(el, baseUrl);
    const match = title.match(/Episode\s+(\d+)/i);
    return {
      title: match ? match[1] || '0' : title,
      episodeId: id,
      otakudesuUrl
    };
  });
}

export function parseSynopsis(elems: HTMLElement[]) {
  return {
    paragraphList: elems.map((el) => el.text.trim()).filter(Boolean)
  };
}

export function parseHome(page: HtmlPage, baseUrl: string) {
  const { document } = page;
  const parentElems = document.querySelectorAll('.venz');
  const ongoingAnimeElems = parentElems[0]?.querySelectorAll('ul li') || [];
  const completedAnimeElems = parentElems[1]?.querySelectorAll('ul li') || [];

  return {
    ongoing: {
      otakudesuUrl: AnimeSrc(parentElems[0]?.previousElementSibling || null, baseUrl),
      animeList: ongoingAnimeElems.map((el) => parseOngoingCard(el, baseUrl))
    },
    completed: {
      otakudesuUrl: AnimeSrc(parentElems[1]?.previousElementSibling || null, baseUrl),
      animeList: completedAnimeElems.map((el) => parseCompletedCard(el, baseUrl))
    }
  };
}

export function parseSchedules(page: HtmlPage, baseUrl: string) {
  const { document } = page;
  const scheduleElems = document.querySelectorAll('.kglist321');
  const scheduleList = scheduleElems.map((scheduleEl) => {
    const title = Text(scheduleEl.querySelector('h2'));
    const animeElems = scheduleEl.querySelectorAll('ul li a');
    const animeList = animeElems.map((animeEl) => {
      const { id, title: animeTitle, otakudesuUrl } = parseTextCard(animeEl, baseUrl);
      return {
        title: animeTitle,
        animeId: id,
        otakudesuUrl
      };
    });

    return { title, animeList };
  });

  if (scheduleList.length === 0) {
    throw new ParseError('Jadwal rilis tidak ditemukan pada halaman Otakudesu');
  }

  return scheduleList;
}

function decodeEntities(str = ''): string {
  return str
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCharCode(Number(dec)))
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function parseAllAnimesFromHtml(rawHtml: string, baseUrl: string) {
  const chunks = rawHtml.split(/<div[^>]*class=["'][^"']*bariskelom[^"']*["'][^>]*>/i).slice(1);
  return chunks
    .map((chunk) => {
      const sidebarIdx = chunk.search(/id=["']sidebar["']|class=["']sidebar["']/i);
      const cleanChunk = sidebarIdx !== -1 ? chunk.slice(0, sidebarIdx) : chunk;

      const headerMatch = cleanChunk.match(
        /<div[^>]*class=["'][^"']*barispenz[^"']*["'][^>]*>([\s\S]*?)<\/div>/i
      );
      const startWith = headerMatch
        ? decodeEntities(headerMatch[1].replace(/<[^>]+>/g, '').trim())
        : '';

      const itemBlocks = [
        ...cleanChunk.matchAll(
          /<div[^>]*class=["'][^"']*jdlbar[^"']*["'][^>]*>([\s\S]*?)<\/div>/gi
        )
      ];
      const animeList = itemBlocks
        .map((block) => {
          const anchorMatch = block[1].match(
            /<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i
          );
          if (!anchorMatch) return null;

          const href = anchorMatch[1].trim();
          const title = decodeEntities(anchorMatch[2].replace(/<[^>]+>/g, '').trim());
          const parts = href.split('/').filter(Boolean);
          const animeId = parts[parts.length - 1] || '';

          let otakudesuUrl: string;
          try {
            otakudesuUrl = new URL(href, baseUrl).toString();
          } catch {
            otakudesuUrl = href;
          }

          return { title, animeId, otakudesuUrl };
        })
        .filter((item): item is NonNullable<typeof item> => Boolean(item));

      return { startWith, animeList };
    })
    .filter((group) => group.startWith || group.animeList.length > 0);
}

export function parseAllAnimes(page: HtmlPage, baseUrl: string) {
  const fromRaw = parseAllAnimesFromHtml(page.html, baseUrl);
  if (fromRaw.length > 0) return fromRaw;

  const parentElems = page.document.querySelectorAll('.bariskelom');
  const list = parentElems.map((letterEl) => {
    const startWith = Text(letterEl.querySelector('.barispenz'));
    const animeElems = letterEl.querySelectorAll('.jdlbar');
    const animeList = animeElems
      .map((animeEl) => {
        const anchor = animeEl.querySelector('a');
        if (!anchor) return null;
        const { id, title, otakudesuUrl } = parseTextCard(anchor, baseUrl);
        return { title, animeId: id, otakudesuUrl };
      })
      .filter((item): item is NonNullable<typeof item> => Boolean(item));

    return { startWith, animeList };
  });

  if (list.length === 0) {
    throw new ParseError('Daftar anime tidak ditemukan pada halaman Otakudesu');
  }

  return list;
}

export function parseAllGenres(page: HtmlPage, baseUrl: string) {
  const genreElems = page.document.querySelectorAll('ul.genres li a');
  const genreList = parseTextGenreList(genreElems, baseUrl);

  if (genreList.length === 0) {
    throw new ParseError('Daftar genre tidak ditemukan pada halaman Otakudesu');
  }

  return genreList;
}

export function parseOngoingAnimes(page: HtmlPage, baseUrl: string) {
  const animeElems = page.document.querySelectorAll('.venz ul li');
  const animeList = animeElems.map((el) => parseOngoingCard(el, baseUrl));

  if (animeList.length === 0) {
    throw new ParseError('Daftar anime ongoing tidak ditemukan pada halaman Otakudesu');
  }

  return animeList;
}

export function parseCompletedAnimes(page: HtmlPage, baseUrl: string) {
  const animeElems = page.document.querySelectorAll('.venz ul li');
  const animeList = animeElems.map((el) => parseCompletedCard(el, baseUrl));

  if (animeList.length === 0) {
    throw new ParseError('Daftar anime completed tidak ditemukan pada halaman Otakudesu');
  }

  return animeList;
}

export function parseSearchedAnimes(page: HtmlPage, baseUrl: string) {
  const animeElems = page.document.querySelectorAll('ul.chivsrc li');
  const animeList = animeElems.map((animeEl) => {
    const genreElems =
      animeEl.lastElementChild?.previousElementSibling?.previousElementSibling?.querySelectorAll(
        'a'
      ) || [];
    const genreList = parseTextGenreList(genreElems, baseUrl);

    return {
      title: Text(animeEl.querySelector('h2')),
      animeId: Id(animeEl.querySelector('a')),
      poster: Src(animeEl.querySelector('img'), baseUrl),
      score: Text(animeEl.lastElementChild),
      status: Text(animeEl.lastElementChild?.previousElementSibling),
      otakudesuUrl: AnimeSrc(animeEl.querySelector('a'), baseUrl),
      genreList
    };
  });

  if (animeList.length === 0) {
    throw new NotFoundError('Anime yang dicari tidak ditemukan');
  }

  return animeList;
}

export function parseAnimesByGenre(page: HtmlPage, baseUrl: string) {
  const animeElems = page.document.querySelectorAll('.page .col-anime');
  const animeList = animeElems.map((animeEl) => {
    const paragraphElems = animeEl.querySelectorAll('.col-synopsis p');
    const synopsis = {
      paragraphList: paragraphElems.map((p) => p.text.trim()).filter(Boolean)
    };

    const genreElems = animeEl.querySelectorAll('.col-anime-genre a');
    const genreList = parseTextGenreList(genreElems, baseUrl);

    return {
      title: Text(animeEl.querySelector('.col-anime-title')),
      animeId: Id(animeEl.querySelector('.col-anime-title a')),
      poster: Src(animeEl.querySelector('.col-anime-cover img'), baseUrl),
      score: Text(animeEl.querySelector('.col-anime-rating')),
      episodes: Text(animeEl.querySelector('.col-anime-eps'), /(\S+) Eps/),
      season: Text(animeEl.querySelector('.col-anime-date')),
      studios: Text(animeEl.querySelector('.col-anime-studio')),
      otakudesuUrl: AnimeSrc(animeEl.querySelector('.col-anime-title a'), baseUrl),
      synopsis,
      genreList
    };
  });

  if (animeList.length === 0) {
    throw new ParseError('Anime untuk genre tersebut tidak ditemukan');
  }

  return animeList;
}

export function parseBatchDetails(page: HtmlPage, baseUrl: string) {
  const { document } = page;
  const downloadElems = document.querySelectorAll('.batchlink ul');
  const formatList = downloadElems.map((downloadEl) => {
    const qualityElems = downloadEl.querySelectorAll('li');
    const qualityList = qualityElems.map((qualityEl) => {
      const urlElems = qualityEl.querySelectorAll('a');
      const urlList = urlElems.map((urlEl) => ({
        title: Text(urlEl),
        url: Attr(urlEl, 'href')
      }));

      return {
        title: Text(qualityEl.querySelector('strong')),
        size: Text(qualityEl.querySelector('i')),
        urlList
      };
    });

    return {
      title: Text(downloadEl.previousElementSibling),
      qualityList
    };
  });

  const genreElems = document.querySelectorAll('.infos a');
  const genreList = parseTextGenreList(genreElems, baseUrl);
  const getInfo = parseInfo(document.querySelectorAll('.infos b'));

  const title = getInfo(0);
  if (!title && formatList.length === 0) {
    throw new ParseError('Detail batch tidak ditemukan pada halaman Otakudesu');
  }

  return {
    title,
    animeId: Id(document.querySelector('.totalepisode a')),
    poster: Src(document.querySelector('.imganime img'), baseUrl),
    japanese: getInfo(1),
    type: getInfo(2),
    episodes: getInfo(3),
    score: getInfo(4),
    duration: getInfo(6),
    studios: getInfo(7),
    producers: getInfo(8),
    aired: getInfo(9),
    credit: getInfo(10),
    download: { formatList },
    genreList
  };
}

export function parseAnimeDetails(page: HtmlPage, baseUrl: string) {
  const { document } = page;
  const synopsis = {
    paragraphList: extractParagraphList(document, SYNOPSIS_CONTAINER_SELECTORS)
  };
  const headerTitleElems = document.querySelectorAll('.smokelister');

  let batch: { title: string; batchId: string; otakudesuUrl: string } | null = null;
  let episodeList: ReturnType<typeof parseTextEpisodeList> = [];

  for (let i = 0; i < headerTitleElems.length; i++) {
    const headerTitleEl = headerTitleElems[i];
    if (headerTitleEl?.text.toLowerCase().includes('batch')) {
      const batchEl = headerTitleEl.nextElementSibling?.querySelector('a');
      if (batchEl) {
        batch = {
          title: Text(batchEl),
          batchId: Id(batchEl),
          otakudesuUrl: AnimeSrc(batchEl, baseUrl)
        };
        break;
      }
    }
  }

  for (let i = 0; i < headerTitleElems.length; i++) {
    const headerTitleEl = headerTitleElems[i];
    if (
      !headerTitleEl?.text.toLowerCase().includes('batch') &&
      headerTitleEl?.text.toLowerCase().includes('episode')
    ) {
      const episodeElems = headerTitleEl.nextElementSibling?.querySelectorAll('li a');
      if (episodeElems) {
        episodeList = parseTextEpisodeList(episodeElems, baseUrl);
        break;
      }
    }
  }

  const genreParEl = document.querySelector('.infozingle')?.lastElementChild;
  const genreElems = genreParEl?.querySelectorAll('a') || [];
  const genreList = parseTextGenreList(genreElems, baseUrl);

  const animeElems = document.querySelectorAll('.isi-recommend-anime-series .isi-konten');
  const recommendedAnimeList = animeElems.map((animeEl) => ({
    title: Text(animeEl.querySelector('.judul-anime')),
    animeId: Id(animeEl.querySelector('.isi-anime a')),
    poster: Src(animeEl.querySelector('img'), baseUrl),
    otakudesuUrl: AnimeSrc(animeEl.querySelector('.isi-anime a'), baseUrl)
  }));

  const getInfo = parseInfo(document.querySelectorAll('.infozingle b'));
  const title = getInfo(0);

  if (!title) {
    throw new ParseError('Detail anime tidak ditemukan pada halaman Otakudesu');
  }

  return {
    title,
    japanese: getInfo(1),
    score: getInfo(2),
    producers: getInfo(3),
    type: getInfo(4),
    status: getInfo(5),
    episodes: getInfo(6),
    duration: getInfo(7),
    aired: getInfo(8),
    studios: getInfo(9),
    poster: Src(document.querySelector('.fotoanime img'), baseUrl),
    synopsis,
    batch,
    genreList,
    episodeList,
    recommendedAnimeList
  };
}

export interface EpisodeParseOptions {
  activeReferer: string;
  nonceData: string;
  videoAction: string;
  nonceAction: string;
}

export function parseEpisodeDetails(page: HtmlPage, options: EpisodeParseOptions) {
  const { document } = page;
  const navigationElems = document.querySelectorAll('.flir a');
  let prevEpisode: {
    title: string;
    episodeId: string;
    otakudesuUrl: string;
  } | null = null;
  let nextEpisode: {
    title: string;
    episodeId: string;
    otakudesuUrl: string;
  } | null = null;

  navigationElems.forEach((navigationEl) => {
    const navigationTitle = navigationEl.text;
    const navigationObj = {
      title: navigationTitle,
      episodeId: Id(navigationEl),
      otakudesuUrl: AnimeSrc(navigationEl, new URL(options.activeReferer).origin)
    };

    if (navigationTitle.toLowerCase().includes('prev')) {
      prevEpisode = { ...navigationObj, title: 'Prev' };
    } else if (navigationTitle.toLowerCase().includes('next')) {
      nextEpisode = { ...navigationObj, title: 'Next' };
    }
  });

  const downloadElems = document.querySelectorAll('.download ul li');
  const download = {
    title: 'Download',
    qualityList: downloadElems.map((downloadEl) => {
      const title = Text(downloadEl.querySelector('strong'));
      const size = Text(downloadEl.querySelector('i'));
      const urlElems = downloadEl.querySelectorAll('a');
      const urlList = urlElems.map((urlEl) => ({
        title: Text(urlEl),
        url: Attr(urlEl, 'href')
      }));

      return { title, size, urlList };
    })
  };

  const serverElems = document.querySelectorAll('.mirrorstream > ul');
  const server = {
    title: 'Server',
    qualityList: serverElems.map((serverEl) => {
      const title = serverEl.querySelector('li')?.previousSibling?.text?.trim() || '';
      const itemElems = serverEl.querySelectorAll('li a[data-content]');
      const serverList = itemElems
        .map((itemEl) => {
          const itemTitle = Text(itemEl);
          const rawServerId = Attr(itemEl, 'data-content');
          try {
            const decodedServerId = {
              ...(JSON.parse(base64ToUtf8(rawServerId)) as Record<string, unknown>),
              nonce: options.nonceData,
              action: options.videoAction,
              nonceAction: options.nonceAction,
              referer: options.activeReferer
            };
            const encodedServerId = utf8ToBase64Url(JSON.stringify(decodedServerId));
            return {
              title: itemTitle,
              serverId: encodedServerId
            };
          } catch {
            return null;
          }
        })
        .filter((item): item is NonNullable<typeof item> => Boolean(item));

      return { title, serverList };
    })
  };

  const title = Text(document.querySelector('.venutama h1.posttl'));
  if (!title) {
    throw new ParseError('Detail episode tidak ditemukan pada halaman Otakudesu');
  }

  const animeId = Id(document.querySelector('.alert-info')?.lastElementChild?.querySelector('a'));
  const releaseTime = Text(
    document.querySelector('.kategoz .fa-clock-o')?.nextElementSibling
  )
    .replace(/Release on /gi, '')
    .toUpperCase();
  const defaultStreamingUrl = Src(
    document.querySelector('.player-embed iframe'),
    options.activeReferer
  );

  const genreElems = document.querySelectorAll('.infozingle p')[2]?.querySelectorAll('a') || [];
  const genreList = parseTextGenreList(genreElems, new URL(options.activeReferer).origin);

  const episodeElems = document.querySelectorAll('.keyingpost li a');
  const episodeList = parseTextEpisodeList(episodeElems, new URL(options.activeReferer).origin);

  const infoElems = document.querySelectorAll('.infozingle b');
  const getInfo = parseInfo(infoElems);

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
      credit: getInfo(0),
      encoder: getInfo(1),
      duration: getInfo(3),
      type: getInfo(4),
      genreList,
      episodeList
    }
  };
}

export function parsePagination(document: HTMLElement) {
  function generatePage(el: HTMLElement | null | undefined): number | null {
    const url = el?.getAttribute('href');
    const match = url?.match(/page\/(\d+)\//);
    if (match) return Number(match[1]) || null;
    return Number(el?.text) || null;
  }

  const paginationEl = document.querySelector('.pagination .pagenavix');
  if (!paginationEl) return null;

  const currentPageEl = paginationEl.querySelector('.page-numbers.current');
  const prevPageEl = paginationEl.querySelector('.page-numbers.prev');
  const nextPageEl = paginationEl.querySelector('.page-numbers.next');
  const lastPageEl = paginationEl.lastElementChild;

  const currentPage = Num(currentPageEl);
  const prevPage = currentPage === 2 ? 1 : generatePage(prevPageEl);
  const nextPage = generatePage(nextPageEl);

  let totalPages: number | null = null;
  if (lastPageEl) {
    totalPages =
      lastPageEl === nextPageEl
        ? generatePage(lastPageEl.previousElementSibling)
        : Num(lastPageEl);
  }

  return {
    currentPage,
    prevPage,
    hasPrevPage: Boolean(prevPage),
    nextPage,
    hasNextPage: Boolean(nextPage),
    totalPages
  };
}

export function parseDocumentHtml(html: string): HTMLElement {
  return parse(html, { parseNoneClosedTags: true });
}
