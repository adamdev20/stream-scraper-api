import { z } from 'zod';
import { ValidationError } from '../../core/errors';
import type { ActionParams, StreamAction } from '../../providers/types';

const pageSchema = z.preprocess(
  (value) => (value === '' || value === undefined || value === null ? undefined : value),
  z.coerce
    .number()
    .int('Parameter "page" harus berupa bilangan bulat')
    .min(1, 'Parameter "page" minimal 1')
    .max(10000, 'Parameter "page" terlalu besar')
    .default(1)
);

const rawString = z.preprocess(
  (value) =>
    value === undefined || value === null
      ? undefined
      : typeof value === 'string'
        ? value
        : typeof value === 'number'
          ? String(value)
          : value,
  z.string().optional()
);

function pickFirst(...values: Array<string | undefined>): string | undefined {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value;
  }
  return undefined;
}

function cleanId(raw: string | undefined): string {
  return (raw || '').trim().replace(/^\/+|\/+$/g, '');
}

function hasPathTraversal(value: string): boolean {
  if (value.includes('\\')) return true;
  return value.split('/').some((segment) => segment === '..');
}

const paginationSchema = z
  .object({ page: pageSchema })
  .transform((value) => ({ page: value.page }));

const searchSchema = z
  .object({
    q: rawString,
    query: rawString,
    s: rawString,
    page: pageSchema
  })
  .transform((value) => ({
    q: (pickFirst(value.q, value.query, value.s) || '').trim(),
    page: value.page
  }))
  .refine((value) => value.q.length > 0, {
    message: 'Parameter query "q" wajib diisi',
    path: ['q']
  });

const detailSchema = z
  .object({
    id: rawString,
    animeId: rawString,
    slug: rawString,
    page: pageSchema
  })
  .transform((value) => ({
    id: cleanId(pickFirst(value.id, value.animeId, value.slug)),
    page: value.page
  }))
  .refine((value) => value.id.length > 0, {
    message: 'Parameter "id" (animeId) wajib diisi',
    path: ['id']
  })
  .refine((value) => !hasPathTraversal(value.id), {
    message: 'Parameter "id" tidak valid',
    path: ['id']
  });

const episodeSchema = z
  .object({
    id: rawString,
    episodeId: rawString,
    slug: rawString,
    page: pageSchema
  })
  .transform((value) => ({
    id: cleanId(pickFirst(value.id, value.episodeId, value.slug)),
    page: value.page
  }))
  .refine((value) => value.id.length > 0, {
    message: 'Parameter "id" (episodeId) wajib diisi',
    path: ['id']
  })
  .refine((value) => !hasPathTraversal(value.id), {
    message: 'Parameter "id" tidak valid',
    path: ['id']
  });

const serverSchema = z
  .object({
    id: rawString,
    serverId: rawString,
    page: pageSchema
  })
  .transform((value) => ({
    id: cleanId(pickFirst(value.id, value.serverId)),
    page: value.page
  }))
  .refine((value) => value.id.length > 0, {
    message: 'Parameter id wajib diisi',
    path: ['id']
  })
  .refine((value) => !value.id.includes('..'), {
    message: 'Parameter "id" tidak valid',
    path: ['id']
  });

const genreSchema = z
  .object({
    id: rawString,
    genreId: rawString,
    page: pageSchema
  })
  .transform((value) => ({
    id: cleanId(pickFirst(value.id, value.genreId)),
    page: value.page
  }))
  .refine((value) => value.id.length > 0, {
    message: 'Parameter "id" (genreId) wajib diisi',
    path: ['id']
  })
  .refine((value) => !hasPathTraversal(value.id), {
    message: 'Parameter "id" tidak valid',
    path: ['id']
  });

const batchSchema = z
  .object({
    id: rawString,
    batchId: rawString,
    page: pageSchema
  })
  .transform((value) => ({
    id: cleanId(pickFirst(value.id, value.batchId)),
    page: value.page
  }))
  .refine((value) => value.id.length > 0, {
    message: 'Parameter "id" (batchId) wajib diisi',
    path: ['id']
  })
  .refine((value) => !hasPathTraversal(value.id), {
    message: 'Parameter "id" tidak valid',
    path: ['id']
  });

const ACTION_SCHEMAS: Record<StreamAction, z.ZodTypeAny> = {
  home: paginationSchema,
  ongoing: paginationSchema,
  completed: paginationSchema,
  schedule: paginationSchema,
  search: searchSchema,
  detail: detailSchema,
  episode: episodeSchema,
  server: serverSchema,
  genre: genreSchema,
  genres: paginationSchema,
  list: paginationSchema,
  batch: batchSchema
};

export function parseActionParams(
  action: StreamAction,
  raw: Record<string, unknown>
): ActionParams {
  const schema = ACTION_SCHEMAS[action];
  const parsed = schema.safeParse(raw);

  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message
    }));
    throw new ValidationError('Parameter permintaan tidak valid', { issues });
  }

  return parsed.data as ActionParams;
}
