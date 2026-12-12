import { Inject, Injectable } from '@nestjs/common';
import type { ExpressionBuilder, SelectQueryBuilder } from 'kysely';
import { KYSELY, type Db } from '../../../platform/database/database.js';
import type { Database, TitleKind } from '../../../platform/database/schema.js';
import { Errors } from '../../../platform/http/problem.js';
import type { Viewer } from '../../identity/application/viewer.service.js';
import { imageUrl } from '../domain/images.js';
import { parseTmdbExternalId } from '../sources/tmdb.client.js';
import { CatalogSources } from './catalog-sources.js';
import { pickLocalization, pickOverview } from './localization.js';

export interface TitleCard {
  id: string;
  kind: TitleKind;
  title: string;
  year: number | null;
  posterUrl: string | null;
  maturityRatingId: string | null;
  free: boolean;
}

export interface HomeRow {
  key: string;
  title: string;
  genreId: number | null;
  /** Título de referência da fileira (ex.: "Porque você assistiu …"). */
  sourceTitle: string | null;
  items: TitleCard[];
}

type TitlesQuery = SelectQueryBuilder<
  Database & { t: Database['titles']; m: Database['maturity_ratings'] },
  't' | 'm',
  {
    id: string;
    kind: TitleKind;
    original_title: string;
    release_year: number | null;
    poster_ref: string | null;
    maturity_rating_id: string | null;
  }
>;

const ROW_SIZE = 20;
const MIN_VOTES_FOR_TOP = 50;
const GENRE_ROWS = 5;
const today = () => new Date().toISOString().slice(0, 10);

