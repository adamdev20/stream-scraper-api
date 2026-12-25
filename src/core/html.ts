import type { HTMLElement, Node } from 'node-html-parser';

export type ElementLike = HTMLElement | Node | null | undefined;

/** Teks elemen (dirapikan), opsional diekstrak dengan regex grup pertama. */
export const Text = (el: ElementLike, regexp?: RegExp): string => {
  const text = el?.text;
  if (regexp && text) {
    const match = text.match(regexp);
    if (match) return match[1]?.trim() || '';
  }
  return text?.trim() || '';
};

/** Nilai atribut elemen, atau string kosong bila tidak ada. */
export const Attr = (el: HTMLElement | null | undefined, attribute: string): string => {
  return el?.getAttribute(attribute) || '';
};

/** Segmen terakhir path dari href elemen (biasanya slug/id). */
export const Id = (el: HTMLElement | null | undefined): string => {
  const url = el?.getAttribute('href');
  if (!url) return '';
  const cleanUrl = url.split('?')[0].split('#')[0];
  const arr = cleanUrl.split('/').filter(Boolean);
  return arr[arr.length - 1] || '';
};

/** Angka dari teks elemen, opsional diekstrak dengan regex grup pertama. */
export const Num = (el: HTMLElement | null | undefined, regexp?: RegExp): number | null => {
  const text = el?.text;
  if (regexp && text) {
    const match = text.match(regexp);
    if (match) return Number(match[1]?.trim()) || null;
  }
  return Number(text?.replace(/,/g, '').trim()) || null;
};

export function normalizeTextBlock(raw: string | null | undefined): string {
  return String(raw ?? '')
    .replace(/\u00a0/g, ' ')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t\f\v]+/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join(' ')
    .trim();
}

/**
 * Ambil daftar paragraf sinopsis secara toleran terhadap variasi tema/selector.
 * Mencoba container berurutan; memakai <p> jika ada, atau fallback teks container.
 */
export function extractParagraphList(
  root: HTMLElement,
  containerSelectors: readonly string[]
): string[] {
  for (const selector of containerSelectors) {
    const containers = root.querySelectorAll(selector);
    if (containers.length === 0) continue;

    for (const container of containers) {
      const paragraphNodes = container.querySelectorAll('p');
      if (paragraphNodes.length > 0) {
        const paragraphs = paragraphNodes
          .map((node) => normalizeTextBlock(node.text))
          .filter(Boolean);
        if (paragraphs.length > 0) return paragraphs;
      }

      const fallbackText = normalizeTextBlock(container.text);
      if (fallbackText) return [fallbackText];
    }
  }

  return [];
}
