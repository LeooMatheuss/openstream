import { Inject, Injectable } from '@nestjs/common';
import { KYSELY, type Db } from '../../../platform/database/database.js';
import type { OutboxHandler } from '../../../platform/outbox/outbox.processor.js';
import { SearchClient } from '../../../platform/search/search.client.js';
import { CatalogSources } from './catalog-sources.js';
import { pickLocalization } from './localization.js';
import { SEARCH_INDEX_EVENT } from './title-importer.service.js';

export const TITLES_INDEX = 'titles';

/** Documento do índice de busca: só o necessário para buscar, filtrar e exibir o cartão. */
export interface TitleDocument {
  id: string;
  kind: 'movie' | 'series';
  isAnime: boolean;
  format: string | null;
  /** Temporada de lançamento do anime (`2024-spring`) e o ano, para filtros (Fase 13). */
  animeSeason: string | null;
  animeSeasonYear: number | null;
  title: string;
  originalTitle: string;
  otherTitles: string[];
  overview: string | null;
  year: number | null;
  /** Data de lançamento como número (`20240405`), para ordenar por novidade (Fase 13). */
  releaseDate: number | null;
  /** País de origem (ISO 3166-1) e idioma original, para os filtros de navegação. */
  originCountries: string[];
  originalLanguage: string | null;
  genreIds: number[];
  genres: string[];
  /** Ausente quando o título não tem classificação (fica fora dos perfis com limite). */
  maturityAge?: number;
  maturityRatingId: string | null;
  providerIds: string[];
  free: boolean;
  people: string[];
  /** Tags (nomes em todos os idiomas) e palavras-chave do TMDB: só para encontrar o título. */
  tags: string[];
  keywords: string[];
  popularity: number;
  posterRef: string | null;
}

export const TITLES_INDEX_SETTINGS = {
  searchableAttributes: [
    'title',
    'originalTitle',
    'otherTitles',
    'people',
    'tags',
    'keywords',
    'overview',
  ],
  filterableAttributes: [
    'kind',
    'isAnime',
    'format',
    'animeSeason',
    'animeSeasonYear',
    'genreIds',
    'year',
    'releaseDate',
    'originCountries',
    'originalLanguage',
    'maturityAge',
    'providerIds',
    'free',
  ],
  sortableAttributes: ['popularity', 'year', 'releaseDate'],
  rankingRules: ['words', 'typo', 'proximity', 'attribute', 'sort', 'exactness', 'popularity:desc'],
  typoTolerance: { minWordSizeForTypos: { oneTypo: 4, twoTypos: 8 } },
  pagination: { maxTotalHits: 2000 },
};

const BATCH = 500;

