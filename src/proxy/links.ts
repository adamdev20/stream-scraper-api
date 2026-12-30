import type { Env } from '../config/env';
import { sealTarget, type MediaTarget } from './token';

export async function createMediaPath(target: MediaTarget, env: Env): Promise<string> {
  return `/m/${await sealTarget(target, env)}`;
}

/**
 * Rewriter dokumen bersifat sinkron, enkripsi bersifat async: tiap URL diberi
 * placeholder dulu, lalu semuanya diganti sekaligus oleh apply().
 */
export function createLinkCollector(referer: string) {
  const urls: string[] = [];

  return {
    wrap(rawUrl: string, baseUrl: string): string {
      const trimmed = rawUrl.trim();
      if (!trimmed || /^(?:data|blob|javascript|about|mailto|tel|skd|file):/i.test(trimmed)) {
        return rawUrl;
      }
      try {
        const resolved = new URL(trimmed, baseUrl);
        if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return rawUrl;
        return `\u0000${urls.push(resolved.toString()) - 1}\u0000`;
      } catch {
        return rawUrl;
      }
    },
    async apply(content: string, env: Env): Promise<string> {
      const paths = await Promise.all(urls.map((url) => createMediaPath({ url, referer }, env)));
      return content.replace(/\u0000(\d+)\u0000/g, (_match, index: string) => paths[Number(index)]);
    }
  };
}

export type LinkCollector = ReturnType<typeof createLinkCollector>;
