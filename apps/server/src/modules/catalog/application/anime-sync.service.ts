import { Inject, Injectable, Logger } from '@nestjs/common';
import { sql } from 'kysely';
import { KYSELY, type Db, type DbExecutor } from '../../../platform/database/database.js';
import type {
  AnimeLinkMethod,
  CharacterRole,
  TitleKind,
  VoiceLanguage,
} from '../../../platform/database/schema.js';
import { JobsService } from '../../../platform/jobs/jobs.service.js';
import type { JobHandler } from '../../../platform/jobs/job.runner.js';
import type { RecurringJob } from '../../../platform/jobs/job.scheduler.js';
import { OutboxService } from '../../../platform/outbox/outbox.service.js';
import {
  alternativeTitles,
  animeMatchScore,
  bestMatch,
  catalogFormat,
  catalogRelation,
  DEMOGRAPHICS,
  isCompatible,
  isPreferred,
  SEASON_FORMATS,
  seasonFor,
} from '../domain/anime.js';
import { AUTO_MATCH_THRESHOLD, normalizeTitle, REVIEW_THRESHOLD } from '../domain/normalize.js';
import { slugify, toStored } from '../domain/relations.js';
import { mediaNames, type AnilistMedia } from '../sources/anilist.client.js';
import { parseTmdbExternalId } from '../sources/tmdb.client.js';
import { CatalogSources } from './catalog-sources.js';
import { ANIME_JOBS } from './anime-jobs.js';
import { CatalogSyncService } from './catalog-sync.service.js';
import { SEARCH_INDEX_EVENT } from './title-importer.service.js';

/** Títulos novos verificados por execução (cada um gasta de 1 a 3 requisições). */
const PENDING_BATCH = 25;
/** Títulos ligados atualizados por execução. */
const REFRESH_BATCH = 30;
/** Sem correspondência: nova tentativa depois de 30 dias. */
const RECHECK_DAYS = 30;
/** Dados do AniList atualizados a cada 7 dias. */
const REFRESH_DAYS = 7;
/** Limite da cadeia de continuações seguida para as temporadas de uma série. */
const MAX_SEQUEL_HOPS = 12;
/** Vozes guardadas por título. */
const MAX_VOICES = 60;

export type AnimeOutcome = 'linked' | 'updated' | 'review' | 'unmatched' | 'conflict' | 'skipped';

interface TitleInfo {
  id: string;
  kind: TitleKind;
  isAnime: boolean;
  originalTitle: string;
  year: number | null;
  endDate: string | null;
  seriesStatus: string | null;
  attributesCurated: boolean;
  tagsCurated: boolean;
  tmdbId: number | null;
  names: string[];
  seasons: { number: number; airDate: string | null }[];
}

/** Identificador de uma sugestão de correspondência do AniList (uma por obra e título). */
export const anilistCandidateId = (anilistId: number, titleId: string) => `${anilistId}@${titleId}`;
export const parseAnilistCandidateId = (externalId: string) => {
  const match = externalId.match(/^(\d+)@([0-9a-f-]{36})$/);
  return match ? { anilistId: Number(match[1]), titleId: match[2]! } : null;
};

const ROLE_ORDER: Record<CharacterRole, number> = { main: 0, supporting: 1, background: 2 };

/**
 * Animes com o AniList (Fase 12, ADR 0037): liga títulos do catálogo a obras do AniList e traz
 * temporada, nomes alternativos, estúdios, vozes, demografia, temas e relações.
 *
 * Ordem de força de uma ligação: painel > Wikidata > busca > continuação (temporadas). O que o
 * painel decidiu (anime e formato, tags, relações removidas) o AniList não muda.
 */
@Injectable()
export class AnimeSyncService {
  private readonly logger = new Logger(AnimeSyncService.name);

  constructor(
    @Inject(KYSELY) private readonly db: Db,
    private readonly sources: CatalogSources,
    private readonly sync: CatalogSyncService,
    private readonly jobs: JobsService,
    private readonly outbox: OutboxService,
  ) {}

  get enabled(): boolean {
    return this.sources.anilistEnabled;
  }

  // ---------- Tarefas ----------

  handlers(): JobHandler[] {
    return [
      {
        type: ANIME_JOBS.enrich,
        leaseSeconds: 1800,
        handle: (p) =>
          this.sync.withRun(
            'anilist',
            typeof p.triggeredBy === 'string' ? p.triggeredBy : null,
            (s) => this.enrichBatch(s),
          ),
      },
      {
        type: ANIME_JOBS.title,
        leaseSeconds: 300,
        handle: async (p) => {
          if (this.enabled) await this.processTitle(String(p.titleId));
        },
      },
    ];
  }

  recurring(): RecurringJob[] {
    return [{ type: ANIME_JOBS.enrich, intervalMinutes: 6 * 60, enabled: () => this.enabled }];
  }

