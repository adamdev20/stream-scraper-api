import type { Env } from '../../config/env';
import { getOtakudesuBaseUrl } from '../../config/env';

export const DEFAULT_VIDEO_ACTION = '2a3505c93b0035d3f455df82bf976b84';
export const DEFAULT_NONCE_ACTION = 'aa1208d27f29ca340c92c66d1926f13f';

export const OTAKUDESU_SESSION_TTL_MS = 5 * 60 * 1000;
export const OTAKUDESU_SESSION_SKEW_MS = 30 * 1000;

export interface OtakudesuConfig {
  baseUrl: string;
  hostname: string;
  includeSourceUrl: boolean;
}

export function getOtakudesuConfig(env: Env): OtakudesuConfig {
  const baseUrl = getOtakudesuBaseUrl(env);
  return {
    baseUrl,
    hostname: new URL(baseUrl).hostname,
    includeSourceUrl: true
  };
}