/** Leitura do catálogo para quem assiste. Todo resultado respeita o perfil ativo (classificação). */
@Injectable()
export class CatalogQueryService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    private readonly sources: CatalogSources,
  ) {}

  /** Títulos visíveis para o perfil: publicados e dentro do limite de classificação. */
  private visible(viewer: Viewer): TitlesQuery {
    return this.db
      .selectFrom('titles as t')
      .leftJoin('maturity_ratings as m', 'm.id', 't.maturity_rating_id')
      .select([
        't.id',
        't.kind',
        't.original_title',
        't.release_year',
        't.poster_ref',
        't.maturity_rating_id',
      ])
      .where('t.status', '=', 'published')
      .$if(viewer.maxAge !== null, (qb) =>
        qb.where('m.min_age', '<=', viewer.maxAge!),
      ) as TitlesQuery;
  }

  private hasFreeOffer = (eb: ExpressionBuilder<Database & { t: Database['titles'] }, 't'>) =>
    eb.exists(
      eb
        .selectFrom('title_offers as o')
        .select('o.title_id')
        .whereRef('o.title_id', '=', 't.id')
        .where('o.region', '=', this.sources.region)
        .where('o.type', 'in', ['free', 'ads']),
    );

  /** Fileiras iguais para todos os perfis (respeitando a classificação). */
  async generalRows(viewer: Viewer): Promise<HomeRow[]> {
    const rows: HomeRow[] = [];
    const add = async (
      key: string,
      title: string,
      query: TitlesQuery,
      genreId: number | null = null,
    ) => {
      const items = await this.cards(await query.limit(ROW_SIZE).execute(), viewer);
      if (items.length) rows.push({ key, title, genreId, sourceTitle: null, items });
    };

    await add('trending', 'Em alta', this.visible(viewer).orderBy('t.popularity', 'desc'));
    await add(
      'free',
      'Grátis para assistir',
      this.visible(viewer).where(this.hasFreeOffer).orderBy('t.popularity', 'desc'),
    );
    await add(
      'new',
      'Lançamentos',
      this.visible(viewer).where('t.release_date', '<=', today()).orderBy('t.release_date', 'desc'),
    );
    await add(
      'series',
      'Séries populares',
      this.visible(viewer).where('t.kind', '=', 'series').orderBy('t.popularity', 'desc'),
    );
    await add(
      'top',
      'Mais bem avaliados',
      this.visible(viewer)
        .where('t.vote_count', '>=', MIN_VOTES_FOR_TOP)
        .orderBy('t.vote_average', 'desc')
        .orderBy('t.vote_count', 'desc'),
    );

    // Gêneros com mais títulos visíveis para este perfil.
    const genres = await this.db
      .selectFrom('title_genres as tg')
      .innerJoin('genres as g', 'g.id', 'tg.genre_id')
      .select(['g.id', 'g.name', (eb) => eb.fn.countAll<string>().as('count')])
      .where('tg.title_id', 'in', this.visible(viewer).clearSelect().select('t.id'))
      .groupBy(['g.id', 'g.name'])
      .orderBy('count', 'desc')
      .limit(GENRE_ROWS)
      .execute();
    for (const genre of genres) {
      await add(
        `genre-${genre.id}`,
        genre.name,
        this.visible(viewer)
          .where((eb) =>
            eb.exists(
              eb
                .selectFrom('title_genres as tg')
                .select('tg.title_id')
                .whereRef('tg.title_id', '=', 't.id')
                .where('tg.genre_id', '=', genre.id),
            ),
          )
          .orderBy('t.popularity', 'desc'),
        genre.id,
      );
    }
    return rows;
  }

  async title(viewer: Viewer, id: string) {
    const t = await this.db
      .selectFrom('titles as t')
      .leftJoin('maturity_ratings as m', 'm.id', 't.maturity_rating_id')
      .selectAll('t')
      .select(['m.code as rating_code', 'm.label as rating_label', 'm.min_age'])
      .where('t.id', '=', id)
      .where('t.status', '=', 'published')
      .executeTakeFirst();
    // Fora do limite do perfil: responde como inexistente (não revela o título).
    if (!t || (viewer.maxAge !== null && (t.min_age === null || t.min_age > viewer.maxAge))) {
      throw Errors.notFound('Título não encontrado.');
    }

    const [localizations, genres, credits, seasons, offers, externalIds] = await Promise.all([
      this.db.selectFrom('title_localizations').selectAll().where('title_id', '=', id).execute(),
      this.db
        .selectFrom('title_genres as tg')
        .innerJoin('genres as g', 'g.id', 'tg.genre_id')
        .select(['g.id', 'g.name'])
        .where('tg.title_id', '=', id)
        .orderBy('g.name')
        .execute(),
      this.db
        .selectFrom('title_credits as c')
        .innerJoin('people as p', 'p.id', 'c.person_id')
        .select([
          'p.id',
          'p.name',
          'p.profile_ref',
          'c.kind',
          'c.character',
          'c.job',
          'c.sort_order',
        ])
        .where('c.title_id', '=', id)
        .orderBy('c.sort_order')
        .execute(),
      this.db
        .selectFrom('seasons')
        .select(['season_number', 'name', 'episode_count', 'air_date', 'poster_ref'])
        .where('title_id', '=', id)
        .orderBy('season_number')
        .execute(),
      this.db
        .selectFrom('title_offers as o')
        .innerJoin('watch_providers as p', 'p.id', 'o.provider_id')
        .select([
          'o.provider_id',
          'p.name',
          'p.logo_ref',
          'p.display_priority',
          'o.type',
          'o.link',
          'o.source',
          'o.external_ref',
        ])
        .where('o.title_id', '=', id)
        .where('o.region', '=', this.sources.region)
        .orderBy('p.display_priority')
        .execute(),
      this.db
        .selectFrom('title_external_ids')
        .select(['source', 'external_id', 'metadata'])
        .where('title_id', '=', id)
        .execute(),
    ]);

    const main = pickLocalization(localizations, viewer.locale);
    const img = (ref: string | null, size: Parameters<typeof imageUrl>[1]) =>
      imageUrl(ref, size, this.sources.images);

    // Ofertas comerciais (via TMDB/JustWatch) agrupadas por serviço.
    const providers = new Map<
      string,
      { id: string; name: string; logoUrl: string | null; types: string[] }
    >();
    let watchLink: string | null = null;
    for (const o of offers.filter((o) => o.source === 'tmdb')) {
      watchLink = o.link;
      const entry = providers.get(o.provider_id) ?? {
        id: o.provider_id,
        name: o.name,
        logoUrl: img(o.logo_ref, 'logo'),
        types: [],
      };
      if (!entry.types.includes(o.type)) entry.types.push(o.type);
      providers.set(o.provider_id, entry);
    }
    const archiveMeta = new Map(
      externalIds
        .filter((e) => e.source === 'internet_archive')
        .map((e) => [e.external_id, e.metadata as { licenseUrl?: string; title?: string }]),
    );
    const archive = offers
      .filter((o) => o.source === 'internet_archive')
      .map((o) => ({
        identifier: o.external_ref,
        url: o.link,
        title: archiveMeta.get(o.external_ref)?.title ?? null,
        licenseUrl: archiveMeta.get(o.external_ref)?.licenseUrl ?? null,
      }));

    return {
      id: t.id,
      kind: t.kind,
      title: main?.title ?? t.original_title,
      originalTitle: t.original_title,
      overview: pickOverview(localizations, viewer.locale),
      tagline: main?.tagline ?? null,
      year: t.release_year,
      releaseDate: t.release_date,
      endDate: t.end_date,
      runtimeMinutes: t.runtime_minutes,
      seriesStatus: t.series_status,
      seasonCount: t.season_count,
      episodeCount: t.episode_count,
      voteAverage: t.vote_average === null ? null : Number(t.vote_average),
      voteCount: t.vote_count,
      maturityRating: t.maturity_rating_id
        ? { id: t.maturity_rating_id, code: t.rating_code!, label: t.rating_label! }
        : null,
      genres,
      posterUrl: img(t.poster_ref, 'poster'),
      backdropUrl: img(t.backdrop_ref, 'backdrop'),
      cast: credits
        .filter((c) => c.kind === 'cast')
        .map((c) => ({
          personId: c.id,
          name: c.name,
          character: c.character,
          profileUrl: img(c.profile_ref, 'profile'),
        })),
      crew: credits
        .filter((c) => c.kind === 'crew')
        .map((c) => ({
          personId: c.id,
          name: c.name,
          job: c.job ?? '',
          profileUrl: img(c.profile_ref, 'profile'),
        })),
      seasons: seasons.map((s) => ({
        number: s.season_number,
        name: s.name,
        episodeCount: s.episode_count,
        airDate: s.air_date,
        posterUrl: img(s.poster_ref, 'thumb'),
      })),
      watch: {
        region: this.sources.region,
        link: watchLink,
        providers: [...providers.values()],
        archive,
      },
      externalLinks: externalIds.flatMap((e) => {
        const url = externalUrl(e.source, e.external_id);
        return url ? [{ source: e.source, url }] : [];
      }),
    };
  }

  async season(viewer: Viewer, titleId: string, number: number) {
    await this.assertVisible(viewer, titleId);
    const season = await this.db
      .selectFrom('seasons')
      .selectAll()
      .where('title_id', '=', titleId)
      .where('season_number', '=', number)
      .executeTakeFirst();
    if (!season) throw Errors.notFound('Temporada não encontrada.');
    const episodes = await this.db
      .selectFrom('episodes')
      .selectAll()
      .where('season_id', '=', season.id)
      .orderBy('episode_number')
      .execute();
    return {
      number: season.season_number,
      name: season.name,
      overview: season.overview,
      airDate: season.air_date,
      posterUrl: imageUrl(season.poster_ref, 'poster', this.sources.images),
      episodes: episodes.map((e) => ({
        number: e.episode_number,
        name: e.name,
        overview: e.overview,
        airDate: e.air_date,
        runtimeMinutes: e.runtime_minutes,
        stillUrl: imageUrl(e.still_ref, 'still', this.sources.images),
      })),
    };
  }

  async person(viewer: Viewer, id: string) {
    const person = await this.db
      .selectFrom('people')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst();
    if (!person) throw Errors.notFound('Pessoa não encontrada.');
    const credits = await this.visible(viewer)
      .innerJoin('title_credits as c', 'c.title_id', 't.id')
      .select(['c.character', 'c.job', 't.popularity'])
      .where('c.person_id', '=', id)
      .orderBy('t.popularity', 'desc')
      .limit(100)
      .execute();
    const cards = await this.cards(credits, viewer);
    const byId = new Map(cards.map((c) => [c.id, c]));
    return {
      id: person.id,
      name: person.name,
      knownForDepartment: person.known_for_department,
      profileUrl: imageUrl(person.profile_ref, 'poster', this.sources.images),
      credits: credits.flatMap((c) => {
        const card = byId.get(c.id);
        return card ? [{ ...card, character: c.character, job: c.job }] : [];
      }),
    };
  }

  async genres(viewer: Viewer) {
    return this.db
      .selectFrom('genres as g')
      .select(['g.id', 'g.name'])
      .where((eb) =>
        eb.exists(
          eb
            .selectFrom('title_genres as tg')
            .select('tg.title_id')
            .whereRef('tg.genre_id', '=', 'g.id')
            .where('tg.title_id', 'in', this.visible(viewer).clearSelect().select('t.id')),
        ),
      )
      .orderBy('g.name')
      .execute();
  }

  async watchProviders() {
    const rows = await this.db
      .selectFrom('watch_providers as p')
      .select(['p.id', 'p.name', 'p.logo_ref'])
      .where((eb) =>
        eb.exists(
          eb
            .selectFrom('title_offers as o')
            .select('o.title_id')
            .whereRef('o.provider_id', '=', 'p.id')
            .where('o.region', '=', this.sources.region),
        ),
      )
      .orderBy('p.display_priority')
      .orderBy('p.name')
      .execute();
    return rows.map((p) => ({
      id: p.id,
      name: p.name,
      logoUrl: imageUrl(p.logo_ref, 'logo', this.sources.images),
    }));
  }

  private async assertVisible(viewer: Viewer, id: string) {
    const row = await this.visible(viewer).where('t.id', '=', id).executeTakeFirst();
    if (!row) throw Errors.notFound('Título não encontrado.');
  }

  /**
   * Cartões dos títulos informados, na mesma ordem, só os visíveis para o perfil. Usado pelas
   * fileiras pessoais (lista, histórico, recomendações), que guardam apenas ids.
   */
  async cardsFor(viewer: Viewer, ids: string[]): Promise<TitleCard[]> {
    if (!ids.length) return [];
    const rows = await this.visible(viewer)
      .where('t.id', 'in', [...new Set(ids)])
      .execute();
    const byId = new Map(rows.map((r) => [r.id, r]));
    return this.cards(
      ids.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : [])),
      viewer,
    );
  }

  /** Monta cartões (título traduzido, pôster, selo "grátis") a partir das linhas de títulos. */
  private async cards(
    rows: {
      id: string;
      kind: TitleKind;
      original_title: string;
      release_year: number | null;
      poster_ref: string | null;
      maturity_rating_id: string | null;
    }[],
    viewer: Viewer,
  ): Promise<TitleCard[]> {
    if (!rows.length) return [];
    const ids = [...new Set(rows.map((r) => r.id))];
    const [localizations, free] = await Promise.all([
      this.db
        .selectFrom('title_localizations')
        .select(['title_id', 'locale', 'title'])
        .where('title_id', 'in', ids)
        .execute(),
      this.db
        .selectFrom('title_offers')
        .select('title_id')
        .distinct()
        .where('title_id', 'in', ids)
        .where('region', '=', this.sources.region)
        .where('type', 'in', ['free', 'ads'])
        .execute(),
    ]);
    const freeIds = new Set(free.map((f) => f.title_id));
    const seen = new Set<string>();
    return rows.flatMap((r) => {
      if (seen.has(r.id)) return [];
      seen.add(r.id);
      const main = pickLocalization(
        localizations.filter((l) => l.title_id === r.id),
        viewer.locale,
      );
      return [
        {
          id: r.id,
          kind: r.kind,
          title: main?.title ?? r.original_title,
          year: r.release_year,
          posterUrl: imageUrl(r.poster_ref, 'thumb', this.sources.images),
          maturityRatingId: r.maturity_rating_id,
          free: freeIds.has(r.id),
        },
      ];
    });
  }
}

export function externalUrl(source: string, id: string): string | null {
  switch (source) {
    case 'tmdb': {
      const parsed = parseTmdbExternalId(id);
      return parsed
        ? `https://www.themoviedb.org/${parsed.kind === 'movie' ? 'movie' : 'tv'}/${parsed.id}`
        : null;
    }
    case 'imdb':
      return /^tt\d+$/.test(id) ? `https://www.imdb.com/title/${id}/` : null;
    case 'wikidata':
      return /^Q\d+$/.test(id) ? `https://www.wikidata.org/wiki/${id}` : null;
    case 'internet_archive':
      return `https://archive.org/details/${encodeURIComponent(id)}`;
    default:
      return null;
  }
}
