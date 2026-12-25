import type { Context } from 'hono';
import type { AppBindings } from '../app-env';
import { getAllowedHosts } from '../config/allowlist';
import { listProviders } from '../providers/registry';
import { successResponse } from '../core/response';

export function healthHandler(c: Context<AppBindings>): Response {
  const providers = listProviders().map((provider) => ({
    id: provider.id,
    name: provider.name,
    baseUrl: provider.getBaseUrl(c.env),
    actions: [...provider.actions]
  }));

  return successResponse({
    data: {
      status: 'ok',
      service: 'anime-scraper-api',
      version: '1.0.0',
      timestamp: new Date().toISOString(),
      providers
    },
    meta: {
      allowlistHosts: getAllowedHosts(c.env).size,
      upstreamProxyConfigured: Boolean(c.env.UPSTREAM_PROXY_URL)
    }
  });
}

export function providersHandler(c: Context<AppBindings>): Response {
  const providers = listProviders().map((provider) => ({
    id: provider.id,
    name: provider.name,
    description: provider.description,
    aliases: [...provider.aliases],
    baseUrl: provider.getBaseUrl(c.env),
    actions: [...provider.actions]
  }));

  return successResponse({
    data: {
      providers,
      count: providers.length
    },
    meta: {
      timestamp: new Date().toISOString()
    },
    headers: {
      'Cache-Control': 'public, max-age=300, stale-while-revalidate=600'
    }
  });
}
