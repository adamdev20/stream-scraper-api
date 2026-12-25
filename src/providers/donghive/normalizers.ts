import { normalizeStreamUrl, resolveAbsoluteUrl } from '../../core/encoding';
import type { HtmlPage } from '../types';
import {
  parseCompletedDonghuas,
  parseDonghuaDetails,
  parseEpisodeDetails,
  parseHome,
  parseOngoingDonghuas,
  parsePagination,
  parseSchedules,
  parseSearchedDonghuas,
  parseServerDetails
} from './parsers';

function normalizeUrl(raw: string, baseUrl: string): string {
  return resolveAbsoluteUrl(raw, baseUrl);
}

function normalizeWithSources<T extends { donghiveUrl?: string; sourceUrl?: string }>(
  item: T,
  baseUrl: string
): T {
  const rawSource = item.sourceUrl || item.donghiveUrl || '';
  const sourceUrl = normalizeUrl(rawSource, baseUrl);
  return { ...item, donghiveUrl: sourceUrl, sourceUrl };
}

function normalizeCard<T extends { poster?: string; donghiveUrl?: string; sourceUrl?: string }>(
  card: T,
  baseUrl: string
): T {
  return normalizeWithSources(
    {
      ...card,
      poster: card.poster ? normalizeUrl(card.poster, baseUrl) : ''
    },
    baseUrl
  );
}

function normalizeGenreList(
  list: Array<{ title: string; genreId: string; donghiveUrl: string; sourceUrl: string }>,
  baseUrl: string
) {
  return list.map((genre) => normalizeWithSources(genre, baseUrl));
}

export function normalizeHome(page: HtmlPage, baseUrl: string) {
  const raw = parseHome(page, baseUrl);
  return {
    ongoing: {
      ...normalizeWithSources(raw.ongoing, baseUrl),
      animeList: raw.ongoing.animeList.map((card) => normalizeCard(card, baseUrl))
    },
    completed: {
      ...normalizeWithSources(raw.completed, baseUrl),
      animeList: raw.completed.animeList.map((card) => normalizeCard(card, baseUrl))
    }
  };
}

export function normalizeSchedules(page: HtmlPage, baseUrl: string) {
  return parseSchedules(page, baseUrl).map((group) => ({
    title: group.title.trim(),
    animeList: group.animeList.map((anime) => normalizeCard(anime, baseUrl))
  }));
}

export function normalizeOngoingDonghuas(page: HtmlPage, baseUrl: string) {
  return parseOngoingDonghuas(page, baseUrl).map((card) => normalizeCard(card, baseUrl));
}

export function normalizeCompletedDonghuas(page: HtmlPage, baseUrl: string) {
  return parseCompletedDonghuas(page, baseUrl).map((card) => normalizeCard(card, baseUrl));
}

export function normalizeSearchedDonghuas(page: HtmlPage, baseUrl: string) {
  return parseSearchedDonghuas(page, baseUrl).map((card) => normalizeCard(card, baseUrl));
}

export function normalizeDonghuaDetails(page: HtmlPage, baseUrl: string) {
  const raw = parseDonghuaDetails(page, baseUrl);
  return {
    ...raw,
    poster: normalizeUrl(raw.poster, baseUrl),
    synopsis: {
      paragraphList: raw.synopsis.paragraphList.map((p) => p.trim()).filter(Boolean)
    },
    genreList: normalizeGenreList(raw.genreList, baseUrl),
    episodeList: raw.episodeList.map((episode) => normalizeWithSources(episode, baseUrl)),
    recommendedAnimeList: raw.recommendedAnimeList.map((anime) => normalizeCard(anime, baseUrl))
  };
}

export function normalizeEpisodeDetails(page: HtmlPage, baseUrl: string) {
  const raw = parseEpisodeDetails(page, baseUrl);
  const normalizeNav = (
    nav: {
      title: string;
      episodeId: string;
      donghiveUrl: string;
      sourceUrl: string;
    } | null
  ) => (nav ? normalizeWithSources(nav, baseUrl) : null);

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
          url: normalizeUrl(item.url, baseUrl)
        }))
      }))
    },
    info: {
      ...raw.info,
      genreList: normalizeGenreList(raw.info.genreList, baseUrl),
      episodeList: raw.info.episodeList.map((episode) => normalizeWithSources(episode, baseUrl))
    }
  };
}

export function normalizeServerDetails(serverId: string) {
  return parseServerDetails(serverId);
}

export function normalizePagination(
  pagination: ReturnType<typeof parsePagination>
): ReturnType<typeof parsePagination> {
  return pagination;
}
