import { normalizeStreamUrl, resolveAbsoluteUrl } from '../../core/encoding';
import {
  parseAllAnimes,
  parseAllGenres,
  parseAnimeDetails,
  parseAnimesByGenre,
  parseBatchDetails,
  parseCompletedAnimes,
  parseEpisodeDetails,
  parseHome,
  parseOngoingAnimes,
  parseSchedules,
  parseSearchedAnimes,
  type EpisodeParseOptions
} from './parsers';
import type { HtmlPage } from '../types';

function withSourceAlias<T extends { otakudesuUrl?: string }>(item: T): T & { sourceUrl?: string } {
  if (typeof item.otakudesuUrl === 'string') {
    return { ...item, sourceUrl: item.otakudesuUrl };
  }
  return item;
}

function normalizeGenreList(
  list: Array<{ title: string; genreId: string; otakudesuUrl: string }>,
  baseUrl: string
) {
  return list.map((genre) =>
    withSourceAlias({
      ...genre,
      otakudesuUrl: resolveAbsoluteUrl(genre.otakudesuUrl, baseUrl)
    })
  );
}

function isPlaceholderEpisode(episode: { episodeId: string; title: string }): boolean {
  // Otakudesu menyisipkan divider "pembatas-episode-..." (mis. "Episode 1-900
  // dalam proses") di daftar episode; entri ini bukan episode nyata dan 502.
  return /^pembatas-/i.test(episode.episodeId.trim());
}

