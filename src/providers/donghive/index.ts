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
import { DONGHIVE_EMBED_HOSTS, getDonghiveConfig } from './config';
import {
  normalizeCompletedDonghuas,
  normalizeDonghuaDetails,
  normalizeEpisodeDetails,
  normalizeHome,
  normalizeOngoingDonghuas,
  normalizePagination,
  normalizeSchedules,
  normalizeSearchedDonghuas,
  normalizeServerDetails
} from './normalizers';
import { parsePagination, parseSeriesSlugFromEpisodePage } from './parsers';
import { fetchDonghivePage } from './session';

const DONGHIVE_ACTIONS: readonly StreamAction[] = [
  'home',
  'ongoing',
  'completed',
  'schedule',
  'search',
  'detail',
  'episode',
  'server'
];

function requireId(params: ActionParams, message: string): string {
  const id = (params.id || '').trim().replace(/^\/+|\/+$/g, '');
  if (!id) throw new ValidationError(message);
  return id;
}

export const donghiveProvider: StreamProvider = {
  id: 'donghive',
  name: 'Donghive',
  description: 'Sumber streaming donghua subtitle Indonesia.',
  aliases: ['donghua'],
  actions: DONGHIVE_ACTIONS,
  embedHosts: DONGHIVE_EMBED_HOSTS,

  getBaseUrl(env: Env): string {
    return getDonghiveConfig(env).baseUrl;
  },

  async execute(action: StreamAction, context: ProviderRequestContext): Promise<ProviderResult> {
    const { env, params } = context;
    const { baseUrl } = getDonghiveConfig(env);
    const page = params.page || 1;

    switch (action) {
      case 'home': {
        const homePage = await fetchDonghivePage(env, '/', {
          referer: baseUrl,
          stripHeavyTags: true
        });
        return { data: normalizeHome(homePage, baseUrl) };
      }

      case 'ongoing': {
        const listPage = await fetchDonghivePage(
          env,
          `/anime/?status=ongoing&order=update&page=${page}`,
          { referer: baseUrl, stripHeavyTags: true }
        );
        return {
          data: { animeList: normalizeOngoingDonghuas(listPage, baseUrl) },
          legacy: {
            pagination: normalizePagination(parsePagination(listPage.document, page))
          }
        };
      }

      case 'completed': {
        const listPage = await fetchDonghivePage(
          env,
          `/anime/?status=completed&order=update&page=${page}`,
          { referer: baseUrl, stripHeavyTags: true }
        );
        return {
          data: { animeList: normalizeCompletedDonghuas(listPage, baseUrl) },
          legacy: {
            pagination: normalizePagination(parsePagination(listPage.document, page))
          }
        };
      }

      case 'schedule': {
        const schedulePage = await fetchDonghivePage(env, '/schedule/', {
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
        const searchPage = await fetchDonghivePage(env, path, {
          referer: baseUrl,
          stripHeavyTags: true
        });
        return {
          data: { animeList: normalizeSearchedDonghuas(searchPage, baseUrl) },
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
          detailPage = await fetchDonghivePage(env, `/${encodeURIComponent(slug)}/`, {
            referer: baseUrl,
            stripHeavyTags: true
          });
        } catch (error) {
          if (isAppError(error) && error.status === 404) {
            detailPage = await fetchDonghivePage(
              env,
              `/anime/${encodeURIComponent(slug)}/`,
              { referer: baseUrl, stripHeavyTags: true }
            );
          } else {
            throw error;
          }
        }
        // Kartu & URL sering menunjuk halaman episode. Halaman itu tidak punya
        // daftar episode maupun sinopsis cerita, jadi buka halaman seri induknya.
        const seriesSlug = parseSeriesSlugFromEpisodePage(detailPage.document);
        if (seriesSlug && seriesSlug !== slug) {
          const seriesPage = await fetchDonghivePage(
            env,
            `/${encodeURIComponent(seriesSlug)}/`,
            { referer: baseUrl, stripHeavyTags: true }
          );
          return {
            data: {
              details: {
                ...normalizeDonghuaDetails(seriesPage, baseUrl),
                requestedEpisodeId: slug
              }
            }
          };
        }
        return { data: { details: normalizeDonghuaDetails(detailPage, baseUrl) } };
      }

      case 'episode': {
        const slug = requireId(params, 'Parameter "id" (episodeId/slug) wajib diisi');
        const episodePage = await fetchDonghivePage(env, `/${encodeURIComponent(slug)}/`, {
          referer: baseUrl,
          stripHeavyTags: true
        });
        return { data: { details: normalizeEpisodeDetails(episodePage, baseUrl) } };
      }

      case 'server': {
        const serverId = requireId(params, 'Parameter id wajib diisi');
        const details = normalizeServerDetails(serverId);
        // Hanya host https yang lolos allowlist yang boleh dikembalikan agar
        // URL pasti bisa diputar lewat /proxy dan serverId tidak jadi SSRF.
        assertAllowedUrl(details.url, env);
        return { data: details };
      }

      default:
        throw new BadRequestError(
          `Aksi "${action}" tidak didukung provider Donghive`,
          'ACTION_NOT_SUPPORTED'
        );
    }
  }
};
