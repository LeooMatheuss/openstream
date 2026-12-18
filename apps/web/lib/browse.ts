import type { paths, Schemas } from '@openstream/api-client';

/** Filtros da navegação por catálogo (Fase 13), guardados na URL. */
export interface BrowseFilters {
  kind: '' | 'movie' | 'series';
  genreId: string;
  providerId: string;
  free: boolean;
  originCountry: string;
  originalLanguage: string;
  yearFrom: string;
  yearTo: string;
  format: string;
  animeSeason: string;
  sort: '' | 'popularity' | 'newest' | 'oldest';
}

export type SearchQuery = NonNullable<paths['/v1/search']['get']['parameters']['query']>;

const SORTS = ['popularity', 'newest', 'oldest'] as const;
const FORMATS = ['tv', 'tv_short', 'ova', 'ona', 'special', 'movie', 'short'] as const;
export const ANIME_FORMATS = FORMATS;

export function readBrowseFilters(params: URLSearchParams): BrowseFilters {
  const kind = params.get('kind');
  const sort = params.get('sort');
  const year = (key: string) => (/^\d{4}$/.test(params.get(key) ?? '') ? params.get(key)! : '');
  return {
    kind: kind === 'movie' || kind === 'series' ? kind : '',
    genreId: /^\d+$/.test(params.get('genreId') ?? '') ? params.get('genreId')! : '',
    providerId: /^[a-z0-9-]{1,40}$/.test(params.get('providerId') ?? '')
      ? params.get('providerId')!
      : '',
    free: params.get('free') === 'true',
    originCountry: /^[A-Z]{2}$/.test(params.get('originCountry') ?? '')
      ? params.get('originCountry')!
      : '',
    originalLanguage: /^[a-z]{2,3}$/.test(params.get('originalLanguage') ?? '')
      ? params.get('originalLanguage')!
      : '',
    yearFrom: year('yearFrom'),
    yearTo: year('yearTo'),
    format: (FORMATS as readonly string[]).includes(params.get('format') ?? '')
      ? params.get('format')!
      : '',
    animeSeason: /^\d{4}-(winter|spring|summer|fall)$/.test(params.get('animeSeason') ?? '')
      ? params.get('animeSeason')!
      : '',
    sort: (SORTS as readonly string[]).includes(sort ?? '') ? (sort as BrowseFilters['sort']) : '',
  };
}

/** Filtros → parâmetros da URL (só os preenchidos). */
export function browseParams(filters: BrowseFilters, extra: Record<string, string> = {}) {
  const query = new URLSearchParams(extra);
  for (const [key, value] of Object.entries(filters)) {
    if (value === true) query.set(key, 'true');
    else if (typeof value === 'string' && value) query.set(key, value);
  }
  return query;
}

/** Filtros → consulta da API de busca. */
export function searchQuery(filters: BrowseFilters): SearchQuery {
  return {
    ...(filters.kind ? { kind: filters.kind } : {}),
    ...(filters.genreId ? { genreId: Number(filters.genreId) } : {}),
    ...(filters.providerId ? { providerId: filters.providerId } : {}),
    ...(filters.free ? { free: true } : {}),
    ...(filters.originCountry ? { originCountry: filters.originCountry } : {}),
    ...(filters.originalLanguage ? { originalLanguage: filters.originalLanguage } : {}),
    ...(filters.yearFrom ? { yearFrom: Number(filters.yearFrom) } : {}),
    ...(filters.yearTo ? { yearTo: Number(filters.yearTo) } : {}),
    ...(filters.format ? { format: filters.format as NonNullable<SearchQuery['format']> } : {}),
    ...(filters.animeSeason ? { animeSeason: filters.animeSeason } : {}),
    ...(filters.sort ? { sort: filters.sort } : {}),
  };
}

/** Linha "ver tudo" de uma fileira da home: a página de navegação com os filtros dela. */
export function rowBrowseHref(filter: Schemas['HomeRowFilterDto'] | null | undefined) {
  if (!filter) return undefined;
  const query = new URLSearchParams();
  if (filter.providerId) query.set('providerId', filter.providerId);
  if (filter.originCountry) query.set('originCountry', filter.originCountry);
  if (filter.year) {
    query.set('yearFrom', String(filter.year));
    query.set('yearTo', String(filter.year));
  }
  if (filter.animeSeason) query.set('animeSeason', filter.animeSeason);
  if (filter.sort) query.set('sort', filter.sort);
  if (filter.free) query.set('free', 'true');
  return `${filter.isAnime ? '/animes' : '/buscar'}?${query}`;
}
