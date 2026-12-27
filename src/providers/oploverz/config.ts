import type { Env } from '../../config/env';
import { getOploverzBaseUrl } from '../../config/env';

export interface OploverzConfig {
  baseUrl: string;
  hostname: string;
  includeSourceUrl: boolean;
}

export function getOploverzConfig(env: Env): OploverzConfig {
  const baseUrl = getOploverzBaseUrl(env);
  return {
    baseUrl,
    hostname: new URL(baseUrl).hostname,
    includeSourceUrl: true
  };
}
