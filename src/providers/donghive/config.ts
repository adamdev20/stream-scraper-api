import type { Env } from '../../config/env';
import { getDonghiveBaseUrl } from '../../config/env';

export interface DonghiveConfig {
  baseUrl: string;
  hostname: string;
  includeSourceUrl: boolean;
}

export function getDonghiveConfig(env: Env): DonghiveConfig {
  const baseUrl = getDonghiveBaseUrl(env);
  return {
    baseUrl,
    hostname: new URL(baseUrl).hostname,
    includeSourceUrl: true
  };
}
