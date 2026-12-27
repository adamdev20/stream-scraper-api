import type { StreamProvider } from './types';
import { donghiveProvider } from './donghive';
import { oploverzProvider } from './oploverz';
import { otakudesuProvider } from './otakudesu';

/**
 * Daftar provider aktif. Untuk menambah web streaming baru:
 * 1. Buat folder src/providers/<nama>/ dengan kontrak StreamProvider.
 * 2. Tambahkan instance provider ke array ini.
 * Core, cache, transport, dan route dinamis tidak perlu diubah.
 */
const REGISTERED_PROVIDERS: readonly StreamProvider[] = [
  otakudesuProvider,
  donghiveProvider,
  oploverzProvider
];

export function listProviders(): readonly StreamProvider[] {
  return REGISTERED_PROVIDERS;
}

export function resolveProvider(idOrAlias: string): StreamProvider | null {
  const key = idOrAlias.trim().toLowerCase();
  if (!key) return null;
  return (
    REGISTERED_PROVIDERS.find(
      (provider) => provider.id.toLowerCase() === key || provider.aliases.includes(key)
    ) ?? null
  );
}

export function getProviderIds(): string[] {
  return REGISTERED_PROVIDERS.map((provider) => provider.id);
}