  async enrichBatch(stats: Record<string, number>) {
    if (!this.enabled) {
      stats.disabled = 1;
      return;
    }
    const pending = await this.db
      .selectFrom('titles as t')
      .select('t.id')
      .where('t.is_anime', '=', true)
      .where((eb) =>
        eb.or([
          eb('t.anilist_checked_at', 'is', null),
          eb.and([
            eb(
              't.anilist_checked_at',
              '<',
              sql<Date>`now() - make_interval(days => ${RECHECK_DAYS})`,
            ),
            eb.not(
              eb.exists(
                eb
                  .selectFrom('anime_media as m')
                  .select('m.anilist_id')
                  .whereRef('m.title_id', '=', 't.id'),
              ),
            ),
          ]),
        ]),
      )
      .orderBy('t.popularity', 'desc')
      .limit(PENDING_BATCH)
      .execute();
    for (const { id } of pending) {
      const outcome = await this.processTitle(id);
      stats[outcome] = (stats[outcome] ?? 0) + 1;
    }

    const stale = await this.db
      .selectFrom('anime_media')
      .select('title_id')
      .groupBy('title_id')
      .having(
        sql<boolean>`min(coalesce(fetched_at, '-infinity'::timestamptz)) < now() - make_interval(days => ${REFRESH_DAYS})`,
      )
      .limit(REFRESH_BATCH)
      .execute();
    for (const { title_id } of stale) {
      await this.refreshTitle(title_id);
      stats.refreshed = (stats.refreshed ?? 0) + 1;
    }
  }

  /** Enfileira a ligação de um título (ex.: anime recém-importado do TMDB). */
  async enqueueTitle(titleId: string, db: DbExecutor = this.db) {
    const day = new Date().toISOString().slice(0, 10);
    return this.jobs.enqueue(
      ANIME_JOBS.title,
      { titleId },
      { dedupeKey: `${ANIME_JOBS.title}:${titleId}@${day}` },
      db,
    );
  }

  // ---------- Ligação ----------

