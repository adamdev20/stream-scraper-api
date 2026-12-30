import type { Env } from '../config/env';
import { base64UrlDecode, base64UrlEncode } from './base64';
import { ValidationError } from '../core/errors';

export interface MediaTarget {
  url: string;
  referer?: string;
}

const encoder = new TextEncoder();

async function deriveKeys(secret: string) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(secret));
  const [aes, mac] = await Promise.all([
    crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['encrypt', 'decrypt']),
    crypto.subtle.importKey('raw', digest, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  ]);
  return { aes, mac };
}

/**
 * Bungkus URL upstream menjadi token. Dengan MEDIA_SECRET token dienkripsi
 * (AES-GCM); tanpa secret hanya disamarkan (base64url) dan masih bisa dibaca.
 * IV diturunkan dari isi agar URL sama menghasilkan token sama (bisa di-cache).
 */
export async function sealTarget(target: MediaTarget, env: Env): Promise<string> {
  const plain = encoder.encode(JSON.stringify([target.url, target.referer ?? '']));
  const secret = env.MEDIA_SECRET?.trim();
  if (!secret) return base64UrlEncode(plain);

  const { aes, mac } = await deriveKeys(secret);
  const iv = new Uint8Array(await crypto.subtle.sign('HMAC', mac, plain)).slice(0, 12);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aes, plain));
  const output = new Uint8Array(iv.length + sealed.length);
  output.set(iv);
  output.set(sealed, iv.length);
  return base64UrlEncode(output);
}

export async function openToken(token: string, env: Env): Promise<MediaTarget> {
  try {
    let bytes = base64UrlDecode(token);
    const secret = env.MEDIA_SECRET?.trim();
    if (secret) {
      const { aes } = await deriveKeys(secret);
      bytes = new Uint8Array(
        await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, aes, bytes.slice(12))
      );
    }
    const [url, referer] = JSON.parse(new TextDecoder().decode(bytes)) as [string, string];
    if (typeof url !== 'string' || !url) throw new Error('kosong');
    return { url, referer: referer || undefined };
  } catch {
    throw new ValidationError('Link media tidak valid');
  }
}
