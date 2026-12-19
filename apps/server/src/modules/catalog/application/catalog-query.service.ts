import { currentAnimeSeason, previousAnimeSeason } from '../domain/anime.js';
import { offerState, RECENTLY_REMOVED_DAYS } from '../domain/availability.js';
import { Inject, Injectable } from '@nestjs/common';
import { sql, type ExpressionBuilder, type SelectQueryBuilder } from 'kysely';
import { KYSELY, type Db } from '../../../platform/database/database.js';
import type {
  Database,
  RecommendationReason,
  TitleKind,
} from '../../../platform/database/schema.js';
import { Errors } from '../../../platform/http/problem.js';
import type { Viewer } from '../../identity/application/viewer.service.js';
import { imageUrl } from '../domain/images.js';
import { RELATION_ORDER, relationFrom, type FranchiseOrder } from '../domain/relations.js';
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
  /** Filtros da navegação que mostram a fileira inteira ("ver tudo"), quando há. */
  filter?: HomeRowFilter | null;
  items: TitleCard[];
  /** Motivo de cada título nas fileiras personalizadas (ADR 0040). */
  reasons?: RowReason[];
}

export interface RowReason {
  titleId: string;
  kind: RecommendationReason;
  /** Nome do título, da pessoa, do estúdio, da franquia ou da coleção. */
  name: string;
}

