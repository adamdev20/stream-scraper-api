import type { LinkCollector } from '../links';

export function rewriteM3u8(content: string, baseUrl: string, links: LinkCollector): string {
  return content
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;

      if (trimmed.startsWith('#')) {
        return line.replace(/URI=(["'])(.*?)\1/gi, (match, quote: string, uri: string) => {
          const rewritten = links.wrap(uri, baseUrl);
          return rewritten === uri ? match : `URI=${quote}${rewritten}${quote}`;
        });
      }

      const leading = line.match(/^\s*/)?.[0] ?? '';
      const trailing = line.match(/\s*$/)?.[0] ?? '';
      const rewritten = links.wrap(trimmed, baseUrl);
      return rewritten === trimmed ? line : `${leading}${rewritten}${trailing}`;
    })
    .join('\n');
}
