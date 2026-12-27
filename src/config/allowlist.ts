import type { Env } from './env';
import { getDonghiveBaseUrl, getOtakudesuBaseUrl, getOploverzBaseUrl } from './env';
import { ForbiddenHostError } from '../core/errors';

function normalizeHostPattern(raw: string): string {
  const value = raw.trim().toLowerCase().replace(/\.$/, '');
  if (!value) return '';
  if (value.startsWith('*.')) {
    const suffix = value.slice(2).replace(/^\.+/, '');
    return suffix ? `*.${suffix}` : '';
  }
  return value;
}

function extractHostname(rawUrl: string): string | null {
  try {
    const hostname = new URL(rawUrl).hostname.toLowerCase().replace(/\.$/, '');
    return hostname || null;
  } catch {
    return null;
  }
}

function addHostWithSubdomains(target: Set<string>, hostname: string | null): void {
  if (!hostname) return;
  target.add(hostname);
  target.add(`*.${hostname}`);
}

/**
 * Daftar host/pattern yang diizinkan untuk /proxy:
 * - hostname + wildcard subdomain dari BASE_URL_OTAKUDESU, BASE_URL_DONGHIVE, dan BASE_URL_OPLOVERZ
 * - host/pattern tambahan dari ALLOWLIST_HOSTS (mis. desustream.net,*.desustream.net)
 */
export function getAllowedHosts(env: Env): Set<string> {
  const allowed = new Set<string>();

  addHostWithSubdomains(allowed, extractHostname(getOtakudesuBaseUrl(env)));
  addHostWithSubdomains(allowed, extractHostname(getDonghiveBaseUrl(env)));
  addHostWithSubdomains(allowed, extractHostname(getOploverzBaseUrl(env)));

  const external = (env.ALLOWLIST_HOSTS ?? '')
    .split(',')
    .map((entry) => normalizeHostPattern(entry))
    .filter(Boolean);

  for (const entry of external) {
    allowed.add(entry);
  }

  return allowed;
}

export function isHostAllowed(hostname: string, allowedHosts: Set<string>): boolean {
  const host = hostname.trim().toLowerCase().replace(/\.$/, '');
  if (!host) return false;
  if (allowedHosts.has(host)) return true;

  for (const pattern of allowedHosts) {
    if (!pattern.startsWith('*.')) continue;
    const suffix = pattern.slice(2);
    if (host.endsWith(`.${suffix}`)) return true;
  }

  return false;
}

export interface AllowlistOptions {
  /** Host tambahan yang tepercaya (mis. hostname base URL provider aktif). */
  extraHosts?: Iterable<string>;
  /** Jika true (default), hanya https: yang diizinkan. */
  requireHttps?: boolean;
}

export function isAllowedUrl(rawUrl: string | URL, env: Env, options: AllowlistOptions = {}): boolean {
  let url: URL;
  try {
    url = rawUrl instanceof URL ? rawUrl : new URL(rawUrl);
  } catch {
    return false;
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
  if (options.requireHttps !== false && url.protocol !== 'https:') return false;

  const allowed = getAllowedHosts(env);
  const hostname = url.hostname.toLowerCase();

  if (isHostAllowed(hostname, allowed)) return true;
  if (options.extraHosts) {
    for (const extra of options.extraHosts) {
      if (extra.toLowerCase() === hostname) return true;
    }
  }
  return false;
}

export function assertAllowedUrl(
  rawUrl: string | URL,
  env: Env,
  options: AllowlistOptions = {}
): URL {
  let url: URL;
  try {
    url = rawUrl instanceof URL ? rawUrl : new URL(rawUrl);
  } catch {
    throw new ForbiddenHostError('URL target tidak valid atau host tidak diizinkan', {
      url: String(rawUrl)
    });
  }

  if (!isAllowedUrl(url, env, options)) {
    throw new ForbiddenHostError('Host target tidak diizinkan oleh ALLOWLIST_HOSTS', {
      hostname: url.hostname,
      protocol: url.protocol
    });
  }

  return url;
}
