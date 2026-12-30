import type { LinkCollector } from '../links';
import { decodeHtmlEntities } from './entities';

/**
 * Rewrite manifest DASH (.mpd) agar seluruh URL segmen/inisialisasi melewati
 * proxy. URL relatif di-resolve terhadap <BaseURL> (jika ada) atau URL manifest,
 * lalu atribut XML ditulis ulang menjadi path media.
 */
export function rewriteMpd(content: string, baseUrl: string, links: LinkCollector): string {
  let effectiveBase = baseUrl;
  const baseMatch = content.match(/<BaseURL[^>]*>\s*([^<]+?)\s*<\/BaseURL>/i);
  if (baseMatch) {
    try {
      effectiveBase = new URL(decodeHtmlEntities(baseMatch[1].trim()), baseUrl).toString();
    } catch {
      // BaseURL tidak valid; tetap gunakan URL manifest sebagai basis.
    }
  }

  return content
    .replace(
      /\b(media|initialization|sourceURL|href|src|poster)\s*=\s*(["'])([^"']*)\2/gi,
      (match: string, attr: string, quote: string, rawValue: string) => {
        const value = decodeHtmlEntities(rawValue.trim());
        if (!value) return match;
        const rewritten = links.wrap(value, effectiveBase);
        if (rewritten === value) return match;
        return `${attr}=${quote}${rewritten}${quote}`;
      }
    )
    .replace(
      /<BaseURL[^>]*>\s*([^<]+?)\s*<\/BaseURL>/gi,
      (match: string, rawValue: string) => {
        const value = decodeHtmlEntities(rawValue.trim());
        if (!value) return match;
        const rewritten = links.wrap(value, baseUrl);
        if (rewritten === value) return match;
        return `<BaseURL>${rewritten}</BaseURL>`;
      }
    );
}
