import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { KYSELY, type Db, type DbExecutor } from '../../../platform/database/database.js';
import type { OfferType } from '../../../platform/database/schema.js';
import { OutboxService } from '../../../platform/outbox/outbox.service.js';
import type { ImportedCollection, ImportedTitle } from '../domain/imported-title.js';
import { normalizeTitle, yearOf } from '../domain/normalize.js';
import type { ArchiveItem } from '../sources/internet-archive.client.js';
import { CatalogSources } from './catalog-sources.js';

export const SEARCH_INDEX_EVENT = 'search.index_title';

/**
 * Grava títulos vindos das fontes externas. Idempotente: reimportar atualiza o mesmo registro
 * (identificado pelo id externo) sem duplicar. A situação editorial (publicado/oculto) é preservada.
 */
@Injectable()
export class TitleImporter {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    private readonly outbox: OutboxService,
    private readonly sources: CatalogSources,
  ) {}

  async upsert(input: ImportedTitle): Promise<{ titleId: string; created: boolean }> {
    return this.db.transaction().execute(async (trx) => {
      const existing = await this.findByExternalIds(trx, [
        ['tmdb', input.tmdbId],
        ...(input.imdbId ? ([['imdb', input.imdbId]] as const) : []),
      ]);
      const values = {
        kind: input.kind,
        original_title: input.originalTitle.slice(0, 500),
        normalized_title: normalizeTitle(input.originalTitle),
        original_language: input.originalLanguage,
        release_date: input.releaseDate,
        release_year: yearOf(input.releaseDate),
        end_date: input.endDate,
        runtime_minutes: input.runtimeMinutes,
        maturity_rating_id: input.maturityRatingId,
        series_status: input.seriesStatus,
        season_count: input.seasonCount,
        episode_count: input.episodeCount,
        popularity: input.popularity,
        vote_average: input.voteAverage,
        vote_count: input.voteCount,
        poster_ref: input.posterRef,
        backdrop_ref: input.backdropRef,
        keywords: input.keywords,
        collection_id: input.collection ? await this.upsertCollection(trx, input.collection) : null,
        last_synced_at: new Date(),
      };
      // Anime e formato vêm da fonte só na criação; depois, quem decide é o painel (ADR 0035).
      const titleId = existing
        ? (
            await trx
              .updateTable('titles')
              .set((eb) => ({
                ...values,
                format: eb.fn.coalesce('format', eb.val(input.format)),
              }))
              .where('id', '=', existing)
              .returning('id')
              .executeTakeFirstOrThrow()
          ).id
        : (
            await trx
              .insertInto('titles')
              .values({ ...values, is_anime: input.isAnime, format: input.format })
              .returning('id')
              .executeTakeFirstOrThrow()
          ).id;

      await trx
        .insertInto('title_external_ids')
        .values([
          { source: 'tmdb', external_id: input.tmdbId, title_id: titleId },
          ...(input.imdbId
            ? [{ source: 'imdb' as const, external_id: input.imdbId, title_id: titleId }]
            : []),
        ])
        // Se o id já pertence a outro título, mantém o vínculo existente (possível duplicata).
        .onConflict((oc) => oc.columns(['source', 'external_id']).doNothing())
        .execute();

      await this.replaceLocalizations(trx, titleId, input.localizations);
      await this.replaceGenres(trx, titleId, input.genres);
      await this.replaceCredits(trx, titleId, input.credits);
      await this.syncTmdbOffers(trx, titleId, input.offers);
      if (input.kind === 'series') await this.replaceSeasons(trx, titleId, input.seasons);
      await this.replaceCompanies(trx, titleId, input.companies);
      await this.replaceCountriesAndLanguages(trx, titleId, input);
      await this.replaceVideos(trx, titleId, input.videos);

      await this.outbox.publish(trx, SEARCH_INDEX_EVENT, { titleId });
      return { titleId, created: !existing };
    });
  }

  /** Liga um item do Internet Archive a um título existente: grava o id externo e a oferta gratuita. */
  async linkArchiveItem(titleId: string, item: ArchiveItem, db: DbExecutor = this.db) {
    const metadata = JSON.stringify({
      title: item.title,
      year: item.year,
      licenseUrl: item.licenseUrl,
      runtimeMinutes: item.runtimeMinutes,
    });
    await db
      .insertInto('title_external_ids')
      .values({
        source: 'internet_archive',
        external_id: item.identifier,
        title_id: titleId,
        metadata,
      })
      .onConflict((oc) => oc.columns(['source', 'external_id']).doUpdateSet({ metadata }))
      .execute();
    await db
      .insertInto('title_offers')
      .values({
        title_id: titleId,
        provider_id: 'internet-archive',
        region: this.sources.region,
        type: 'free',
        link: this.sources.archive.detailsUrl(item.identifier),
        source: 'internet_archive',
        external_ref: item.identifier,
      })
      .onConflict((oc) =>
        oc.columns(['title_id', 'provider_id', 'region', 'type', 'external_ref']).doUpdateSet({
          updated_at: new Date(),
          checked_at: new Date(),
          link: (eb) => eb.ref('excluded.link'),
        }),
      )
      .execute();
    await this.outbox.publish(db, SEARCH_INDEX_EVENT, { titleId });
  }

  /** Cria um título apenas com os dados do Internet Archive (decisão de um revisor). */
  async createFromArchive(item: ArchiveItem, db: DbExecutor): Promise<string> {
    const { id } = await db
      .insertInto('titles')
      .values({
        kind: 'movie',
        original_title: item.title.slice(0, 500),
        normalized_title: normalizeTitle(item.title),
        release_year: item.year,
        runtime_minutes: item.runtimeMinutes,
        poster_ref: `ia:${item.identifier}`,
        last_synced_at: new Date(),
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    const portuguese = /^(por|pt|portuguese|português)/i.test(item.language ?? '');
    await db
      .insertInto('title_localizations')
      .values({
        title_id: id,
        locale: portuguese ? 'pt-BR' : 'en-US',
        title: item.title.slice(0, 500),
        normalized_title: normalizeTitle(item.title),
        overview: item.description?.slice(0, 5000) ?? null,
        tagline: null,
      })
      .execute();
    await this.linkArchiveItem(id, item, db);
    return id;
  }

  async findByExternalIds(
    db: DbExecutor,
    ids: readonly (readonly ['tmdb' | 'imdb' | 'wikidata' | 'internet_archive', string])[],
  ): Promise<string | null> {
    for (const [source, externalId] of ids) {
      const row = await db
        .selectFrom('title_external_ids')
        .select('title_id')
        .where('source', '=', source)
        .where('external_id', '=', externalId)
        .executeTakeFirst();
      if (row) return row.title_id;
    }
    return null;
  }

  /** Cria ou atualiza a coleção do TMDB e devolve o id local. */
  private async upsertCollection(trx: DbExecutor, collection: ImportedCollection): Promise<string> {
    const { id } = await trx
      .insertInto('collections')
      .values({
        tmdb_id: collection.tmdbId,
        poster_ref: collection.posterRef,
        backdrop_ref: collection.backdropRef,
      })
      .onConflict((oc) =>
        oc.column('tmdb_id').doUpdateSet((eb) => ({
          poster_ref: eb.fn.coalesce('excluded.poster_ref', 'collections.poster_ref'),
          backdrop_ref: eb.fn.coalesce('excluded.backdrop_ref', 'collections.backdrop_ref'),
        })),
      )
      .returning('id')
      .executeTakeFirstOrThrow();
    for (const l of collection.localizations) {
      await trx
        .insertInto('collection_localizations')
        .values({ collection_id: id, locale: l.locale, name: l.name, overview: l.overview })
        .onConflict((oc) =>
          oc.columns(['collection_id', 'locale']).doUpdateSet((eb) => ({
            name: eb.ref('excluded.name'),
            // Sem sinopse nesta resposta (coleção vinda só do resumo do filme): mantém a anterior.
            overview: eb.fn.coalesce('excluded.overview', 'collection_localizations.overview'),
          })),
        )
        .execute();
    }
    return id;
  }

  /** Produtoras do TMDB. Estúdios de animação (do AniList, ADR 0035) não são tocados. */
  private async replaceCompanies(
    trx: DbExecutor,
    titleId: string,
    companies: ImportedTitle['companies'],
  ) {
    await trx
      .deleteFrom('title_companies')
      .where('title_id', '=', titleId)
      .where('role', '=', 'production')
      .execute();
    const unique = [...new Map(companies.map((c) => [c.tmdbId, c])).values()];
    if (!unique.length) return;
    const rows = await trx
      .insertInto('companies')
      .values(
        unique.map((c) => ({
          tmdb_id: c.tmdbId,
          name: c.name,
          logo_ref: c.logoRef,
          origin_country: c.originCountry,
        })),
      )
      .onConflict((oc) =>
        oc.column('tmdb_id').doUpdateSet((eb) => ({
          name: eb.ref('excluded.name'),
          logo_ref: eb.ref('excluded.logo_ref'),
          origin_country: eb.ref('excluded.origin_country'),
        })),
      )
      .returning(['id', 'tmdb_id'])
      .execute();
    const companyId = new Map(rows.map((r) => [r.tmdb_id, r.id]));
    await trx
      .insertInto('title_companies')
      .values(
        unique.map((c, index) => ({
          title_id: titleId,
          company_id: companyId.get(c.tmdbId)!,
          role: 'production' as const,
          sort_order: index,
        })),
      )
      .execute();
  }

  private async replaceCountriesAndLanguages(
    trx: DbExecutor,
    titleId: string,
    input: Pick<ImportedTitle, 'countries' | 'languages'>,
  ) {
    await trx.deleteFrom('title_countries').where('title_id', '=', titleId).execute();
    await trx.deleteFrom('title_languages').where('title_id', '=', titleId).execute();
    const countries = [
      ...new Map(input.countries.map((c) => [`${c.country}:${c.role}`, c])).values(),
    ];
    if (countries.length) {
      await trx
        .insertInto('title_countries')
        .values(countries.map((c) => ({ title_id: titleId, country: c.country, role: c.role })))
        .execute();
    }
    const languages = [...new Set(input.languages)];
    if (languages.length) {
      await trx
        .insertInto('title_languages')
        .values(languages.map((language) => ({ title_id: titleId, language })))
        .execute();
    }
  }

  private async replaceVideos(trx: DbExecutor, titleId: string, videos: ImportedTitle['videos']) {
    await trx.deleteFrom('title_videos').where('title_id', '=', titleId).execute();
    const unique = [...new Map(videos.map((v) => [`${v.site}:${v.key}`, v])).values()];
    if (!unique.length) return;
    await trx
      .insertInto('title_videos')
      .values(
        unique.map((v, index) => ({
          title_id: titleId,
          site: v.site,
          video_key: v.key,
          type: v.type,
          name: v.name,
          language: v.language,
          published_at: v.publishedAt ? new Date(v.publishedAt) : null,
          sort_order: index,
        })),
      )
      .execute();
  }

  private async replaceLocalizations(
    trx: DbExecutor,
    titleId: string,
    localizations: ImportedTitle['localizations'],
  ) {
    await trx.deleteFrom('title_localizations').where('title_id', '=', titleId).execute();
    const rows = new Map(localizations.map((l) => [l.locale, l]));
    if (!rows.size) return;
    await trx
      .insertInto('title_localizations')
      .values(
        [...rows.values()].map((l) => ({
          title_id: titleId,
          locale: l.locale,
          title: l.title.slice(0, 500),
          normalized_title: normalizeTitle(l.title),
          overview: l.overview?.slice(0, 5000) ?? null,
          tagline: l.tagline?.slice(0, 500) ?? null,
        })),
      )
      .execute();
  }

  private async replaceGenres(trx: DbExecutor, titleId: string, genres: ImportedTitle['genres']) {
    await trx.deleteFrom('title_genres').where('title_id', '=', titleId).execute();
    if (!genres.length) return;
    await trx
      .insertInto('genres')
      .values(genres.map((g) => ({ id: g.id, name: g.name })))
      .onConflict((oc) => oc.column('id').doNothing())
      .execute();
    await trx
      .insertInto('title_genres')
      .values(
        [...new Set(genres.map((g) => g.id))].map((id) => ({ title_id: titleId, genre_id: id })),
      )
      .execute();
  }

  private async replaceCredits(
    trx: DbExecutor,
    titleId: string,
    credits: ImportedTitle['credits'],
  ) {
    await trx.deleteFrom('title_credits').where('title_id', '=', titleId).execute();
    if (!credits.length) return;
    const people = new Map(credits.map((c) => [c.person.tmdbId, c.person]));
    const rows = await trx
      .insertInto('people')
      .values(
        [...people.values()].map((p) => ({
          tmdb_id: p.tmdbId,
          name: p.name.slice(0, 300),
          known_for_department: p.department,
          profile_ref: p.profileRef,
        })),
      )
      .onConflict((oc) =>
        oc.column('tmdb_id').doUpdateSet((eb) => ({
          name: eb.ref('excluded.name'),
          known_for_department: eb.ref('excluded.known_for_department'),
          profile_ref: eb.ref('excluded.profile_ref'),
        })),
      )
      .returning(['id', 'tmdb_id'])
      .execute();
    const personId = new Map(rows.map((r) => [r.tmdb_id, r.id]));
    await trx
      .insertInto('title_credits')
      .values(
        credits.map((c) => ({
          title_id: titleId,
          person_id: personId.get(c.person.tmdbId)!,
          kind: c.kind,
          character: c.character?.slice(0, 500) ?? null,
          job: c.job,
          sort_order: c.order,
        })),
      )
      .execute();
  }

  /**
   * Compara as ofertas do TMDB com as gravadas (ADR 0038): oferta nova ou que voltou fica
   * disponível, oferta que sumiu fica indisponível (não é apagada) e cada entrada ou saída vai para
   * o histórico. Marca o título como verificado agora. Devolve se algo mudou.
   */
  async syncTmdbOffers(
    trx: DbExecutor,
    titleId: string,
    offers: ImportedTitle['offers'],
  ): Promise<boolean> {
    const region = this.sources.region;
    const now = new Date();
    const providers = new Map(offers.map((o) => [o.provider.id, o.provider]));
    if (providers.size) {
      await trx
        .insertInto('watch_providers')
        .values(
          [...providers.values()].map((p) => ({
            id: p.id,
            name: p.name,
            logo_ref: p.logoRef,
            display_priority: p.displayPriority,
          })),
        )
        .onConflict((oc) =>
          oc.column('id').doUpdateSet((eb) => ({
            name: eb.ref('excluded.name'),
            logo_ref: eb.ref('excluded.logo_ref'),
          })),
        )
        .execute();
    }
    const incoming = new Map(offers.map((o) => [`${o.provider.id}:${o.type}`, o]));
    const current = await trx
      .selectFrom('title_offers')
      .select(['provider_id', 'type', 'status'])
      .where('title_id', '=', titleId)
      .where('region', '=', region)
      .where('source', '=', 'tmdb')
      .execute();
    const currentByKey = new Map(current.map((o) => [`${o.provider_id}:${o.type}`, o]));
    const history: { provider_id: string; type: OfferType; change: 'added' | 'removed' }[] = [];

    for (const [key, offer] of incoming) {
      const existing = currentByKey.get(key);
      const came = !existing || existing.status === 'unavailable';
      if (came) history.push({ provider_id: offer.provider.id, type: offer.type, change: 'added' });
      await trx
        .insertInto('title_offers')
        .values({
          title_id: titleId,
          provider_id: offer.provider.id,
          region,
          type: offer.type,
          link: offer.link,
          source: 'tmdb',
          status: 'available',
          checked_at: now,
          status_changed_at: now,
          updated_at: now,
        })
        .onConflict((oc) =>
          oc.columns(['title_id', 'provider_id', 'region', 'type', 'external_ref']).doUpdateSet({
            link: offer.link,
            status: 'available',
            checked_at: now,
            updated_at: now,
            ...(came ? { status_changed_at: now } : {}),
          }),
        )
        .execute();
    }
    const gone = current.filter((o) => !incoming.has(`${o.provider_id}:${o.type}`));
    for (const o of gone.filter((o) => o.status === 'available')) {
      history.push({ provider_id: o.provider_id, type: o.type, change: 'removed' });
    }
    if (gone.length) {
      await trx
        .updateTable('title_offers')
        .set((eb) => ({
          checked_at: now,
          status_changed_at: eb
            .case()
            .when('status', '=', 'available')
            .then(now)
            .else(eb.ref('status_changed_at'))
            .end(),
          status: 'unavailable',
        }))
        .where('title_id', '=', titleId)
        .where('region', '=', region)
        .where('source', '=', 'tmdb')
        .where((eb) =>
          eb.or(
            gone.map((o) =>
              eb.and([eb('provider_id', '=', o.provider_id), eb('type', '=', o.type)]),
            ),
          ),
        )
        .execute();
    }
    if (history.length) {
      await trx
        .insertInto('title_offer_history')
        .values(history.map((h) => ({ ...h, title_id: titleId, region, at: now })))
        .execute();
    }
    await trx
      .updateTable('titles')
      .set({ offers_checked_at: now })
      .where('id', '=', titleId)
      .execute();
    return history.length > 0;
  }

  private async replaceSeasons(
    trx: DbExecutor,
    titleId: string,
    seasons: ImportedTitle['seasons'],
  ) {
    const numbers = seasons.map((s) => s.number);
    await trx
      .deleteFrom('seasons')
      .where('title_id', '=', titleId)
      .$if(numbers.length > 0, (qb) => qb.where('season_number', 'not in', numbers))
      .execute();
    for (const season of seasons) {
      const { id: seasonId } = await trx
        .insertInto('seasons')
        .values({
          title_id: titleId,
          season_number: season.number,
          name: season.name,
          overview: season.overview?.slice(0, 5000) ?? null,
          air_date: season.airDate,
          episode_count: season.episodeCount,
          poster_ref: season.posterRef,
        })
        .onConflict((oc) =>
          oc.columns(['title_id', 'season_number']).doUpdateSet((eb) => ({
            name: eb.ref('excluded.name'),
            overview: eb.ref('excluded.overview'),
            air_date: eb.ref('excluded.air_date'),
            episode_count: eb.ref('excluded.episode_count'),
            poster_ref: eb.ref('excluded.poster_ref'),
          })),
        )
        .returning('id')
        .executeTakeFirstOrThrow();
      // Atualiza no lugar (ids estáveis) e remove só os episódios que a fonte não lista mais.
      const episodeNumbers = season.episodes.map((e) => e.number);
      await trx
        .deleteFrom('episodes')
        .where('season_id', '=', seasonId)
        .$if(episodeNumbers.length > 0, (qb) =>
          qb.where('episode_number', 'not in', episodeNumbers),
        )
        .execute();
      if (season.episodes.length) {
        await trx
          .insertInto('episodes')
          .values(
            season.episodes.map((e) => ({
              season_id: seasonId,
              episode_number: e.number,
              name: e.name,
              overview: e.overview?.slice(0, 5000) ?? null,
              air_date: e.airDate,
              runtime_minutes: e.runtimeMinutes,
              still_ref: e.stillRef,
            })),
          )
          .onConflict((oc) =>
            oc.columns(['season_id', 'episode_number']).doUpdateSet((eb) => ({
              name: eb.ref('excluded.name'),
              overview: eb.ref('excluded.overview'),
              air_date: eb.ref('excluded.air_date'),
              runtime_minutes: eb.ref('excluded.runtime_minutes'),
              still_ref: eb.ref('excluded.still_ref'),
            })),
          )
          .execute();
      }
    }
  }
}

/** Similaridade por trigramas no banco, para achar candidatos locais de correspondência. */
export async function findLocalCandidates(
  db: DbExecutor,
  title: string,
  year: number | null,
  limit = 5,
) {
  const normalized = normalizeTitle(title);
  if (!normalized) return [];
  return db
    .selectFrom('titles as t')
    .select(['t.id', 't.original_title', 't.release_year'])
    .select((eb) =>
      eb
        .selectFrom('title_localizations as l')
        .select(sql<string>`string_agg(l.title, '|')`.as('titles'))
        .whereRef('l.title_id', '=', 't.id')
        .as('localized'),
    )
    .where('t.kind', '=', 'movie')
    .where((eb) =>
      eb.or([
        sql<boolean>`t.normalized_title % ${normalized}`,
        eb.exists(
          eb
            .selectFrom('title_localizations as l2')
            .select('l2.title_id')
            .whereRef('l2.title_id', '=', 't.id')
            .where(sql<boolean>`l2.normalized_title % ${normalized}`),
        ),
      ]),
    )
    .$if(year !== null, (qb) =>
      qb
        .where((eb) =>
          eb.or([eb('t.release_year', 'is', null), eb('t.release_year', '>=', year! - 1)]),
        )
        .where((eb) =>
          eb.or([eb('t.release_year', 'is', null), eb('t.release_year', '<=', year! + 1)]),
        ),
    )
    .orderBy(sql`similarity(t.normalized_title, ${normalized})`, 'desc')
    .limit(limit)
    .execute();
}
