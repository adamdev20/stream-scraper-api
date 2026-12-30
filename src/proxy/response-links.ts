import { isAllowedUrl } from '../config/allowlist';
import type { Env } from '../config/env';
import type { StreamAction } from '../providers/types';
import { createMediaPath } from './links';

/** Field yang berisi media dan harus dimuat lewat proxy. */
const MEDIA_KEYS = new Set(['poster', 'defaultStreamingUrl']);

/**
 * Salin data respons sambil mengganti URL media dengan link /m/. Objek asli
 * tidak diubah agar isi cache tetap berupa URL upstream.
 */
export async function proxifyMedia(
  data: unknown,
  action: StreamAction,
  requestUrl: string,
  env: Env
): Promise<unknown> {
  const origin = new URL(requestUrl).origin;

  const walk = async (value: unknown, key: string): Promise<unknown> => {
    if (typeof value === 'string') {
      // "url" hanya media pada aksi "server"; di aksi lain itu link download.
      const isMedia = MEDIA_KEYS.has(key) || (action === 'server' && key === 'url');
      // Fragment (#key pada mega.nz) hanya terbaca di URL asli; host di luar
      // allowlist akan ditolak proxy. Keduanya dibiarkan apa adanya.
      if (!isMedia || value.includes('#') || !isAllowedUrl(value, env)) return value;
      return origin + (await createMediaPath({ url: value }, env));
    }
    if (Array.isArray(value)) return Promise.all(value.map((item) => walk(item, key)));
    if (value && typeof value === 'object') {
      const entries = Object.entries(value).map(
        async ([childKey, child]) => [childKey, await walk(child, childKey)] as const
      );
      return Object.fromEntries(await Promise.all(entries));
    }
    return value;
  };

  return walk(data, '');
}
