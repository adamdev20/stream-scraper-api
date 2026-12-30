export interface Env {
  /** Kunci enkripsi link /m/. Tanpa ini URL asli hanya disamarkan. */
  MEDIA_SECRET?: string;
  /** Base URL sumber Otakudesu, dapat diganti tanpa mengubah kode. */
  BASE_URL_OTAKUDESU?: string;
  /** Base URL sumber Donghive, dapat diganti tanpa mengubah kode. */
  BASE_URL_DONGHIVE?: string;
  /** Base URL sumber Oploverz, dapat diganti tanpa mengubah kode. */
  BASE_URL_OPLOVERZ?: string;
  /** Daftar hostname yang diizinkan untuk /proxy, dipisahkan koma. */
  ALLOWLIST_HOSTS?: string;
  /** URL endpoint proxy upstream (opsional). Mendukung placeholder {url} atau query ?url=. */
  UPSTREAM_PROXY_URL?: string;
  /** Bearer token untuk proxy upstream (opsional). */
  UPSTREAM_PROXY_TOKEN?: string;
  /** Aktifkan rate limit (default: aktif). Isi "false"/"0"/"off" untuk mematikan. */
  RATE_LIMIT_ENABLED?: string;
  /** Maksimum request JSON API per IP per jendela waktu (default 180). */
  RATE_LIMIT_REQUESTS?: string;
  /** Maksimum request /proxy (gambar & video) per IP per jendela waktu (default 900). */
  RATE_LIMIT_PROXY_REQUESTS?: string;
  /** Panjang jendela rate limit dalam detik (default 60, maks 3600). */
  RATE_LIMIT_WINDOW_SECONDS?: string;
}

export const DEFAULT_BASE_URLS = {
  otakudesu: 'https://otakudesu.show',
  donghive: 'https://donghive.vip',
  oploverz: 'https://oploverz.am'
} as const;

export function normalizeBaseUrl(raw: string | undefined, fallback: string): string {
  const candidate = (raw || '').trim();
  if (!candidate) return fallback;

  try {
    const url = new URL(candidate);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return fallback;
    return url.toString().replace(/\/+$/, '');
  } catch {
    return fallback;
  }
}

export function getOtakudesuBaseUrl(env: Env): string {
  return normalizeBaseUrl(env.BASE_URL_OTAKUDESU, DEFAULT_BASE_URLS.otakudesu);
}

export function getDonghiveBaseUrl(env: Env): string {
  return normalizeBaseUrl(env.BASE_URL_DONGHIVE, DEFAULT_BASE_URLS.donghive);
}

export function getOploverzBaseUrl(env: Env): string {
  return normalizeBaseUrl(env.BASE_URL_OPLOVERZ, DEFAULT_BASE_URLS.oploverz);
}

export interface RateLimitConfig {
  enabled: boolean;
  apiLimit: number;
  proxyLimit: number;
  windowSeconds: number;
}

export const DEFAULT_RATE_LIMIT = {
  apiLimit: 180,
  proxyLimit: 900,
  windowSeconds: 60
} as const;

function toPositiveInt(raw: string | undefined, fallback: number, max: number): number {
  const value = Number.parseInt((raw || '').trim(), 10);
  if (!Number.isFinite(value) || value <= 0) return fallback;
  return Math.min(value, max);
}

function isDisabledFlag(raw: string | undefined): boolean {
  const value = (raw || '').trim().toLowerCase();
  return value === 'false' || value === '0' || value === 'off' || value === 'no';
}

/** Baca konfigurasi rate limit dari env; nilai tidak valid memakai default. */
export function getRateLimitConfig(env: Env): RateLimitConfig {
  return {
    enabled: !isDisabledFlag(env.RATE_LIMIT_ENABLED),
    apiLimit: toPositiveInt(env.RATE_LIMIT_REQUESTS, DEFAULT_RATE_LIMIT.apiLimit, 100000),
    proxyLimit: toPositiveInt(
      env.RATE_LIMIT_PROXY_REQUESTS,
      DEFAULT_RATE_LIMIT.proxyLimit,
      100000
    ),
    windowSeconds: toPositiveInt(env.RATE_LIMIT_WINDOW_SECONDS, DEFAULT_RATE_LIMIT.windowSeconds, 3600)
  };
}
