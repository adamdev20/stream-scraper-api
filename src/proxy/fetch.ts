import { assertAllowedUrl } from '../config/allowlist';
import type { Env } from '../config/env';
import { UpstreamError } from '../core/errors';
import { transportStream, type TransportStreamResult } from '../core/transport';

const MAX_REDIRECTS = 5;

export async function cancelBody(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // Abaikan kegagalan cancel body.
  }
}

export async function fetchUpstreamWithSafeRedirects(
  startUrl: URL,
  env: Env,
  options: {
    referer: string;
    accept: string;
    dest: string;
    mode: string;
    headers: Record<string, string>;
    maxAttempts?: number;
  }
): Promise<TransportStreamResult> {
  let currentUrl = startUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const result = await transportStream(currentUrl.toString(), {
      env,
      referer: options.referer,
      accept: options.accept,
      dest: options.dest,
      mode: options.mode,
      headers: options.headers,
      maxAttempts: options.maxAttempts,
      redirect: 'manual'
    });

    if (result.status >= 300 && result.status < 400) {
      const location = result.headers.get('location');
      await cancelBody(result.response);
      if (!location) {
        throw new UpstreamError('Redirect upstream tidak memiliki header Location', {
          url: currentUrl.toString(),
          upstreamStatus: result.status
        });
      }

      let nextUrl: URL;
      try {
        nextUrl = new URL(location, result.url || currentUrl.toString());
      } catch {
        throw new UpstreamError('Location redirect upstream tidak valid', {
          url: currentUrl.toString(),
          location
        });
      }

      // Validasi setiap hop agar redirect tidak pernah keluar dari allowlist/https.
      assertAllowedUrl(nextUrl, env);
      currentUrl = nextUrl;
      continue;
    }

    return result;
  }

  throw new UpstreamError('Terlalu banyak redirect dari upstream', {
    url: startUrl.toString(),
    maxRedirects: MAX_REDIRECTS
  });
}
