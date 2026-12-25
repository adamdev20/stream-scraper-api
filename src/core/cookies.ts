const IGNORED_COOKIE_ATTRIBUTES = new Set([
  'path',
  'domain',
  'expires',
  'max-age',
  'samesite',
  'secure',
  'httponly',
  'priority',
  'partitioned'
]);

/**
 * Menyimpan pasangan cookie dari header Set-Cookie ke jar sederhana per origin.
 * Cukup untuk menjaga sesi admin-ajax.php / halaman sumber di lingkungan Workers.
 */
export function mergeCookiesFromHeaders(jar: Map<string, string>, headers: Headers): void {
  const raw = headers.get('set-cookie');
  if (!raw) return;

  const matches = raw.matchAll(/(?:^|[,;]\s*)([A-Za-z0-9_\-]+)=([^;,\s]+)/g);
  for (const match of matches) {
    const name = match[1];
    const value = match[2];
    if (!name || value === undefined) continue;
    if (IGNORED_COOKIE_ATTRIBUTES.has(name.toLowerCase())) continue;
    jar.set(name, value);
  }
}

export function buildCookieHeader(jar: Map<string, string>): string {
  if (jar.size === 0) return '';
  return [...jar.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
}
