import { parse } from 'node-html-parser';
import type { Env } from '../../config/env';
import { buildCookieHeader, mergeCookiesFromHeaders } from '../../core/cookies';
import { BadRequestError, ParseError, toAppError } from '../../core/errors';
import { stripHeavyTags } from '../../core/encoding';
import { HTML_ACCEPT, transportText } from '../../core/transport';
import type { HtmlPage } from '../types';
import { getDonghiveConfig } from './config';

const cookieJars = new Map<string, Map<string, string>>();

function getCookieJar(origin: string): Map<string, string> {
  let jar = cookieJars.get(origin);
  if (!jar) {
    jar = new Map<string, string>();
    cookieJars.set(origin, jar);
  }
  return jar;
}

export interface FetchDonghiveOptions {
  referer?: string | null;
  stripHeavyTags?: boolean;
}

export async function fetchDonghivePage(
  env: Env,
  pathname: string,
  options: FetchDonghiveOptions = {}
): Promise<HtmlPage> {
  const { baseUrl } = getDonghiveConfig(env);

  let url: URL;
  try {
    url = pathname.startsWith('http') ? new URL(pathname) : new URL(pathname, baseUrl);
  } catch {
    throw new BadRequestError('URL halaman Donghive tidak valid', 'INVALID_URL');
  }

  let referer: string | undefined;
  if (options.referer) {
    try {
      referer = new URL(options.referer, baseUrl).toString();
    } catch {
      referer = baseUrl;
    }
  }

  const jar = getCookieJar(url.origin);
  const cookie = buildCookieHeader(jar);
  const headers: Record<string, string> = {};
  if (cookie) headers.Cookie = cookie;

  let result;
  try {
    result = await transportText(url.toString(), {
      env,
      headers,
      referer,
      accept: HTML_ACCEPT,
      dest: 'document',
      mode: 'navigate'
    });
  } catch (error) {
    throw toAppError(error);
  }

  mergeCookiesFromHeaders(jar, result.headers);

  let html = result.text;
  if (!html.trim()) {
    throw new ParseError('Konten halaman Donghive kosong', { url: url.toString() });
  }
  if (options.stripHeavyTags) {
    html = stripHeavyTags(html);
  }

  const document = parse(html, { parseNoneClosedTags: true });
  return {
    html,
    document,
    finalUrl: result.url || url.toString()
  };
}

export function clearDonghiveSession(origin?: string): void {
  if (origin) {
    cookieJars.delete(origin);
    return;
  }
  cookieJars.clear();
}