export interface HomeRowFilter {
  providerId?: string;
  originCountry?: string;
  year?: number;
  animeSeason?: string;
  isAnime?: boolean;
  sort?: 'newest' | 'popularity';
  free?: boolean;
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
/** Fileiras por serviço de streaming na home. */
const PROVIDER_ROWS = 3;
/** "Mais assistidos": perfis distintos na semana (não expõe o que poucas pessoas assistem). */
export const MOST_WATCHED_MIN_PROFILES = 5;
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
        .where('o.status', '=', 'available')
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
      extra: { sourceTitle?: string; filter?: HomeRowFilter } = {},
    ) => {
      const items = await this.cards(await query.limit(ROW_SIZE).execute(), viewer);
      if (items.length) {
        rows.push({
          key,
          title,
          genreId,
          sourceTitle: extra.sourceTitle ?? null,
          filter: extra.filter ?? null,
          items,
        });
      }
    };
    const offerIn =
      (providerId: string) => (eb: ExpressionBuilder<Database & { t: Database['titles'] }, 't'>) =>
        eb.exists(
          eb
            .selectFrom('title_offers as o')
            .select('o.title_id')
            .whereRef('o.title_id', '=', 't.id')
            .where('o.provider_id', '=', providerId)
            .where('o.region', '=', this.sources.region)
            .where('o.status', '=', 'available'),
        );

    await add('trending', 'Em alta', this.visible(viewer).orderBy('t.popularity', 'desc'), null, {
      filter: { sort: 'popularity' },
    });
    // Mais assistidos aqui: só títulos vistos por pelo menos 5 perfis na semana (decisão C4).
    const watched = await this.db
      .selectFrom('playback_sessions')
      .select(['title_id', (eb) => eb.fn.count<string>('profile_id').distinct().as('profiles')])
      .where('started_at', '>', sql<Date>`now() - interval '7 days'`)
      .groupBy('title_id')
      .having((eb) => eb.fn.count('profile_id').distinct(), '>=', MOST_WATCHED_MIN_PROFILES)
      .orderBy('profiles', 'desc')
      .limit(ROW_SIZE)
      .execute();
    if (watched.length) {
      const items = await this.cardsFor(
        viewer,
        watched.map((w) => w.title_id),
      );
      if (items.length) {
        rows.push({
          key: 'most_watched',
          title: 'Mais assistidos no Open Stream',
          genreId: null,
          sourceTitle: null,
          filter: null,
          items,
        });
      }
    }
    await add(
      'new',
      'Lançamentos',
      this.visible(viewer).where('t.release_date', '<=', today()).orderBy('t.release_date', 'desc'),
      null,
      { filter: { sort: 'newest' } },
    );
    await add(
      'free',
      'Grátis para assistir',
      this.visible(viewer).where(this.hasFreeOffer).orderBy('t.popularity', 'desc'),
      null,
      { filter: { free: true } },
    );
    // Animes da temporada atual (ou da anterior, no começo de uma temporada).
    for (const season of [currentAnimeSeason(), previousAnimeSeason(currentAnimeSeason())]) {
      const before = rows.length;
      await add(
        'anime_season',
        'Animes da temporada',
        this.visible(viewer)
          .where('t.is_anime', '=', true)
          .where('t.anime_season', '=', season.season)
          .where('t.anime_season_year', '=', season.year)
          .orderBy('t.popularity', 'desc'),
        null,
        {
          sourceTitle: `${season.year}-${season.season}`,
          filter: { isAnime: true, animeSeason: `${season.year}-${season.season}` },
        },
      );
      if (rows.length > before) break;
    }
    // Serviços da região com mais títulos (assinatura) visíveis para o perfil.
    const providers = await this.db
      .selectFrom('title_offers as o')
      .innerJoin('watch_providers as p', 'p.id', 'o.provider_id')
      .select(['p.id', 'p.name', (eb) => eb.fn.count<string>('o.title_id').distinct().as('count')])
      .where('o.region', '=', this.sources.region)
      .where('o.status', '=', 'available')
      .where('o.type', '=', 'flatrate')
      .where('p.enabled', '=', true)
      .where('o.title_id', 'in', this.visible(viewer).clearSelect().select('t.id'))
      .groupBy(['p.id', 'p.name', 'p.display_priority'])
      .orderBy('count', 'desc')
      .orderBy('p.display_priority')
      .limit(PROVIDER_ROWS)
      .execute();
    for (const provider of providers) {
      await add(
        `provider-${provider.id}`,
        provider.name,
        this.visible(viewer).where(offerIn(provider.id)).orderBy('t.popularity', 'desc'),
        null,
        { sourceTitle: provider.name, filter: { providerId: provider.id } },
      );
    }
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
    // Produções do país da instância e lançamentos do ano.
    const region = this.sources.region;
    await add(
      `country-${region}`,
      `Produções do país (${region})`,
      this.visible(viewer)
        .where((eb) =>
          eb.exists(
            eb
              .selectFrom('title_countries as c')
              .select('c.title_id')
              .whereRef('c.title_id', '=', 't.id')
              .where('c.role', '=', 'origin')
              .where('c.country', '=', region),
          ),
        )
        .orderBy('t.popularity', 'desc'),
      null,
      { sourceTitle: region, filter: { originCountry: region } },
    );
    const year = new Date().getFullYear();
    await add(
      `year-${year}`,
      `Lançados em ${year}`,
      this.visible(viewer)
        .where('t.release_year', '=', year)
        .where('t.release_date', '<=', today())
        .orderBy('t.popularity', 'desc'),
      null,
      { sourceTitle: String(year), filter: { year } },
    );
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
          'o.status',
          'o.checked_at',
          'o.status_changed_at',
        ])
        .where('o.title_id', '=', id)
        .where('o.region', '=', this.sources.region)
        .where('p.enabled', '=', true)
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

    // Ofertas comerciais (via TMDB/JustWatch) agrupadas por serviço, com o estado (ADR 0038).
    const now = new Date();
    const providers = new Map<
      string,
      {
        id: string;
        name: string;
        logoUrl: string | null;
        types: string[];
        state: 'available' | 'unconfirmed';
        checkedAt: string;
      }
    >();
    let watchLink: string | null = null;
    const tmdbOffers = offers.filter((o) => o.source === 'tmdb');
    for (const o of tmdbOffers.filter((o) => o.status === 'available')) {
      watchLink = o.link;
      const entry = providers.get(o.provider_id) ?? {
        id: o.provider_id,
        name: o.name,
        logoUrl: img(o.logo_ref, 'logo'),
        types: [],
        state: 'available' as const,
        checkedAt: o.checked_at.toISOString(),
      };
      if (!entry.types.includes(o.type)) entry.types.push(o.type);
      // O serviço fica com a verificação mais antiga das suas ofertas.
      if (o.checked_at.toISOString() < entry.checkedAt)
        entry.checkedAt = o.checked_at.toISOString();
      entry.state =
        offerState('available', new Date(entry.checkedAt), now) === 'unconfirmed'
          ? 'unconfirmed'
          : 'available';
      providers.set(o.provider_id, entry);
    }
    // Saiu do serviço nos últimos 30 dias (e não tem outra oferta nele).
    const removedSince = now.getTime() - RECENTLY_REMOVED_DAYS * 24 * 60 * 60 * 1000;
    const recentlyRemoved = new Map<
      string,
      { id: string; name: string; logoUrl: string | null; removedAt: string }
    >();
    for (const o of tmdbOffers) {
      if (o.status !== 'unavailable' || providers.has(o.provider_id)) continue;
      if (o.status_changed_at.getTime() < removedSince) continue;
      const previous = recentlyRemoved.get(o.provider_id);
      const removedAt = o.status_changed_at.toISOString();
      if (!previous || removedAt > previous.removedAt) {
        recentlyRemoved.set(o.provider_id, {
          id: o.provider_id,
          name: o.name,
          logoUrl: img(o.logo_ref, 'logo'),
          removedAt,
        });
      }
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

    const extra = await this.enrichment(viewer, t.id, t.collection_id);
    const voices = await this.db
      .selectFrom('title_voice_credits as v')
      .innerJoin('people as p', 'p.id', 'v.person_id')
      .select([
        'v.character_name',
        'v.character_native',
        'v.character_role',
        'v.language',
        'p.id',
        'p.name',
        'p.profile_ref',
      ])
      .where('v.title_id', '=', id)
      .orderBy('v.sort_order')
      .execute();
    const anilistId = externalIds.find((e) => e.source === 'anilist')?.external_id;

    return {
      id: t.id,
      kind: t.kind,
      isAnime: t.is_anime,
      format: t.format,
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
        checkedAt: t.offers_checked_at?.toISOString() ?? null,
        providers: [...providers.values()],
        recentlyRemoved: [...recentlyRemoved.values()],
        archive,
      },
      externalLinks: externalIds.flatMap((e) => {
        const url = externalUrl(e.source, e.external_id);
        return url ? [{ source: e.source, url }] : [];
      }),
      ...extra,
      anime: anilistId
        ? {
            season: t.anime_season,
            seasonYear: t.anime_season_year,
            alternativeTitles: t.alternative_titles.slice(0, 5),
            source: 'anilist',
            sourceUrl: externalUrl('anilist', anilistId)!,
          }
        : null,
      voices: voices.map((v) => ({
        character: v.character_name,
        characterNative: v.character_native,
        role: v.character_role,
        language: v.language,
        person: { id: v.id, name: v.name, profileUrl: img(v.profile_ref, 'profile') },
      })),
    };
  }

  /** Dados do catálogo ampliado (Fase 11) na página do título. */
  private async enrichment(viewer: Viewer, id: string, collectionId: string | null) {
    const [collection, franchises, relations, companies, countries, languages, tags, videos] =
      await Promise.all([
        collectionId
          ? this.db
              .selectFrom('collection_localizations')
              .select(['locale', 'name'])
              .where('collection_id', '=', collectionId)
              .execute()
          : Promise.resolve([]),
        this.db
          .selectFrom('franchise_titles as ft')
          .innerJoin('franchises as f', 'f.id', 'ft.franchise_id')
          .select(['f.id', 'f.name', 'ft.release_order', 'ft.chronological_order'])
          .select((eb) =>
            eb
              .selectFrom('franchise_titles as fa')
              .select((eb2) => eb2.fn.countAll<string>().as('n'))
              .whereRef('fa.franchise_id', '=', 'f.id')
              .as('total'),
          )
          .where('ft.title_id', '=', id)
          .orderBy('f.name')
          .execute(),
        this.db
          .selectFrom('title_relations')
          .select(['from_title_id', 'to_title_id', 'relation'])
          .where((eb) => eb.or([eb('from_title_id', '=', id), eb('to_title_id', '=', id)]))
          .execute(),
        this.db
          .selectFrom('title_companies as tc')
          .innerJoin('companies as c', 'c.id', 'tc.company_id')
          .select(['c.id', 'c.name', 'c.logo_ref', 'c.origin_country', 'tc.role'])
          .where('tc.title_id', '=', id)
          .orderBy('tc.role')
          .orderBy('tc.sort_order')
          .execute(),
        this.db
          .selectFrom('title_countries')
          .select(['country', 'role'])
          .where('title_id', '=', id)
          .orderBy('country')
          .execute(),
        this.db
          .selectFrom('title_languages')
          .select('language')
          .where('title_id', '=', id)
          .orderBy('language')
          .execute(),
        this.db
          .selectFrom('title_tags as tt')
          .innerJoin('tags as g', 'g.id', 'tt.tag_id')
          .leftJoin('tag_localizations as l', 'l.tag_id', 'g.id')
          .select(['g.id', 'g.slug', 'g.kind', 'l.locale', 'l.name'])
          .where('tt.title_id', '=', id)
          .execute(),
        this.db
          .selectFrom('title_videos')
          .select(['site', 'video_key', 'type', 'name', 'language'])
          .where('title_id', '=', id)
          .orderBy('sort_order')
          .execute(),
      ]);

    // Relacionados: só os títulos que o perfil pode ver.
    const related = relations.map((r) => relationFrom(id, r));
    const cards = new Map(
      (
        await this.cardsFor(
          viewer,
          related.map((r) => r.otherTitleId),
        )
      ).map((c) => [c.id, c]),
    );
    const collectionName = pickLocalization(
      collection.map((c) => ({ ...c, overview: null })),
      viewer.locale,
    )?.name;

    const tagsById = new Map<string, { slug: string; kind: string; names: typeof tags }>();
    for (const t of tags) {
      const entry = tagsById.get(t.id) ?? { slug: t.slug, kind: t.kind, names: [] };
      if (t.locale) entry.names.push(t);
      tagsById.set(t.id, entry);
    }

    return {
      collection:
        collectionId && collectionName ? { id: collectionId, name: collectionName } : null,
      franchises: franchises.map((f) => ({
        id: f.id,
        name: f.name,
        releaseOrder: f.release_order,
        chronologicalOrder: f.chronological_order,
        total: Number(f.total ?? 0),
      })),
      related: related
        .flatMap((r) => {
          const card = cards.get(r.otherTitleId);
          return card ? [{ relation: r.relation, title: card }] : [];
        })
        .sort(
          (a, b) =>
            RELATION_ORDER[a.relation] - RELATION_ORDER[b.relation] ||
            (a.title.year ?? 0) - (b.title.year ?? 0),
        ),
      companies: companies.map((c) => ({
        id: c.id,
        name: c.name,
        role: c.role,
        originCountry: c.origin_country,
        logoUrl: imageUrl(c.logo_ref, 'logo', this.sources.images),
      })),
      productionCountries: countries.filter((c) => c.role === 'production').map((c) => c.country),
      originCountries: countries.filter((c) => c.role === 'origin').map((c) => c.country),
      spokenLanguages: languages.map((l) => l.language),
      tags: [...tagsById.values()]
        .map((t) => ({
          slug: t.slug,
          kind: t.kind as 'theme' | 'demographic' | 'editorial',
          name:
            pickLocalization(
              t.names.map((n) => ({ locale: n.locale!, name: n.name! })),
              viewer.locale,
            )?.name ?? t.slug,
        }))
        .sort((a, b) => a.name.localeCompare(b.name, viewer.locale)),
      videos: videos.map((v) => ({
        site: v.site,
        key: v.video_key,
        type: v.type,
        name: v.name,
        language: v.language,
      })),
    };
  }

  /** Coleção do TMDB com os títulos visíveis para o perfil, em ordem de lançamento. */
  async collection(viewer: Viewer, id: string) {
    const collection = await this.db
      .selectFrom('collections')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst();
    if (!collection) throw Errors.notFound('Coleção não encontrada.');
    const [localizations, rows] = await Promise.all([
      this.db
        .selectFrom('collection_localizations')
        .select(['locale', 'name', 'overview'])
        .where('collection_id', '=', id)
        .execute(),
      this.visible(viewer)
        .where('t.collection_id', '=', id)
        .orderBy('t.release_date', 'asc')
        .orderBy('t.release_year', 'asc')
        .orderBy('t.id')
        .execute(),
    ]);
    // Sem nenhum título que o perfil possa ver, a coleção não existe para ele.
    if (!rows.length) throw Errors.notFound('Coleção não encontrada.');
    const main = pickLocalization(localizations, viewer.locale);
    return {
      id: collection.id,
      name: main?.name ?? '',
      overview: pickOverview(localizations, viewer.locale),
      posterUrl: imageUrl(collection.poster_ref, 'poster', this.sources.images),
      backdropUrl: imageUrl(collection.backdrop_ref, 'backdrop', this.sources.images),
      items: await this.cards(rows, viewer),
    };
  }

  /** Franquia na ordem pedida, com os títulos visíveis para o perfil. */
  async franchise(viewer: Viewer, id: string, order: FranchiseOrder) {
    const franchise = await this.db
      .selectFrom('franchises')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst();
    if (!franchise) throw Errors.notFound('Franquia não encontrada.');
    const column = {
      release: 'ft.release_order',
      chronological: 'ft.chronological_order',
      recommended: 'ft.recommended_order',
    } as const;
    const rows = await this.visible(viewer)
      .innerJoin('franchise_titles as ft', 'ft.title_id', 't.id')
      .select([
        'ft.release_order',
        'ft.chronological_order',
        'ft.recommended_order',
        'ft.note',
        't.backdrop_ref',
      ])
      .where('ft.franchise_id', '=', id)
      .$if(order === 'recommended', (qb) => qb.where('ft.recommended_order', 'is not', null))
      .orderBy(column[order], 'asc')
      .execute();
    const hasRecommended = await this.db
      .selectFrom('franchise_titles')
      .select('title_id')
      .where('franchise_id', '=', id)
      .where('recommended_order', 'is not', null)
      .limit(1)
      .executeTakeFirst();
    if (!rows.length && order !== 'recommended') {
      throw Errors.notFound('Franquia não encontrada.');
    }
    const cards = new Map((await this.cards(rows, viewer)).map((c) => [c.id, c]));
    return {
      id: franchise.id,
      name: franchise.name,
      overview: franchise.overview,
      order,
      hasRecommendedOrder: Boolean(hasRecommended),
      backdropUrl: imageUrl(
        rows.find((r) => r.backdrop_ref)?.backdrop_ref ?? null,
        'backdrop',
        this.sources.images,
      ),
      items: rows.map((r, index) => ({
        ...cards.get(r.id)!,
        position: index + 1,
        releaseOrder: r.release_order,
        chronologicalOrder: r.chronological_order,
        recommendedOrder: r.recommended_order,
        note: r.note,
      })),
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
    const voiceCredits = await this.visible(viewer)
      .innerJoin('title_voice_credits as v', 'v.title_id', 't.id')
      .select(['v.character_name', 'v.language', 't.popularity'])
      .where('v.person_id', '=', id)
      .orderBy('t.popularity', 'desc')
      .limit(100)
      .execute();
    const cards = await this.cards([...credits, ...voiceCredits], viewer);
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
      voiceCredits: voiceCredits.flatMap((v) => {
        const card = byId.get(v.id);
        return card ? [{ ...card, character: v.character_name, language: v.language }] : [];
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
            .where('o.region', '=', this.sources.region)
            .where('o.status', '=', 'available'),
        ),
      )
      .where('p.enabled', '=', true)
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
        .where('status', '=', 'available')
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
    case 'anilist':
      return /^\d+$/.test(id) ? `https://anilist.co/anime/${id}` : null;
    case 'mal':
      return /^\d+$/.test(id) ? `https://myanimelist.net/anime/${id}` : null;
    case 'kitsu':
      return /^\d+$/.test(id) ? `https://kitsu.app/anime/${id}` : null;
    default:
      return null;
  }
}
