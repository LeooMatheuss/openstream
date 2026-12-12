import { HttpStatus, Injectable } from '@nestjs/common';
import { AppError } from '../../../platform/http/problem.js';
import { SearchClient, SearchUnavailableError } from '../../../platform/search/search.client.js';
import type { TitleKind } from '../../../platform/database/schema.js';
import type { Viewer } from '../../identity/application/viewer.service.js';
import { imageUrl } from '../domain/images.js';
import { CatalogSources } from './catalog-sources.js';
import type { TitleCard } from './catalog-query.service.js';
import { TITLES_INDEX, type TitleDocument } from './search-indexer.service.js';

export interface SearchParams {
  q?: string;
  kind?: TitleKind;
  genreId?: number;
  providerId?: string;
  free?: boolean;
  yearFrom?: number;
  yearTo?: number;
  page: number;
  pageSize: number;
}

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
    return filters;
  }

  async query(viewer: Viewer, params: SearchParams) {
    const q = params.q?.trim() ?? '';
    try {
      const result = await this.search.search<TitleDocument>(TITLES_INDEX, {
        q,
        filter: CatalogSearchService.filters(viewer, params),
        page: params.page,
        hitsPerPage: params.pageSize,
        ...(q ? {} : { sort: ['popularity:desc'] }),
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
