import type { Env } from '../../config/env';
import { assertAllowedUrl } from '../../config/allowlist';
import { BadRequestError, ValidationError, isAppError } from '../../core/errors';
import type {
  ActionParams,
  ProviderRequestContext,
  ProviderResult,
  StreamAction,
  StreamProvider
} from '../types';
import { OPLOVERZ_EMBED_HOSTS, getOploverzConfig } from './config';
import {
  normalizeAllGenres,
  normalizeAllOploverz,
  normalizeAnimesByGenre,
  normalizeCompletedOploverz,
  normalizeEpisodeDetails,
  normalizeHome,
  normalizeOngoingOploverz,
  normalizeOploverzDetails,
  normalizePagination,
  normalizeSchedules,
  normalizeSearchedOploverz,
  normalizeServerDetails
} from './normalizers';
import { parsePagination, parseSeriesSlugFromEpisodePage } from './parsers';
import { fetchOploverzPage } from './session';

const OPLOVERZ_ACTIONS: readonly StreamAction[] = [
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
];

function requireId(params: ActionParams, message: string): string {
  const id = (params.id || '').trim().replace(/^\/+|\/+$/g, '');
  if (!id) throw new ValidationError(message);
  return id;
}

function pagePath(basePath: string, page: number): string {
  return page > 1 ? `${basePath}page/${page}/` : basePath;
}

function listPath(status: 'ongoing' | 'completed', page: number): string {
  return `/anime/?status=${status}&order=update${page > 1 ? `&page=${page}` : ''}`;
}

export const oploverzProvider: StreamProvider = {
  id: 'oploverz',
  name: 'Oploverz',
  description: 'Sumber streaming anime subtitle Indonesia.',
  aliases: [],
  actions: OPLOVERZ_ACTIONS,
  embedHosts: OPLOVERZ_EMBED_HOSTS,

  getBaseUrl(env: Env): string {
    return getOploverzConfig(env).baseUrl;
  },

  async execute(action: StreamAction, context: ProviderRequestContext): Promise<ProviderResult> {
    const { env, params } = context;
    const { baseUrl } = getOploverzConfig(env);
    const page = params.page || 1;

    switch (action) {
      case 'home': {
        const [ongoingPage, completedPage] = await Promise.all([
          fetchOploverzPage(env, listPath('ongoing', 1), {
            referer: baseUrl,
            stripHeavyTags: true
          }),
          fetchOploverzPage(env, listPath('completed', 1), {
            referer: baseUrl,
            stripHeavyTags: true
          })
        ]);
        return { data: normalizeHome(ongoingPage, completedPage, baseUrl) };
      }

      case 'ongoing': {
        const listPage = await fetchOploverzPage(env, listPath('ongoing', page), {
          referer: baseUrl,
          stripHeavyTags: true
        });
        return {
          data: { animeList: normalizeOngoingOploverz(listPage, baseUrl) },
          legacy: {
            pagination: normalizePagination(parsePagination(listPage.document, page))
          }
        };
      }

      case 'completed': {
        const listPage = await fetchOploverzPage(env, listPath('completed', page), {
          referer: baseUrl,
          stripHeavyTags: true
        });
        return {
          data: { animeList: normalizeCompletedOploverz(listPage, baseUrl) },
          legacy: {
            pagination: normalizePagination(parsePagination(listPage.document, page))
          }
        };
      }

      case 'schedule': {
        const schedulePage = await fetchOploverzPage(env, '/jadwal-rilis/', {
          referer: baseUrl,
          stripHeavyTags: true
        });
        return { data: { scheduleList: normalizeSchedules(schedulePage, baseUrl) } };
      }

      case 'search': {
        const query = (params.q || '').trim();
        if (!query) throw new ValidationError('Parameter query "q" wajib diisi');
        const path =
          page > 1
            ? `/page/${page}/?s=${encodeURIComponent(query)}`
            : `/?s=${encodeURIComponent(query)}`;
        const searchPage = await fetchOploverzPage(env, path, {
          referer: baseUrl,
          stripHeavyTags: true
        });
        return {
          data: { animeList: normalizeSearchedOploverz(searchPage, baseUrl) },
          legacy: {
            query,
            pagination: normalizePagination(parsePagination(searchPage.document, page))
          }
        };
      }

      case 'detail': {
        const slug = requireId(params, 'Parameter "id" (animeId/slug) wajib diisi');
        let detailPage;
        try {
          detailPage = await fetchOploverzPage(env, `/anime/${encodeURIComponent(slug)}/`, {
            referer: baseUrl,
            stripHeavyTags: true
          });
        } catch (error) {
          if (isAppError(error) && error.status === 404) {
            detailPage = await fetchOploverzPage(env, `/${encodeURIComponent(slug)}/`, {
              referer: baseUrl,
              stripHeavyTags: true
            });
          } else {
            throw error;
          }
        }
        // Kartu episode dapat memakai slug episode; halaman itu tidak punya
        // daftar episode maupun sinopsis seri, jadi buka halaman seri induknya.
        const seriesSlug = parseSeriesSlugFromEpisodePage(detailPage.document);
        if (seriesSlug && seriesSlug !== slug) {
          const seriesPage = await fetchOploverzPage(
            env,
            `/anime/${encodeURIComponent(seriesSlug)}/`,
            { referer: baseUrl, stripHeavyTags: true }
          );
          return {
            data: {
              details: {
                ...normalizeOploverzDetails(seriesPage, baseUrl),
                requestedEpisodeId: slug
              }
            }
          };
        }
        return { data: { details: normalizeOploverzDetails(detailPage, baseUrl) } };
      }

      case 'episode': {
        const slug = requireId(params, 'Parameter "id" (episodeId/slug) wajib diisi');
        const episodePage = await fetchOploverzPage(env, `/${encodeURIComponent(slug)}/`, {
          referer: baseUrl,
          stripHeavyTags: true
        });
        return { data: { details: normalizeEpisodeDetails(episodePage, baseUrl) } };
      }

      case 'server': {
        const serverId = requireId(params, 'Parameter id wajib diisi');
        const details = normalizeServerDetails(serverId);
        assertAllowedUrl(details.url, env);
        return { data: details };
      }

      case 'genre': {
        const genreId = requireId(params, 'Parameter "id" (genreId) wajib diisi');
        const genrePage = await fetchOploverzPage(
          env,
          pagePath(`/genres/${encodeURIComponent(genreId)}/`, page),
          { referer: baseUrl, stripHeavyTags: true }
        );
        return {
          data: { animeList: normalizeAnimesByGenre(genrePage, baseUrl) },
          legacy: {
            genreId,
            pagination: normalizePagination(parsePagination(genrePage.document, page))
          }
        };
      }

      case 'genres': {
        const listPage = await fetchOploverzPage(env, '/anime/list-mode/', {
          referer: baseUrl,
          stripHeavyTags: true
        });
        return { data: { genreList: normalizeAllGenres(listPage, baseUrl) } };
      }

      case 'list': {
        const listPage = await fetchOploverzPage(env, '/anime/list-mode/', {
          referer: baseUrl,
          stripHeavyTags: true
        });
        return { data: { list: normalizeAllOploverz(listPage, baseUrl) } };
      }

      default:
        throw new BadRequestError(
          `Aksi "${action}" tidak didukung provider Oploverz`,
          'ACTION_NOT_SUPPORTED'
        );
    }
  }
};
