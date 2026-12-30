import assert from 'node:assert/strict';
import { parse } from 'node-html-parser';
import type { Env } from '../src/config/env';
import type { HtmlPage } from '../src/providers/types';

/** Env minimal untuk tes yang memanggil app.request langsung. */
export const ENV: Env = {
  BASE_URL_OTAKUDESU: 'https://otakudesu.test',
  BASE_URL_DONGHIVE: 'https://donghive.test',
  BASE_URL_OPLOVERZ: 'https://oploverz.test',
  ALLOWLIST_HOSTS:
    'otakudesu.show,otakudesu.cloud,otakudesu.best,donghive.vip,donghub.vip,www.donghive.vip,oploverz.am,oploverz.xin,*.oploverz.xin,desustream.com,*.desustream.com,desustream.net,*.desustream.net,1.bp.blogspot.com,*.bp.blogspot.com,cdn.odcloud.net,*.odcloud.net,filedon.co,*.filedon.co,googlevideo.com,*.googlevideo.com,upbolt.to,*.upbolt.to,wp.com,*.wp.com,blogger.com,*.blogger.com,acefile.co,*.acefile.co,vik1ngf1le.online,*.vik1ngf1le.online,vikingfile.com,*.vikingfile.com,dailymotion.com,*.dailymotion.com,dmcdn.net,*.dmcdn.net,dm-event.net,*.dm-event.net,mega.nz,*.mega.nz,morencius.com,*.morencius.com,odysee.com,*.odysee.com,odycdn.com,*.odycdn.com,d.tube,*.d.tube,abyssplayer.com,*.abyssplayer.com,abyss.to,*.abyss.to,iamcdn.net,*.iamcdn.net,myvidplay.com,*.myvidplay.com,playmogo.com,*.playmogo.com,doodstream.com,*.doodstream.com,doodcdn.io,*.doodcdn.io,dood.video,*.dood.video,imgds.net,*.imgds.net,sxlzbz.com,*.sxlzbz.com,antsyunboned.com,*.antsyunboned.com,cloudatacdn.com,*.cloudatacdn.com,pixibay.cc,*.pixibay.cc,d2pf0ys5xus6n.cloudfront.net,cdnjs.cloudflare.com,challenges.cloudflare.com,static.cloudflareinsights.com,fonts.googleapis.com,fonts.gstatic.com,www.google.com,www.gstatic.com,chrome.google.com,imasdk.googleapis.com,youtube.googleapis.com,video.google.com,i9.ytimg.com,cdn.jsdelivr.net,unpkg.com,www.googletagmanager.com,mc.yandex.ru,narrow-wilson.s3.eu-west-par.io.cloud.ovh.net'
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

/** Ubah link /m/<token> (tanpa secret) ke bentuk terbaca agar mudah diperiksa. */
export function readableLinks(text: string): string {
  return text.replace(/\/m\/([A-Za-z0-9_-]+)/g, (_match, token: string) => {
    const [url, referer] = JSON.parse(Buffer.from(token, 'base64url').toString()) as string[];
    return `/proxy?${new URLSearchParams(referer ? { url, referer } : { url })}`;
  });
}
