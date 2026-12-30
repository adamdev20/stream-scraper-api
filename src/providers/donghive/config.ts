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

/** Host player/mirror yang butuh Referer situs ini. */
export const DONGHIVE_EMBED_HOSTS = [
  'morencius.com',
  'myvidplay.com',
  'playmogo.com',
  'dailymotion.com',
  'dmcdn.net',
  'dm-event.net',
  'd.tube',
  'odysee.com',
  'odycdn.com',
  'doodstream.com',
  'doodcdn.io',
  'dood.video',
  'imgds.net',
  'sxlzbz.com',
  'antsyunboned.com',
  'cloudatacdn.com',
  'pixibay.cc'
];