  /**
   * Liga um título ao AniList (ou atualiza, se já estiver ligado). Primeiro pelo Wikidata (ids do
   * AniList ou do MyAnimeList); sem eles, pela busca no AniList com nota de confiança.
   */
  async processTitle(titleId: string): Promise<AnimeOutcome> {
    const title = await this.loadTitle(titleId);
    if (!title) return 'skipped';
    const linked = await this.db
      .selectFrom('anime_media')
      .select('anilist_id')
      .where('title_id', '=', titleId)
      .execute();
    if (linked.length) {
      await this.refreshTitle(titleId);
      return 'updated';
    }
    if (!title.isAnime) return 'skipped';
    const rejected = await this.rejectedFor(titleId);

    // 1. Wikidata: TMDB → AniList / MyAnimeList / Kitsu.
    let kitsuId: number | null = null;
    if (title.tmdbId !== null) {
      let entry;
      try {
        entry = (await this.sources.wikidata.byTmdbIds(title.kind, [title.tmdbId])).get(
          String(title.tmdbId),
        );
      } catch (error) {
        // Wikidata fora do ar não impede a busca no AniList.
        this.logger.warn(
          `Wikidata indisponível: ${error instanceof Error ? error.message : error}`,
        );
      }
      if (entry) {
        kitsuId = entry.kitsuIds[0] ?? null;
        const medias = entry.anilistIds.length
          ? await this.sources.anilist.byIds({ anilist: entry.anilistIds })
          : entry.malIds.length
            ? await this.sources.anilist.byIds({ mal: entry.malIds })
            : [];
        const main = this.pickMain(title.kind, medias, rejected);
        if (main) return this.linkFound(title, main, 'wikidata', null, kitsuId);
      }
    }

    // 2. Busca pelo nome original e, sem resultado bom, pelo nome traduzido.
    const scored = new Map<number, { media: AnilistMedia; score: number }>();
    const queries = [title.originalTitle, ...title.names.filter((n) => n !== title.originalTitle)];
    for (const [i, query] of queries.slice(0, 2).entries()) {
      if (i > 0 && [...scored.values()].some((s) => s.score >= REVIEW_THRESHOLD)) break;
      for (const media of await this.sources.anilist.search(query)) {
        if (media.isAdult || rejected.has(media.id)) continue;
        const score = animeMatchScore(
          { kind: title.kind, names: title.names, year: title.year },
          { id: media.id, format: media.format, names: mediaNames(media), year: media.startYear },
        );
        const previous = scored.get(media.id);
        if (!previous || previous.score < score) scored.set(media.id, { media, score });
      }
    }
    const best = bestMatch([...scored.values()].map((s) => ({ id: s.media.id, score: s.score })));
    if (best && best.score >= AUTO_MATCH_THRESHOLD) {
      const [detailed] = await this.sources.anilist.byIds({ anilist: [best.id] });
      if (detailed) return this.linkFound(title, detailed, 'search', best.score, kitsuId);
    }
    const review = [...scored.values()]
      .filter((s) => s.score >= REVIEW_THRESHOLD)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);
    for (const { media, score } of review) {
      await this.suggest(titleId, media, best?.id === media.id ? best.score : score, null);
    }
    await this.markChecked(titleId);
    return review.length ? 'review' : 'unmatched';
  }

  /**
   * Liga uma obra escolhida no painel (ou aceita na revisão). Se a obra estiver em outro título,
   * responde `conflict` sem mudar nada.
   */
  async linkByAdmin(
    titleId: string,
    anilistId: number,
    actorId: string,
    seasonNumber?: number | null,
  ): Promise<'linked' | 'not_found' | { conflictTitleId: string }> {
    const owner = await this.db
      .selectFrom('anime_media')
      .select('title_id')
      .where('anilist_id', '=', anilistId)
      .executeTakeFirst();
    if (owner && owner.title_id !== titleId) return { conflictTitleId: owner.title_id };
    const [media] = await this.sources.anilist.byIds({ anilist: [anilistId] });
    if (!media) return 'not_found';
    const title = (await this.loadTitle(titleId))!;
    const hasMain = await this.db
      .selectFrom('anime_media')
      .select('anilist_id')
      .where('title_id', '=', titleId)
      .where('is_main', '=', true)
      .executeTakeFirst();
    const season =
      seasonNumber !== undefined
        ? seasonNumber
        : title.kind === 'series'
          ? seasonFor({ date: media.startDate, year: media.startYear }, title.seasons)
          : null;
    await this.db.transaction().execute(async (trx) => {
      await this.upsertMedia(trx, titleId, media, {
        method: 'admin',
        isMain: !hasMain || hasMain.anilist_id === media.id,
        season,
        score: null,
        linkedBy: actorId,
      });
      // Quem decide é o painel: o título passa a ser anime (se a curadoria não tiver dito o contrário).
      await trx
        .updateTable('titles')
        .set({ is_anime: true })
        .where('id', '=', titleId)
        .where('attributes_curated', '=', false)
        .execute();
      await trx
        .updateTable('match_candidates')
        .set({
          status: 'accepted',
          resolved_title_id: titleId,
          reviewed_by: actorId,
          reviewed_at: new Date(),
        })
        .where('source', '=', 'anilist')
        .where('external_id', '=', anilistCandidateId(anilistId, titleId))
        .where('status', '=', 'pending')
        .execute();
    });
    const prefetched = new Map([[media.id, media]]);
    if (!hasMain) await this.followSequels(title, media, prefetched);
    await this.refreshTitle(titleId, prefetched);
    return 'linked';
  }

  /**
   * Desliga uma obra. A desligada fica registrada como recusada para este título (a ligação
   * automática não a traz de volta).
   */
  async unlink(titleId: string, anilistId: number, actorId: string): Promise<boolean> {
    const removed = await this.db.transaction().execute(async (trx) => {
      const row = await trx
        .deleteFrom('anime_media')
        .where('title_id', '=', titleId)
        .where('anilist_id', '=', anilistId)
        .returning(['is_main', 'title_romaji', 'title_native', 'format', 'season_year'])
        .executeTakeFirst();
      if (!row) return false;
      if (row.is_main) {
        // A próxima obra (a mais antiga) vira a principal.
        const next = await trx
          .selectFrom('anime_media')
          .select('anilist_id')
          .where('title_id', '=', titleId)
          .orderBy('season_number', 'asc')
          .orderBy('start_date', 'asc')
          .limit(1)
          .executeTakeFirst();
        if (next) {
          await trx
            .updateTable('anime_media')
            .set({ is_main: true })
            .where('anilist_id', '=', next.anilist_id)
            .execute();
        }
      }
      const sourceData = JSON.stringify({
        anilistId,
        titles: { romaji: row.title_romaji, english: null, native: row.title_native },
        format: row.format,
        year: row.season_year,
      });
      await trx
        .insertInto('match_candidates')
        .values({
          source: 'anilist',
          external_id: anilistCandidateId(anilistId, titleId),
          source_data: sourceData,
          suggested_title_id: titleId,
          score: null,
          status: 'rejected',
          reviewed_by: actorId,
          reviewed_at: new Date(),
        })
        .onConflict((oc) =>
          oc.columns(['source', 'external_id']).doUpdateSet({
            status: 'rejected',
            reviewed_by: actorId,
            reviewed_at: new Date(),
          }),
        )
        .execute();
      return true;
    });
    if (removed) await this.refreshTitle(titleId);
    return removed;
  }

  // ---------- Atualização dos dados ----------

  /**
   * Busca no AniList os dados de todas as obras do título e regrava o que vem delas: temporada,
   * nomes, ids externos, estúdios, vozes, tags (se a curadoria não fixou) e relações.
   */
  async refreshTitle(
    titleId: string,
    prefetched: Map<number, AnilistMedia> = new Map(),
    kitsuId: number | null = null,
  ): Promise<void> {
    const title = await this.loadTitle(titleId);
    if (!title) return;
    const rows = await this.db
      .selectFrom('anime_media')
      .selectAll()
      .where('title_id', '=', titleId)
      .execute();
    if (!rows.length) {
      await this.clearDerived(title);
      return;
    }
    const missing = rows.map((r) => r.anilist_id).filter((id) => !prefetched.has(id));
    const byId = new Map(prefetched);
    if (missing.length) {
      for (const media of await this.sources.anilist.byIds({ anilist: missing })) {
        byId.set(media.id, media);
      }
    }
    // Principal primeiro, depois por temporada e data.
    const ordered = [...rows].sort(
      (a, b) =>
        Number(b.is_main) - Number(a.is_main) ||
        (a.season_number ?? 999) - (b.season_number ?? 999) ||
        (a.start_date ?? '9999').localeCompare(b.start_date ?? '9999'),
    );
    const medias = ordered.map((r) => byId.get(r.anilist_id)).filter((m): m is AnilistMedia => !!m);
    const main = byId.get(ordered[0]!.anilist_id) ?? null;
    // AniList fora do ar ou obra principal removida de lá: nada muda (os dados atuais ficam).
    if (!main) {
      this.logger.warn(
        `Obra principal ${ordered[0]!.anilist_id} não veio do AniList; título ${titleId} mantido.`,
      );
      return;
    }

    await this.db.transaction().execute(async (trx) => {
      for (const row of rows) {
        const media = byId.get(row.anilist_id);
        // Obra que sumiu do AniList: a ligação fica, sem atualização.
        if (!media) continue;
        const season =
          title.kind !== 'series'
            ? null
            : row.link_method === 'admin'
              ? row.season_number
              : (seasonFor({ date: media.startDate, year: media.startYear }, title.seasons) ??
                row.season_number);
        await this.upsertMedia(trx, titleId, media, {
          method: row.link_method,
          isMain: row.is_main,
          season,
          score: row.score,
          linkedBy: row.linked_by,
        });
      }

      const known = [title.originalTitle, ...title.names];
      await trx
        .updateTable('titles')
        .set({
          anime_season: main.season && main.seasonYear ? main.season : null,
          anime_season_year: main.season && main.seasonYear ? main.seasonYear : null,
          alternative_titles: alternativeTitles(known, medias.flatMap(mediaNames)),
          anilist_checked_at: new Date(),
        })
        .where('id', '=', titleId)
        .execute();
      if (!title.attributesCurated) {
        const format = catalogFormat(title.kind, main.format, main.durationMinutes);
        await trx
          .updateTable('titles')
          .set((eb) => ({ is_anime: true, format: format ?? eb.ref('format') }))
          .where('id', '=', titleId)
          .execute();
      }

      await this.replaceExternalIds(trx, titleId, main, kitsuId);
      await this.replaceStudios(trx, titleId, medias);
      await this.replaceVoices(trx, titleId, medias);
      if (!title.tagsCurated) await this.replaceTags(trx, titleId, medias);
      await this.syncRelations(trx, titleId);
      await this.outbox.publish(trx, SEARCH_INDEX_EVENT, { titleId });
    });
  }

  // ---------- Partes internas ----------

  private async linkFound(
    title: TitleInfo,
    media: AnilistMedia,
    method: Exclude<AnimeLinkMethod, 'admin'>,
    score: number | null,
    kitsuId: number | null,
  ): Promise<AnimeOutcome> {
    const owner = await this.db
      .selectFrom('anime_media')
      .select(['title_id', 'link_method'])
      .where('anilist_id', '=', media.id)
      .executeTakeFirst();
    if (owner && owner.title_id !== title.id) {
      if (
        owner.link_method === 'sequel' ||
        (owner.link_method === 'search' && method === 'wikidata')
      ) {
        // Ligação mais fraca em outro título: a obra muda de título.
        await this.db.deleteFrom('anime_media').where('anilist_id', '=', media.id).execute();
        await this.refreshTitle(owner.title_id);
      } else {
        // Dois títulos para a mesma obra: possível duplicata, vai para a revisão.
        await this.suggest(title.id, media, score, owner.title_id);
        await this.markChecked(title.id);
        return 'conflict';
      }
    }
    const season =
      title.kind === 'series'
        ? seasonFor({ date: media.startDate, year: media.startYear }, title.seasons)
        : null;
    await this.db.transaction().execute(async (trx) => {
      await this.upsertMedia(trx, title.id, media, {
        method,
        isMain: true,
        season,
        score,
        linkedBy: null,
      });
      await trx
        .deleteFrom('match_candidates')
        .where('source', '=', 'anilist')
        .where('suggested_title_id', '=', title.id)
        .where('status', '=', 'pending')
        .execute();
    });
    const prefetched = new Map([[media.id, media]]);
    await this.followSequels(title, media, prefetched);
    await this.refreshTitle(title.id, prefetched, kitsuId);
    return 'linked';
  }

  /**
   * Série com mais de uma temporada no TMDB: segue as continuações (TV, TV curta e ONA) e liga cada
   * uma à temporada correspondente. Para depois do fim da série no TMDB, em obra já ligada a outro
   * título e em obra recusada.
   */
  private async followSequels(
    title: TitleInfo,
    main: AnilistMedia,
    prefetched: Map<number, AnilistMedia>,
  ): Promise<void> {
    if (title.kind !== 'series' || title.seasons.filter((s) => s.number >= 1).length < 2) return;
    const rejected = await this.rejectedFor(title.id);
    const ended = title.seriesStatus === 'Ended' || title.seriesStatus === 'Canceled';
    const limit =
      ended && title.endDate
        ? new Date(Date.parse(title.endDate) + 30 * 86_400_000).toISOString().slice(0, 10)
        : null;
    let frontier = [main];
    const seen = new Set([main.id]);
    for (let hop = 0; hop < MAX_SEQUEL_HOPS && frontier.length; hop++) {
      const next = frontier
        .flatMap((m) => m.related)
        .filter((r) => r.relation === 'SEQUEL' && SEASON_FORMATS.includes(r.format))
        .map((r) => r.id)
        .filter((id) => !seen.has(id) && !rejected.has(id));
      if (!next.length) break;
      next.forEach((id) => seen.add(id));
      const taken = new Set(
        (
          await this.db
            .selectFrom('anime_media')
            .select('anilist_id')
            .where('anilist_id', 'in', next)
            .execute()
        ).map((r) => r.anilist_id),
      );
      const fetched = await this.sources.anilist.byIds({
        anilist: next.filter((id) => !taken.has(id)),
      });
      frontier = [];
      for (const media of fetched) {
        if (limit && media.startDate && media.startDate > limit) continue;
        const season = seasonFor({ date: media.startDate, year: media.startYear }, title.seasons);
        if (season === null) continue;
        await this.upsertMedia(this.db, title.id, media, {
          method: 'sequel',
          isMain: false,
          season,
          score: null,
          linkedBy: null,
        });
        prefetched.set(media.id, media);
        frontier.push(media);
      }
    }
  }

  private pickMain(kind: TitleKind, medias: AnilistMedia[], rejected: Set<number>) {
    return (
      medias
        .filter((m) => !m.isAdult && !rejected.has(m.id) && isCompatible(kind, m.format))
        .sort(
          (a, b) =>
            Number(isPreferred(kind, b.format)) - Number(isPreferred(kind, a.format)) ||
            (a.startDate ?? `${a.startYear ?? 9999}`).localeCompare(
              b.startDate ?? `${b.startYear ?? 9999}`,
            ),
        )[0] ?? null
    );
  }

  private async upsertMedia(
    db: DbExecutor,
    titleId: string,
    media: AnilistMedia,
    link: {
      method: AnimeLinkMethod;
      isMain: boolean;
      season: number | null;
      score: number | null;
      linkedBy: string | null;
    },
  ) {
    if (link.isMain) {
      await db
        .updateTable('anime_media')
        .set({ is_main: false })
        .where('title_id', '=', titleId)
        .where('anilist_id', '<>', media.id)
        .where('is_main', '=', true)
        .execute();
    }
    const values = {
      title_id: titleId,
      season_number: link.season,
      is_main: link.isMain,
      mal_id: media.malId,
      format: media.format,
      status: media.status,
      season: media.season,
      season_year: media.seasonYear,
      start_date: media.startDate,
      episodes: media.episodes !== null ? Math.min(media.episodes, 5000) : null,
      title_romaji: media.titles.romaji,
      title_english: media.titles.english,
      title_native: media.titles.native,
      link_method: link.method,
      score: link.score,
      linked_by: link.linkedBy,
      fetched_at: new Date(),
    };
    await db
      .insertInto('anime_media')
      .values({ anilist_id: media.id, ...values })
      .onConflict((oc) => oc.column('anilist_id').doUpdateSet(values))
      .execute();
    await db.deleteFrom('anime_media_relations').where('anilist_id', '=', media.id).execute();
    if (media.related.length) {
      await db
        .insertInto('anime_media_relations')
        .values(
          media.related.map((r) => ({
            anilist_id: media.id,
            related_anilist_id: r.id,
            relation: r.relation,
            related_format: r.format,
            related_title: r.title,
            related_year: r.year,
          })),
        )
        .onConflict((oc) => oc.columns(['anilist_id', 'related_anilist_id']).doNothing())
        .execute();
    }
  }

  private async suggest(
    titleId: string,
    media: AnilistMedia,
    score: number | null,
    conflictTitleId: string | null,
  ) {
    const sourceData = JSON.stringify({
      anilistId: media.id,
      titles: media.titles,
      format: media.format,
      year: media.startYear,
      season: media.season,
      seasonYear: media.seasonYear,
      episodes: media.episodes,
      conflictTitleId,
    });
    await this.db
      .insertInto('match_candidates')
      .values({
        source: 'anilist',
        external_id: anilistCandidateId(media.id, titleId),
        source_data: sourceData,
        suggested_title_id: titleId,
        score,
      })
      .onConflict((oc) =>
        oc
          .columns(['source', 'external_id'])
          .doUpdateSet({ source_data: sourceData, score })
          // Revisões já decididas ficam como estão.
          .where('match_candidates.status', '=', 'pending'),
      )
      .execute();
  }

  private async rejectedFor(titleId: string): Promise<Set<number>> {
    const rows = await this.db
      .selectFrom('match_candidates')
      .select('external_id')
      .where('source', '=', 'anilist')
      .where('suggested_title_id', '=', titleId)
      .where('status', '=', 'rejected')
      .execute();
    return new Set(
      rows
        .map((r) => parseAnilistCandidateId(r.external_id)?.anilistId)
        .filter((id): id is number => !!id),
    );
  }

  private async markChecked(titleId: string) {
    await this.db
      .updateTable('titles')
      .set({ anilist_checked_at: new Date() })
      .where('id', '=', titleId)
      .execute();
  }

  private async loadTitle(titleId: string): Promise<TitleInfo | null> {
    const t = await this.db
      .selectFrom('titles')
      .select([
        'id',
        'kind',
        'is_anime',
        'original_title',
        'release_year',
        'end_date',
        'series_status',
        'attributes_curated',
        'tags_curated',
      ])
      .where('id', '=', titleId)
      .executeTakeFirst();
    if (!t) return null;
    const [tmdb, localizations, seasons] = await Promise.all([
      this.db
        .selectFrom('title_external_ids')
        .select('external_id')
        .where('title_id', '=', titleId)
        .where('source', '=', 'tmdb')
        .executeTakeFirst(),
      this.db
        .selectFrom('title_localizations')
        .select('title')
        .where('title_id', '=', titleId)
        .execute(),
      this.db
        .selectFrom('seasons')
        .select(['season_number', 'air_date'])
        .where('title_id', '=', titleId)
        .execute(),
    ]);
    const names = [
      ...new Set([
        t.original_title,
        ...localizations.map((l) => l.title).filter((n): n is string => !!n),
      ]),
    ];
    return {
      id: t.id,
      kind: t.kind,
      isAnime: t.is_anime,
      originalTitle: t.original_title,
      year: t.release_year,
      endDate: t.end_date,
      seriesStatus: t.series_status,
      attributesCurated: t.attributes_curated,
      tagsCurated: t.tags_curated,
      tmdbId: tmdb ? (parseTmdbExternalId(tmdb.external_id)?.id ?? null) : null,
      names,
      seasons: seasons.map((s) => ({ number: s.season_number, airDate: s.air_date })),
    };
  }

  private async replaceExternalIds(
    trx: DbExecutor,
    titleId: string,
    main: AnilistMedia | null,
    kitsuId: number | null,
  ) {
    const wanted: { source: 'anilist' | 'mal' | 'kitsu'; id: number | null }[] = [
      { source: 'anilist', id: main?.id ?? null },
      { source: 'mal', id: main?.malId ?? null },
    ];
    if (kitsuId) wanted.push({ source: 'kitsu', id: kitsuId });
    for (const { source, id } of wanted) {
      const query = trx
        .deleteFrom('title_external_ids')
        .where('title_id', '=', titleId)
        .where('source', '=', source);
      await (id === null ? query : query.where('external_id', '<>', String(id))).execute();
      if (id === null) continue;
      await trx
        .insertInto('title_external_ids')
        .values({ source, external_id: String(id), title_id: titleId, metadata: '{}' })
        .onConflict((oc) => oc.columns(['source', 'external_id']).doNothing())
        .execute();
    }
  }

  private async replaceStudios(trx: DbExecutor, titleId: string, medias: AnilistMedia[]) {
    const studios = new Map<number, string>();
    for (const media of medias)
      for (const s of media.studios) if (!studios.has(s.id)) studios.set(s.id, s.name);
    await trx
      .deleteFrom('title_companies')
      .where('title_id', '=', titleId)
      .where('role', '=', 'animation_studio')
      .execute();
    let order = 0;
    for (const [anilistId, name] of [...studios].slice(0, 10)) {
      let company = await trx
        .selectFrom('companies')
        .select('id')
        .where('anilist_id', '=', anilistId)
        .executeTakeFirst();
      if (!company) {
        // Mesma empresa já vinda do TMDB (mesmo nome): ganha o id do AniList em vez de duplicar.
        const sameName = await trx
          .selectFrom('companies')
          .select('id')
          .where('anilist_id', 'is', null)
          .where(sql<string>`lower(name)`, '=', name.toLowerCase())
          .executeTakeFirst();
        company = sameName
          ? await trx
              .updateTable('companies')
              .set({ anilist_id: anilistId })
              .where('id', '=', sameName.id)
              .returning('id')
              .executeTakeFirstOrThrow()
          : await trx
              .insertInto('companies')
              .values({ anilist_id: anilistId, name })
              .returning('id')
              .executeTakeFirstOrThrow();
      }
      await trx
        .insertInto('title_companies')
        .values({
          title_id: titleId,
          company_id: company.id,
          role: 'animation_studio',
          sort_order: order++,
        })
        .onConflict((oc) => oc.doNothing())
        .execute();
    }
  }

  private async replaceVoices(trx: DbExecutor, titleId: string, medias: AnilistMedia[]) {
    const entries = new Map<
      string,
      {
        person: { id: number; name: string };
        language: VoiceLanguage;
        character: string;
        native: string | null;
        role: CharacterRole;
        order: number;
      }
    >();
    let order = 0;
    for (const media of medias) {
      for (const c of media.characters) {
        for (const v of c.voices) {
          const key = `${v.language}|${v.person.id}|${normalizeTitle(c.name)}`;
          const existing = entries.get(key);
          if (existing) {
            if (ROLE_ORDER[c.role] < ROLE_ORDER[existing.role]) existing.role = c.role;
            continue;
          }
          entries.set(key, {
            person: v.person,
            language: v.language,
            character: c.name,
            native: c.nativeName,
            role: c.role,
            order: order++,
          });
        }
      }
    }
    const list = [...entries.values()]
      .sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || a.order - b.order)
      .slice(0, MAX_VOICES);

    await trx.deleteFrom('title_voice_credits').where('title_id', '=', titleId).execute();
    if (!list.length) return;

    // Pessoas: pelo id do AniList; sem ele, a mesma pessoa do elenco do TMDB deste título (mesmo
    // nome) ganha o id do AniList; senão, uma pessoa nova (sem foto — ADR 0037).
    const anilistIds = [...new Set(list.map((e) => e.person.id))];
    const known = new Map(
      (
        await trx
          .selectFrom('people')
          .select(['id', 'anilist_id'])
          .where('anilist_id', 'in', anilistIds)
          .execute()
      ).map((p) => [p.anilist_id!, p.id]),
    );
    const castOfTitle = await trx
      .selectFrom('title_credits as c')
      .innerJoin('people as p', 'p.id', 'c.person_id')
      .select(['p.id', 'p.name'])
      .where('c.title_id', '=', titleId)
      .where('p.anilist_id', 'is', null)
      .execute();
    for (const entry of list) {
      if (known.has(entry.person.id)) continue;
      const same = castOfTitle.find(
        (p) =>
          normalizeTitle(p.name) === normalizeTitle(entry.person.name) &&
          ![...known.values()].includes(p.id),
      );
      const person = same
        ? await trx
            .updateTable('people')
            .set({ anilist_id: entry.person.id })
            .where('id', '=', same.id)
            .returning('id')
            .executeTakeFirstOrThrow()
        : await trx
            .insertInto('people')
            .values({
              anilist_id: entry.person.id,
              name: entry.person.name,
              known_for_department: 'Acting',
            })
            .onConflict((oc) => oc.column('anilist_id').doUpdateSet({ name: entry.person.name }))
            .returning('id')
            .executeTakeFirstOrThrow();
      known.set(entry.person.id, person.id);
    }
    await trx
      .insertInto('title_voice_credits')
      .values(
        list.map((e, i) => ({
          title_id: titleId,
          person_id: known.get(e.person.id)!,
          language: e.language,
          character_name: e.character,
          character_native: e.native,
          character_role: e.role,
          sort_order: i,
        })),
      )
      .onConflict((oc) => oc.doNothing())
      .execute();
  }

  private async replaceTags(trx: DbExecutor, titleId: string, medias: AnilistMedia[]) {
    const wanted = new Map<string, { kind: 'theme' | 'demographic'; pt: string; en: string }>();
    for (const media of medias) {
      for (const d of media.demographics) {
        const known = DEMOGRAPHICS[d];
        if (known) wanted.set(known.slug, { kind: 'demographic', pt: known.pt, en: known.en });
      }
    }
    // Temas da obra principal (ou da primeira que tiver temas).
    const themes = medias.find((m) => m.themes.length)?.themes ?? [];
    for (const theme of themes) {
      const slug = slugify(theme.name);
      // O nome em português começa igual ao do AniList; a curadoria traduz em Tags.
      if (slug && !wanted.has(slug))
        wanted.set(slug, { kind: 'theme', pt: theme.name, en: theme.name });
    }

    const tagIds: string[] = [];
    for (const [slug, tag] of wanted) {
      let row = await trx
        .selectFrom('tags')
        .select('id')
        .where('slug', '=', slug)
        .executeTakeFirst();
      if (!row) {
        row = await trx
          .insertInto('tags')
          .values({ slug, kind: tag.kind })
          .onConflict((oc) => oc.column('slug').doUpdateSet({ slug }))
          .returning('id')
          .executeTakeFirstOrThrow();
        await trx
          .insertInto('tag_localizations')
          .values([
            { tag_id: row.id, locale: 'pt-BR', name: tag.pt.slice(0, 80) },
            { tag_id: row.id, locale: 'en-US', name: tag.en.slice(0, 80) },
          ])
          .onConflict((oc) => oc.doNothing())
          .execute();
      }
      tagIds.push(row.id);
    }
    await trx
      .deleteFrom('title_tags')
      .where('title_id', '=', titleId)
      .where('source', '=', 'anilist')
      .execute();
    if (tagIds.length) {
      await trx
        .insertInto('title_tags')
        .values(
          tagIds.map((tagId) => ({ title_id: titleId, tag_id: tagId, source: 'anilist' as const })),
        )
        .onConflict((oc) => oc.columns(['title_id', 'tag_id']).doNothing())
        .execute();
    }
  }

  /**
   * Relações do AniList entre este título e outros do catálogo. Um par já relacionado (pela
   * curadoria ou por outra obra) ou removido no painel fica como está.
   */
  private async syncRelations(trx: DbExecutor, titleId: string) {
    const outgoing = await trx
      .selectFrom('anime_media_relations as r')
      .innerJoin('anime_media as mine', 'mine.anilist_id', 'r.anilist_id')
      .innerJoin('anime_media as other', 'other.anilist_id', 'r.related_anilist_id')
      .select(['r.relation', 'other.title_id as other_title_id'])
      .where('mine.title_id', '=', titleId)
      .where('other.title_id', '<>', titleId)
      .execute();
    const incoming = await trx
      .selectFrom('anime_media_relations as r')
      .innerJoin('anime_media as mine', 'mine.anilist_id', 'r.related_anilist_id')
      .innerJoin('anime_media as other', 'other.anilist_id', 'r.anilist_id')
      .select(['r.relation', 'other.title_id as other_title_id'])
      .where('mine.title_id', '=', titleId)
      .where('other.title_id', '<>', titleId)
      .execute();

    const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
    const desired = new Map<string, ReturnType<typeof toStored>>();
    // "o outro é r deste" (saindo) e "este é r do outro" (chegando).
    for (const r of outgoing) {
      const key = pairKey(titleId, r.other_title_id);
      if (!desired.has(key))
        desired.set(key, toStored(titleId, r.other_title_id, catalogRelation(r.relation)));
    }
    for (const r of incoming) {
      const key = pairKey(titleId, r.other_title_id);
      if (!desired.has(key))
        desired.set(key, toStored(r.other_title_id, titleId, catalogRelation(r.relation)));
    }

    const existing = await trx
      .selectFrom('title_relations')
      .select(['from_title_id', 'to_title_id', 'source'])
      .where((eb) => eb.or([eb('from_title_id', '=', titleId), eb('to_title_id', '=', titleId)]))
      .execute();
    for (const row of existing) {
      if (row.source !== 'anilist' || desired.has(pairKey(row.from_title_id, row.to_title_id)))
        continue;
      await trx
        .deleteFrom('title_relations')
        .where('from_title_id', '=', row.from_title_id)
        .where('to_title_id', '=', row.to_title_id)
        .execute();
    }
    const present = new Set(existing.map((r) => pairKey(r.from_title_id, r.to_title_id)));
    for (const [key, stored] of desired) {
      if (present.has(key)) continue;
      const [a, b] = key.split('|') as [string, string];
      const dismissed = await trx
        .selectFrom('title_relation_dismissals')
        .select('title_a')
        .where('title_a', '=', a)
        .where('title_b', '=', b)
        .executeTakeFirst();
      if (dismissed) continue;
      await trx
        .insertInto('title_relations')
        .values({
          from_title_id: stored.from,
          to_title_id: stored.to,
          relation: stored.relation,
          source: 'anilist',
          created_by: null,
        })
        .onConflict((oc) => oc.doNothing())
        .execute();
    }
  }

  /** Título sem nenhuma obra ligada: tira o que veio do AniList (o que a curadoria fez fica). */
  private async clearDerived(title: TitleInfo) {
    await this.db.transaction().execute(async (trx) => {
      await trx
        .updateTable('titles')
        .set({ anime_season: null, anime_season_year: null, alternative_titles: [] })
        .where('id', '=', title.id)
        .execute();
      await this.replaceExternalIds(trx, title.id, null, null);
      await trx
        .deleteFrom('title_external_ids')
        .where('title_id', '=', title.id)
        .where('source', '=', 'kitsu')
        .execute();
      await this.replaceStudios(trx, title.id, []);
      await this.replaceVoices(trx, title.id, []);
      await trx
        .deleteFrom('title_tags')
        .where('title_id', '=', title.id)
        .where('source', '=', 'anilist')
        .execute();
      await this.syncRelations(trx, title.id);
      await this.outbox.publish(trx, SEARCH_INDEX_EVENT, { titleId: title.id });
    });
  }
}

export { ANIME_JOBS };