/** Mantém o índice de busca em sincronia com o banco (eventos da outbox e reindexação completa). */
@Injectable()
export class SearchIndexer {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    private readonly search: SearchClient,
    private readonly sources: CatalogSources,
  ) {}

  async ensureIndex(): Promise<void> {
    await this.search.ensureIndex(TITLES_INDEX, 'id', TITLES_INDEX_SETTINGS);
  }

  /**
   * Atualiza um título no índice; títulos ocultos ou removidos saem do índice. Espera o Meilisearch
   * aplicar a mudança: o evento da outbox só conta como entregue (e repete se falhar) depois disso.
   */
  async indexTitle(titleId: string): Promise<void> {
    const [doc] = await this.buildDocuments([titleId]);
    const task = doc
      ? await this.search.addDocuments(TITLES_INDEX, [doc as unknown as Record<string, unknown>])
      : await this.search.deleteDocument(TITLES_INDEX, titleId);
    await this.search.waitForTask(task.taskUid);
  }

  /** Recria o índice inteiro a partir do banco. Retorna quantos títulos foram indexados. */
  async reindexAll(): Promise<number> {
    await this.ensureIndex();
    const clear = await this.search.deleteAllDocuments(TITLES_INDEX);
    await this.search.waitForTask(clear.taskUid);
    let total = 0;
    let lastId: string | null = null;
    for (;;) {
      const ids = await this.db
        .selectFrom('titles')
        .select('id')
        .where('status', '=', 'published')
        .$if(lastId !== null, (qb) => qb.where('id', '>', lastId!))
        .orderBy('id')
        .limit(BATCH)
        .execute();
      if (!ids.length) break;
      const docs = await this.buildDocuments(ids.map((r) => r.id));
      const task = await this.search.addDocuments(
        TITLES_INDEX,
        docs as unknown as Record<string, unknown>[],
      );
      await this.search.waitForTask(task.taskUid, { timeoutMs: 120_000 });
      total += docs.length;
      lastId = ids[ids.length - 1]!.id;
    }
    return total;
  }

  async buildDocuments(ids: string[]): Promise<TitleDocument[]> {
    if (!ids.length) return [];
    const titles = await this.db
      .selectFrom('titles as t')
      .leftJoin('maturity_ratings as m', 'm.id', 't.maturity_rating_id')
      .select([
        't.id',
        't.kind',
        't.original_title',
        't.release_year',
        't.release_date',
        't.original_language',
        't.maturity_rating_id',
        't.popularity',
        't.poster_ref',
        't.is_anime',
        't.format',
        't.keywords',
        't.anime_season',
        't.anime_season_year',
        't.alternative_titles',
        'm.min_age',
      ])
      .where('t.id', 'in', ids)
      .where('t.status', '=', 'published')
      .execute();
    if (!titles.length) return [];
    const found = titles.map((t) => t.id);

    const [localizations, genres, offers, people, tags, countries] = await Promise.all([
      this.db
        .selectFrom('title_localizations')
        .select(['title_id', 'locale', 'title', 'overview'])
        .where('title_id', 'in', found)
        .execute(),
      this.db
        .selectFrom('title_genres as tg')
        .innerJoin('genres as g', 'g.id', 'tg.genre_id')
        .select(['tg.title_id', 'g.id', 'g.name'])
        .where('tg.title_id', 'in', found)
        .execute(),
      this.db
        .selectFrom('title_offers as o')
        .innerJoin('watch_providers as p', 'p.id', 'o.provider_id')
        .select(['o.title_id', 'o.provider_id', 'o.type'])
        .where('o.title_id', 'in', found)
        .where('o.region', '=', this.sources.region)
        .where('o.status', '=', 'available')
        .where('p.enabled', '=', true)
        .execute(),
      this.db
        .selectFrom('title_credits as c')
        .innerJoin('people as p', 'p.id', 'c.person_id')
        .select(['c.title_id', 'p.name'])
        .where('c.title_id', 'in', found)
        .where((eb) =>
          eb.or([eb('c.sort_order', '<', 8), eb('c.job', 'in', ['Director', 'Creator'])]),
        )
        // Vozes dos personagens principais (animes, ADR 0037).
        .union((eb) =>
          eb
            .selectFrom('title_voice_credits as v')
            .innerJoin('people as p', 'p.id', 'v.person_id')
            .select(['v.title_id', 'p.name'])
            .where('v.title_id', 'in', found)
            .where('v.character_role', '=', 'main'),
        )
        .execute(),
      this.db
        .selectFrom('title_tags as tt')
        .innerJoin('tag_localizations as l', 'l.tag_id', 'tt.tag_id')
        .select(['tt.title_id', 'l.name'])
        .where('tt.title_id', 'in', found)
        .execute(),
      this.db
        .selectFrom('title_countries')
        .select(['title_id', 'country'])
        .where('title_id', 'in', found)
        .where('role', '=', 'origin')
        .execute(),
    ]);
    const group = <T extends { title_id: string }>(rows: T[]) => {
      const map = new Map<string, T[]>();
      for (const row of rows) map.set(row.title_id, [...(map.get(row.title_id) ?? []), row]);
      return map;
    };
    const locByTitle = group(localizations);
    const genresByTitle = group(genres);
    const offersByTitle = group(offers);
    const peopleByTitle = group(people);
    const tagsByTitle = group(tags);
    const countriesByTitle = group(countries);

    return titles.map((t) => {
      const locs = locByTitle.get(t.id) ?? [];
      const main = pickLocalization(locs, 'pt-BR');
      const titleOffers = offersByTitle.get(t.id) ?? [];
      const titleGenres = genresByTitle.get(t.id) ?? [];
      return {
        id: t.id,
        kind: t.kind,
        isAnime: t.is_anime,
        format: t.format,
        animeSeason:
          t.anime_season && t.anime_season_year ? `${t.anime_season_year}-${t.anime_season}` : null,
        animeSeasonYear: t.anime_season_year,
        title: main?.title ?? t.original_title,
        originalTitle: t.original_title,
        // Traduções e, nos animes, nomes em romaji, japonês e alternativos.
        otherTitles: [...new Set([...locs.map((l) => l.title), ...t.alternative_titles])].filter(
          (n) => n !== main?.title,
        ),
        overview: main?.overview?.slice(0, 500) ?? null,
        year: t.release_year,
        releaseDate: t.release_date
          ? Number(String(t.release_date).slice(0, 10).replaceAll('-', ''))
          : null,
        originCountries: (countriesByTitle.get(t.id) ?? []).map((c) => c.country),
        originalLanguage: t.original_language,
        genreIds: titleGenres.map((g) => g.id),
        genres: titleGenres.map((g) => g.name),
        ...(t.min_age !== null ? { maturityAge: t.min_age } : {}),
        maturityRatingId: t.maturity_rating_id,
        providerIds: [...new Set(titleOffers.map((o) => o.provider_id))],
        free: titleOffers.some((o) => o.type === 'free' || o.type === 'ads'),
        people: [...new Set((peopleByTitle.get(t.id) ?? []).map((p) => p.name))],
        tags: [...new Set((tagsByTitle.get(t.id) ?? []).map((g) => g.name))],
        keywords: t.keywords,
        popularity: t.popularity,
        posterRef: t.poster_ref,
      };
    });
  }
}

/** Handler da outbox: cada mudança de título atualiza o índice. */
@Injectable()
export class SearchIndexOutboxHandler implements OutboxHandler {
  readonly type = SEARCH_INDEX_EVENT;
  constructor(private readonly indexer: SearchIndexer) {}

  async handle(payload: Record<string, unknown>): Promise<void> {
    await this.indexer.indexTitle(String(payload.titleId));
  }
}
