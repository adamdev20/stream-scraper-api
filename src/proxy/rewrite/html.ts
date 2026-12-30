import type { LinkCollector } from '../links';
import { decodeHtmlEntities } from './entities';

/**
 * CSS penstabil layout player upstream. DesuStream hanya memakai
 * `video { height: 90vh }` tanpa width, sehingga sebelum metadata video siap
 * elemen video memakai ukuran default 300x150 dan tampak portrait (9:16).
 * Aturan ini membuat video selalu mengisi lebar container dengan rasio asli.
 */
const PLAYER_STABILIZER_MARKER = 'proxy-player-stabilizer';
const PLAYER_STABILIZER_STYLE =
  `<style id="${PLAYER_STABILIZER_MARKER}">` +
  'video{width:100%!important;height:auto!important;max-width:100%;max-height:100vh;object-fit:contain;background:#000}' +
  '</style>';
const VIDEO_ELEMENT_RE = /<video[\s>]/i;

function injectPlayerStabilizer(html: string): string {
  // Hanya dokumen yang benar-benar memuat player video.
  if (!VIDEO_ELEMENT_RE.test(html) || html.includes(PLAYER_STABILIZER_MARKER)) return html;
  if (/<head[^>]*>/i.test(html)) {
    return html.replace(/<head[^>]*>/i, (head) => `${head}${PLAYER_STABILIZER_STYLE}`);
  }
  if (/<html[^>]*>/i.test(html)) {
    return html.replace(/<html[^>]*>/i, (htmlTag) => `${htmlTag}<head>${PLAYER_STABILIZER_STYLE}</head>`);
  }
  return `${PLAYER_STABILIZER_STYLE}${html}`;
}

export function rewriteHtmlDocument(html: string, baseUrl: string, links: LinkCollector): string {
  let result = html.replace(
    /\b(src|href|poster)\s*=\s*(["'])([^"']*)\2/gi,
    (match, attr: string, quote: string, rawValue: string) => {
      const rawTrimmed = rawValue.trim();
      if (!rawTrimmed || rawTrimmed.startsWith('#')) return match;

      const value = decodeHtmlEntities(rawTrimmed);
      if (/^(?:javascript|data|blob|mailto|tel|about):/i.test(value)) return match;

      const rewritten = links.wrap(value, baseUrl);
      if (rewritten === rawTrimmed || rewritten === value) return match;
      return `${attr}=${quote}${rewritten}${quote}`;
    }
  );

  const metaTag = '<meta name="referrer" content="no-referrer">';
  if (!/<meta[^>]+name=["']referrer["']/i.test(result)) {
    if (/<head[^>]*>/i.test(result)) {
      result = result.replace(/<head[^>]*>/i, (head) => `${head}${metaTag}`);
    } else if (/<html[^>]*>/i.test(result)) {
      result = result.replace(/<html[^>]*>/i, (htmlTag) => `${htmlTag}<head>${metaTag}</head>`);
    } else {
      result = `${metaTag}${result}`;
    }
  }

  return injectPlayerStabilizer(result);
}
