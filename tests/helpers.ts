import assert from 'node:assert/strict';
import { parse } from 'node-html-parser';
import type { Env } from '../src/config/env';
import type { HtmlPage } from '../src/providers/types';

/** Env minimal untuk tes yang memanggil app.request langsung. */
export const ENV: Env = {
  BASE_URL_OTAKUDESU: 'https://otakudesu.test',
  BASE_URL_DONGHIVE: 'https://donghive.test',
  ALLOWLIST_HOSTS:
    'desustream.com,*.desustream.com,desustream.net,*.desustream.net,googlevideo.com,*.googlevideo.com'
};

export const IMAGE_CACHE_CONTROL =
  'public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800';

export function assertCorsHeaders(headers: Headers): void {
  assert.equal(headers.get('access-control-allow-origin'), '*');
  assert.ok(headers.get('access-control-allow-methods')?.includes('GET'));
  assert.ok(headers.get('access-control-allow-headers')?.includes('Range'));
  const expose = headers.get('access-control-expose-headers') ?? '';
  for (const name of ['Content-Range', 'Accept-Ranges', 'Content-Length', 'Content-Type']) {
    assert.ok(expose.includes(name), `Expose header harus memuat ${name}`);
  }
}

export interface FetchCall {
  url: string;
  headers: Headers;
}

/** Ganti global fetch sementara untuk merekam panggilan upstream. */
export async function withFetch(
  handler: (url: string, headers: Headers) => Promise<Response> | Response,
  run: (calls: FetchCall[]) => Promise<void>
): Promise<void> {
  const originalFetch = globalThis.fetch;
  const calls: FetchCall[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    const headers = new Headers(init?.headers as HeadersInit | undefined);
    calls.push({ url, headers });
    return handler(url, headers);
  }) as typeof fetch;

  try {
    await run(calls);
  } finally {
    globalThis.fetch = originalFetch;
  }
}

export function makePage(html: string, finalUrl: string): HtmlPage {
  return {
    html,
    document: parse(html, { parseNoneClosedTags: true }),
    finalUrl
  };
}
