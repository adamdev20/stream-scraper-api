export function base64ToUtf8(b64: string): string {
  const normalized = String(b64 || '')
    .trim()
    .replace(/ /g, '+')
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  const padded = normalized.padEnd(
    normalized.length + ((4 - (normalized.length % 4)) % 4),
    '='
  );
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function utf8ToBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function normalizeStreamUrl(rawUrl = ''): string {
  const cleaned = String(rawUrl || '').trim();
  if (!cleaned || cleaned === 'about:blank') return '';
  if (cleaned.startsWith('//')) return `https:${cleaned}`;
  return cleaned;
}

export function extractIframeSrc(html = ''): string {
  const iframeMatch = html.match(/<iframe[^>]+src=["']([^"']+)["']/i);
  return normalizeStreamUrl(iframeMatch?.[1] || '');
}

export function stripHeavyTags(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '');
}

export function resolveAbsoluteUrl(rawUrl: string | undefined | null, baseUrl: string): string {
  const text = String(rawUrl || '').trim();
  if (!text) return '';
  const normalized = normalizeStreamUrl(text);
  try {
    return new URL(normalized, baseUrl).toString();
  } catch {
    return normalized;
  }
}
