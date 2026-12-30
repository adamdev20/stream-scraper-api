import type { Env } from '../config/env';
import { listProviders } from '../providers/registry';
import { HTML_ACCEPT } from '../core/transport';

export const IMAGE_ACCEPT = 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8';
const VIDEO_ACCEPT = 'video/webm,video/ogg,video/*;q=0.9,*/*;q=0.8';

type TargetKind = 'image' | 'video' | 'document';

interface TargetInfo {
  kind: TargetKind;
  accept: string;
  dest: string;
  mode: string;
  cacheSeconds: number;
}

export function classifyTarget(url: URL, forceImage = false): TargetInfo {
  const pathname = url.pathname.toLowerCase();
  if (forceImage || /\.(png|jpe?g|webp|gif|avif|svg|ico|bmp)$/.test(pathname)) {
    return { kind: 'image', accept: IMAGE_ACCEPT, dest: 'image', mode: 'no-cors', cacheSeconds: 86400 };
  }
  if (/\.(mp4|webm|mkv|m3u8|mpd|m4s|ts|m4v)$/.test(pathname)) {
    return { kind: 'video', accept: VIDEO_ACCEPT, dest: 'video', mode: 'no-cors', cacheSeconds: 3600 };
  }
  return { kind: 'document', accept: HTML_ACCEPT, dest: 'document', mode: 'navigate', cacheSeconds: 300 };
}

function isSameOrSubdomain(hostname: string, root: string): boolean {
  return hostname === root || hostname.endsWith(`.${root}`);
}

/** Referer/Origin mengikuti provider pemilik host (situs asal atau embed-nya). */
export function resolveRefererAndOrigin(
  target: URL,
  env: Env,
  explicitReferer?: string
): { referer: string; origin: string } {
  if (explicitReferer) {
    try {
      return { referer: explicitReferer, origin: new URL(explicitReferer).origin };
    } catch {
      return { referer: explicitReferer, origin: target.origin };
    }
  }

  const host = target.hostname.toLowerCase();
  const owner = listProviders().find((provider) => {
    const roots = [new URL(provider.getBaseUrl(env)).hostname, ...provider.embedHosts];
    return roots.some((root) => isSameOrSubdomain(host, root));
  });
  const origin = owner ? new URL(owner.getBaseUrl(env)).origin : target.origin;
  return { referer: `${origin}/`, origin };
}