function normalizeEpisodeList(
  list: Array<{ title: string; episodeId: string; otakudesuUrl: string }>,
  baseUrl: string
) {
  // Otakudesu kadang menampilkan episode yang sama lebih dari sekali
  // (mis. Episode 1022 / 1030 ganda) -> buang duplikat. Kunci memakai nomor
  // episode bila ter-parse, selain itu episodeId (judul "0" ambigu).
  const seen = new Set<string>();
  return list
    .filter((episode) => {
      if (isPlaceholderEpisode(episode)) return false;
      const numeric = /^\d+$/.test(episode.title.trim());
      const key = numeric ? `ep:${episode.title.trim()}` : `id:${episode.episodeId.trim()}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((episode) =>
      withSourceAlias({
        ...episode,
        otakudesuUrl: resolveAbsoluteUrl(episode.otakudesuUrl, baseUrl)
      })
    );
}

function normalizeOngoingCard(
  card: ReturnType<typeof parseOngoingAnimes>[number],
  baseUrl: string
) {
  return withSourceAlias({
    ...card,
    poster: resolveAbsoluteUrl(card.poster, baseUrl),
    otakudesuUrl: resolveAbsoluteUrl(card.otakudesuUrl, baseUrl)
  });
}

function normalizeCompletedCard(
  card: ReturnType<typeof parseCompletedAnimes>[number],
  baseUrl: string
) {
  return withSourceAlias({
    ...card,
    poster: resolveAbsoluteUrl(card.poster, baseUrl),
    otakudesuUrl: resolveAbsoluteUrl(card.otakudesuUrl, baseUrl)
  });
}

export function normalizeHome(page: HtmlPage, baseUrl: string) {
  const raw = parseHome(page, baseUrl);
  return {
    ongoing: {
      ...withSourceAlias(raw.ongoing),
      otakudesuUrl: resolveAbsoluteUrl(raw.ongoing.otakudesuUrl, baseUrl),
      animeList: raw.ongoing.animeList.map((card) => normalizeOngoingCard(card, baseUrl))
    },
    completed: {
      ...withSourceAlias(raw.completed),
      otakudesuUrl: resolveAbsoluteUrl(raw.completed.otakudesuUrl, baseUrl),
      animeList: raw.completed.animeList.map((card) => normalizeCompletedCard(card, baseUrl))
    }
  };
}

export function normalizeSchedules(page: HtmlPage, baseUrl: string) {
  return parseSchedules(page, baseUrl).map((group) => ({
    title: group.title.trim(),
    animeList: group.animeList.map((anime) =>
      withSourceAlias({
        ...anime,
        otakudesuUrl: resolveAbsoluteUrl(anime.otakudesuUrl, baseUrl)
      })
    )
  }));
}

export function normalizeAllAnimes(page: HtmlPage, baseUrl: string) {
  return parseAllAnimes(page, baseUrl).map((group) => ({
    startWith: group.startWith,
    animeList: group.animeList.map((anime) =>
      withSourceAlias({
        ...anime,
        otakudesuUrl: resolveAbsoluteUrl(anime.otakudesuUrl, baseUrl)
      })
    )
  }));
}

export function normalizeAllGenres(page: HtmlPage, baseUrl: string) {
  return normalizeGenreList(parseAllGenres(page, baseUrl), baseUrl);
}

export function normalizeOngoingAnimes(page: HtmlPage, baseUrl: string) {
  return parseOngoingAnimes(page, baseUrl).map((card) => normalizeOngoingCard(card, baseUrl));
}

export function normalizeCompletedAnimes(page: HtmlPage, baseUrl: string) {
  return parseCompletedAnimes(page, baseUrl).map((card) => normalizeCompletedCard(card, baseUrl));
}

export function normalizeSearchedAnimes(page: HtmlPage, baseUrl: string) {
  return parseSearchedAnimes(page, baseUrl).map((anime) =>
    withSourceAlias({
      ...anime,
      poster: resolveAbsoluteUrl(anime.poster, baseUrl),
      otakudesuUrl: resolveAbsoluteUrl(anime.otakudesuUrl, baseUrl),
      genreList: normalizeGenreList(anime.genreList, baseUrl)
    })
  );
}

export function normalizeAnimesByGenre(page: HtmlPage, baseUrl: string) {
  return parseAnimesByGenre(page, baseUrl).map((anime) =>
    withSourceAlias({
      ...anime,
      poster: resolveAbsoluteUrl(anime.poster, baseUrl),
      otakudesuUrl: resolveAbsoluteUrl(anime.otakudesuUrl, baseUrl),
      synopsis: {
        paragraphList: anime.synopsis.paragraphList.map((p) => p.trim()).filter(Boolean)
      },
      genreList: normalizeGenreList(anime.genreList, baseUrl)
    })
  );
}

export function normalizeBatchDetails(page: HtmlPage, baseUrl: string) {
  const raw = parseBatchDetails(page, baseUrl);
  return {
    ...raw,
    poster: resolveAbsoluteUrl(raw.poster, baseUrl),
    download: {
      formatList: raw.download.formatList.map((format) => ({
        ...format,
        qualityList: format.qualityList.map((quality) => ({
          ...quality,
          urlList: quality.urlList.map((item) => ({
            ...item,
            url: resolveAbsoluteUrl(item.url, baseUrl)
          }))
        }))
      }))
    },
    genreList: normalizeGenreList(raw.genreList, baseUrl)
  };
}

export function normalizeAnimeDetails(page: HtmlPage, baseUrl: string) {
  const raw = parseAnimeDetails(page, baseUrl);
  return {
    ...raw,
    poster: resolveAbsoluteUrl(raw.poster, baseUrl),
    synopsis: {
      paragraphList: raw.synopsis.paragraphList.map((p) => p.trim()).filter(Boolean)
    },
    batch: raw.batch
      ? withSourceAlias({
          ...raw.batch,
          otakudesuUrl: resolveAbsoluteUrl(raw.batch.otakudesuUrl, baseUrl)
        })
      : null,
    genreList: normalizeGenreList(raw.genreList, baseUrl),
    episodeList: normalizeEpisodeList(raw.episodeList, baseUrl),
    recommendedAnimeList: raw.recommendedAnimeList.map((anime) =>
      withSourceAlias({
        ...anime,
        poster: resolveAbsoluteUrl(anime.poster, baseUrl),
        otakudesuUrl: resolveAbsoluteUrl(anime.otakudesuUrl, baseUrl)
      })
    )
  };
}

export function normalizeEpisodeDetails(
  page: HtmlPage,
  baseUrl: string,
  options: EpisodeParseOptions
) {
  const raw = parseEpisodeDetails(page, options);
  const normalizeNav = (
    nav: { title: string; episodeId: string; otakudesuUrl: string } | null
  ) => {
    if (!nav) return null;
    return withSourceAlias({
      ...nav,
      otakudesuUrl: resolveAbsoluteUrl(nav.otakudesuUrl, baseUrl)
    });
  };

  return {
    ...raw,
    defaultStreamingUrl: normalizeStreamUrl(raw.defaultStreamingUrl),
    prevEpisode: normalizeNav(raw.prevEpisode),
    nextEpisode: normalizeNav(raw.nextEpisode),
    download: {
      ...raw.download,
      qualityList: raw.download.qualityList.map((quality) => ({
        ...quality,
        urlList: quality.urlList.map((item) => ({
          ...item,
          url: resolveAbsoluteUrl(item.url, baseUrl)
        }))
      }))
    },
    info: {
      ...raw.info,
      genreList: normalizeGenreList(raw.info.genreList, baseUrl),
      episodeList: normalizeEpisodeList(raw.info.episodeList, baseUrl)
    }
  };
}

export function normalizeServerUrl(url: string): string {
  return normalizeStreamUrl(url);
}
