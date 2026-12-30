import type { Env } from '../../config/env';
import { BadRequestError, ValidationError } from '../../core/errors';
import type {
  ActionParams,
  HtmlPage,
  ProviderRequestContext,
  ProviderResult,
  StreamAction,
  StreamProvider
} from '../types';
import { OTAKUDESU_EMBED_HOSTS, getOtakudesuConfig } from './config';
import {
  normalizeAllAnimes,
  normalizeAllGenres,
  normalizeAnimeDetails,
  normalizeAnimesByGenre,
  normalizeBatchDetails,
  normalizeCompletedAnimes,
  normalizeEpisodeDetails,
  normalizeHome,
  normalizeOngoingAnimes,
  normalizeSchedules,
  normalizeSearchedAnimes,
  normalizeServerUrl
} from './normalizers';
import { extractAjaxActions, parseDocumentHtml, parsePagination } from './parsers';
import {
  ensureOtakudesuSession,
  fetchOtakudesuHtml,
  getActiveOrigin,
  resolveOtakudesuServerUrl
} from './session';

const OTAKUDESU_ACTIONS: readonly StreamAction[] = [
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
  'list',
  'batch'
];

async function loadPage(
  env: Env,
  pathname: string,
  options: { referer?: string; stripHeavyTags?: boolean } = {}
): Promise<HtmlPage> {
  const { html, finalUrl } = await fetchOtakudesuHtml(env, pathname, options);
  const document = parseDocumentHtml(html);
  return { html, document, finalUrl };
}

function requireId(params: ActionParams, message: string): string {
  const id = params.id?.trim() || '';
  if (!id) throw new ValidationError(message);
  return id;
}

function pagePath(basePath: string, page: number): string {
  return page > 1 ? `${basePath}page/${page}/` : basePath;
}

async function resolveEpisode(
  context: ProviderRequestContext,
  episodeId: string
): Promise<ProviderResult> {
  const { env } = context;
  const { baseUrl } = getOtakudesuConfig(env);
  const pathname = `/episode/${encodeURIComponent(episodeId)}/`;
  const page = await loadPage(env, pathname, { referer: baseUrl });

  const { videoAction, nonceAction } = extractAjaxActions(page.document);
  const origin = getActiveOrigin(page.finalUrl, baseUrl);

  // Nonce wajib berhasil; kegagalan menjadi NONCE_FAILED / UPSTREAM_BLOCKED.
  const session = await ensureOtakudesuSession({
    env,
    origin,
    referer: page.finalUrl,
    nonceAction,
    videoAction
  });

  const details = normalizeEpisodeDetails(page, baseUrl, {
    activeReferer: page.finalUrl,
    nonceData: session.nonce,
    videoAction: session.videoAction || videoAction,
    nonceAction: session.nonceAction
  });

  return {
    data: { details },
    meta: {
      nonceCached: true
    }
  };
}

export const otakudesuProvider: StreamProvider = {
  id: 'otakudesu',
  name: 'Otakudesu',
  description: 'Sumber streaming anime subtitle Indonesia.',
  aliases: ['anime'],
  actions: OTAKUDESU_ACTIONS,
  embedHosts: OTAKUDESU_EMBED_HOSTS,

  getBaseUrl(env: Env): string {
    return getOtakudesuConfig(env).baseUrl;
  },

  async execute(action: StreamAction, context: ProviderRequestContext): Promise<ProviderResult> {
    const { env, params } = context;
    const { baseUrl } = getOtakudesuConfig(env);
    const page = params.page || 1;

    switch (action) {
      case 'home': {
        const homePage = await loadPage(env, '/', { referer: 'https://google.com/' });
        return { data: normalizeHome(homePage, baseUrl) };
      }

      case 'ongoing': {
        const listPage = await loadPage(env, pagePath('/ongoing-anime/', page), {
          referer: baseUrl
        });
        const animeList = normalizeOngoingAnimes(listPage, baseUrl);
        const pagination = parsePagination(listPage.document);
        return { data: { animeList }, legacy: { pagination } };
      }

      case 'completed': {
        const listPage = await loadPage(env, pagePath('/complete-anime/', page), {
          referer: baseUrl
        });
        const animeList = normalizeCompletedAnimes(listPage, baseUrl);
        const pagination = parsePagination(listPage.document);
        return { data: { animeList }, legacy: { pagination } };
      }

      case 'schedule': {
        const schedulePage = await loadPage(env, '/jadwal-rilis/', { referer: baseUrl });
        return { data: { scheduleList: normalizeSchedules(schedulePage, baseUrl) } };
      }

      case 'list': {
        const listPage = await loadPage(env, '/anime-list/', {
          referer: baseUrl,
          stripHeavyTags: true
        });
        return { data: { list: normalizeAllAnimes(listPage, baseUrl) } };
      }

      case 'genres': {
        const genrePage = await loadPage(env, '/genre-list/', { referer: baseUrl });
        return { data: { genreList: normalizeAllGenres(genrePage, baseUrl) } };
      }

      case 'genre': {
        const genreId = requireId(params, 'Parameter "id" (genreId) wajib diisi');
        const genrePage = await loadPage(
          env,
          pagePath(`/genres/${encodeURIComponent(genreId)}/`, page),
          { referer: baseUrl }
        );
        const animeList = normalizeAnimesByGenre(genrePage, baseUrl);
        const pagination = parsePagination(genrePage.document);
        return {
          data: { animeList },
          legacy: { genreId, pagination }
        };
      }

      case 'search': {
        const q = (params.q || '').trim();
        if (!q) throw new ValidationError('Parameter query "q" wajib diisi');
        const searchPath = `${page > 1 ? `/page/${page}/` : '/'}?s=${encodeURIComponent(q)}&post_type=anime`;
        const searchPage = await loadPage(env, searchPath, { referer: baseUrl });
        const pagination = parsePagination(searchPage.document);
        return {
          data: { animeList: normalizeSearchedAnimes(searchPage, baseUrl) },
          legacy: { query: q, pagination }
        };
      }

      case 'detail': {
        const animeId = requireId(params, 'Parameter "id" (animeId) wajib diisi');
        const detailPage = await loadPage(env, `/anime/${encodeURIComponent(animeId)}/`, {
          referer: baseUrl
        });
        return { data: { details: normalizeAnimeDetails(detailPage, baseUrl) } };
      }

      case 'episode': {
        const episodeId = requireId(params, 'Parameter "id" (episodeId) wajib diisi');
        return resolveEpisode(context, episodeId);
      }

      case 'server': {
        const serverId = requireId(params, 'Parameter id wajib diisi');
        const url = await resolveOtakudesuServerUrl(env, serverId);
        return { data: { url: normalizeServerUrl(url) } };
      }

      case 'batch': {
        const batchId = requireId(params, 'Parameter "id" (batchId) wajib diisi');
        const batchPage = await loadPage(env, `/batch/${encodeURIComponent(batchId)}/`, {
          referer: baseUrl
        });
        return { data: { details: normalizeBatchDetails(batchPage, baseUrl) } };
      }

      default:
        throw new BadRequestError(
          `Aksi "${action}" tidak didukung provider Otakudesu`,
          'ACTION_NOT_SUPPORTED'
        );
    }
  }
};
