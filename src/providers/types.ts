import type { HTMLElement } from 'node-html-parser';
import type { Env } from '../config/env';

export type StreamAction =
  | 'home'
  | 'ongoing'
  | 'completed'
  | 'schedule'
  | 'search'
  | 'detail'
  | 'episode'
  | 'server'
  | 'genre'
  | 'genres'
  | 'list'
  | 'batch';

export interface ActionParams {
  page: number;
  id?: string;
  q?: string;
}

export interface HtmlPage {
  html: string;
  document: HTMLElement;
  finalUrl: string;
}

export interface ProviderRequestContext {
  action: StreamAction;
  params: ActionParams;
  request: Request;
  env: Env;
}

export interface ProviderResult {
  data: unknown;
  /** Field tambahan level atas untuk kompatibilitas respons lama (pagination, query, genreId). */
  legacy?: Record<string, unknown>;
  meta?: Record<string, unknown>;
}

export interface StreamProvider {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  /** Alias nama provider pada URL, mis. "anime" untuk otakudesu. */
  readonly aliases: readonly string[];
  readonly actions: readonly StreamAction[];
  readonly embedHosts: readonly string[];
  getBaseUrl(env: Env): string;
  execute(action: StreamAction, context: ProviderRequestContext): Promise<ProviderResult>;
}
