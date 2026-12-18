import { HttpStatus, Injectable } from '@nestjs/common';
import { AppError } from '../../../platform/http/problem.js';
import { SearchClient, SearchUnavailableError } from '../../../platform/search/search.client.js';
import type { TitleFormat, TitleKind } from '../../../platform/database/schema.js';
import type { Viewer } from '../../identity/application/viewer.service.js';
import { imageUrl } from '../domain/images.js';
import { CatalogSources } from './catalog-sources.js';
import type { TitleCard } from './catalog-query.service.js';
import { TITLES_INDEX, type TitleDocument } from './search-indexer.service.js';

export const SEARCH_SORTS = ['relevance', 'popularity', 'newest', 'oldest'] as const;
export type SearchSort = (typeof SEARCH_SORTS)[number];

export interface SearchParams {
  q?: string;
  kind?: TitleKind;
  /** true: só animes; false: sem animes (páginas Filmes e Séries). */
  isAnime?: boolean;
  format?: TitleFormat;
  genreId?: number;
  providerId?: string;
  free?: boolean;
  yearFrom?: number;
  yearTo?: number;
  originCountry?: string;
  originalLanguage?: string;
  /** Temporada de anime, `2024-spring`. */
  animeSeason?: string;
  sort?: SearchSort;
  /** Devolve a contagem por país e idioma (para montar os filtros). */
  facets?: boolean;
  page: number;
  pageSize: number;
}

export interface FacetCount {
  value: string;
  count: number;
}

const SEASON_INDEX = { winter: 0, spring: 1, summer: 2, fall: 3 } as const;
/** `2024-spring` → número que ordena as temporadas no tempo. */
const seasonOrder = (value: string) => {
  const [year, season] = value.split('-');
  return Number(year) * 4 + (SEASON_INDEX[season as keyof typeof SEASON_INDEX] ?? 0);
};

/** Data de hoje no formato indexado (`20261218`). */
const todayNumber = () => Number(new Date().toISOString().slice(0, 10).replaceAll('-', ''));

/** Busca textual e navegação com filtros, sempre limitada pela classificação do perfil ativo. */
@Injectable()
export class CatalogSearchService {
  constructor(
    private readonly search: SearchClient,
    private readonly sources: CatalogSources,
  ) {}

  /** Filtros no formato do Meilisearch. Valores já validados nos DTOs (números e ids simples). */
  static filters(viewer: Viewer, params: SearchParams): string[] {
    const filters: string[] = [];
    if (viewer.maxAge !== null) filters.push(`maturityAge <= ${Math.trunc(viewer.maxAge)}`);
    if (params.kind) filters.push(`kind = ${params.kind === 'series' ? 'series' : 'movie'}`);
    if (params.genreId !== undefined) filters.push(`genreIds = ${Math.trunc(params.genreId)}`);
    if (params.providerId && /^[a-z0-9-]+$/.test(params.providerId)) {
      filters.push(`providerIds = "${params.providerId}"`);
    }
    if (params.free) filters.push('free = true');
    if (params.yearFrom !== undefined) filters.push(`year >= ${Math.trunc(params.yearFrom)}`);
    if (params.yearTo !== undefined) filters.push(`year <= ${Math.trunc(params.yearTo)}`);
    if (params.isAnime !== undefined)
      filters.push(`isAnime = ${params.isAnime ? 'true' : 'false'}`);
    if (params.format && /^[a-z_]+$/.test(params.format)) filters.push(`format = ${params.format}`);
    if (params.originCountry && /^[A-Z]{2}$/.test(params.originCountry)) {
      filters.push(`originCountries = ${params.originCountry}`);
    }
    if (params.originalLanguage && /^[a-z]{2,3}$/.test(params.originalLanguage)) {
      filters.push(`originalLanguage = ${params.originalLanguage}`);
    }
    if (params.animeSeason && /^\d{4}-(winter|spring|summer|fall)$/.test(params.animeSeason)) {
      filters.push(`animeSeason = "${params.animeSeason}"`);
    }
    // Novidades: só o que já foi lançado.
    if (params.sort === 'newest') filters.push(`releaseDate <= ${todayNumber()}`);
    return filters;
  }

  static sort(params: SearchParams, q: string): string[] | undefined {
    switch (params.sort) {
      case 'popularity':
        return ['popularity:desc'];
      case 'newest':
        return ['releaseDate:desc', 'popularity:desc'];
      case 'oldest':
        return ['releaseDate:asc', 'popularity:desc'];
      default:
        // Sem texto, "relevância" é popularidade.
        return q ? undefined : ['popularity:desc'];
    }
  }

  private static facetList(distribution: Record<string, number> | undefined): FacetCount[] {
    return Object.entries(distribution ?? {})
      .map(([value, count]) => ({ value, count }))
      .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value))
      .slice(0, 80);
  }

  async query(viewer: Viewer, params: SearchParams) {
    const q = params.q?.trim() ?? '';
    try {
      const result = await this.search.search<TitleDocument>(TITLES_INDEX, {
        q,
        filter: CatalogSearchService.filters(viewer, params),
        page: params.page,
        hitsPerPage: params.pageSize,
        ...(CatalogSearchService.sort(params, q)
          ? { sort: CatalogSearchService.sort(params, q) }
          : {}),
        ...(params.facets
          ? { facets: ['originCountries', 'originalLanguage', 'animeSeason'] }
          : {}),
        attributesToRetrieve: [
          'id',
          'kind',
          'title',
          'year',
          'posterRef',
          'maturityRatingId',
          'free',
        ],
      });
      return {
        items: result.hits.map((hit): TitleCard => ({
          id: hit.id,
          kind: hit.kind,
          title: hit.title,
          year: hit.year,
          posterUrl: imageUrl(hit.posterRef, 'thumb', this.sources.images),
          maturityRatingId: hit.maturityRatingId,
          free: hit.free,
        })),
        page: result.page ?? params.page,
        pageSize: params.pageSize,
        total: result.totalHits ?? 0,
        totalPages: result.totalPages ?? 0,
        ...(params.facets
          ? {
              facets: {
                originCountries: CatalogSearchService.facetList(
                  result.facetDistribution?.originCountries,
                ),
                originalLanguages: CatalogSearchService.facetList(
                  result.facetDistribution?.originalLanguage,
                ),
                // Temporadas de anime da mais nova para a mais antiga.
                animeSeasons: CatalogSearchService.facetList(
                  result.facetDistribution?.animeSeason,
                ).sort((a, b) => seasonOrder(b.value) - seasonOrder(a.value)),
              },
            }
          : {}),
      };
    } catch (error) {
      if (error instanceof SearchUnavailableError) {
        if ((error as Error & { status?: number }).status === 404) {
          return {
            items: [],
            page: params.page,
            pageSize: params.pageSize,
            total: 0,
            totalPages: 0,
          };
        }
        throw new AppError(
          HttpStatus.SERVICE_UNAVAILABLE,
          'SEARCH_UNAVAILABLE',
          'A busca está temporariamente indisponível. Tente novamente em instantes.',
        );
      }
      throw error;
    }
  }
}
