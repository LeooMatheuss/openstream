import { Inject, Injectable, Logger } from '@nestjs/common';
import { sql } from 'kysely';
import { KYSELY, type Db } from '../../../platform/database/database.js';
import { JobsService } from '../../../platform/jobs/jobs.service.js';
import { PermanentJobError, type JobHandler } from '../../../platform/jobs/job.runner.js';
import type { RecurringJob } from '../../../platform/jobs/job.scheduler.js';
import type { TitleKind } from '../../../platform/database/schema.js';
import {
  AUTO_MATCH_THRESHOLD,
  cleanArchiveTitle,
  matchScore,
  REVIEW_THRESHOLD,
  yearOf,
} from '../domain/normalize.js';
import { ExternalApiError } from '../sources/http-client.js';
import type { ArchiveItem } from '../sources/internet-archive.client.js';
import { parseTmdbExternalId, tmdbExternalId, type TmdbList } from '../sources/tmdb.client.js';
import { ANIME_JOBS } from './anime-jobs.js';
import { CatalogSources } from './catalog-sources.js';
import { SearchIndexer } from './search-indexer.service.js';
import { findLocalCandidates, TitleImporter } from './title-importer.service.js';

export const CATALOG_JOBS = {
  tmdbImport: 'catalog.tmdb.import',
  tmdbReference: 'catalog.tmdb.reference',
  tmdbLists: 'catalog.tmdb.lists',
  tmdbChanges: 'catalog.tmdb.changes',
  archiveSync: 'catalog.archive.sync',
  wikidataEnrich: 'catalog.wikidata.enrich',
  searchReindex: 'search.reindex',
} as const;

/** Sincronizações que o painel pode disparar manualmente. */
export const MANUAL_SYNCS = {
  'tmdb-lists': CATALOG_JOBS.tmdbLists,
  'tmdb-changes': CATALOG_JOBS.tmdbChanges,
  'tmdb-reference': CATALOG_JOBS.tmdbReference,
  'internet-archive': CATALOG_JOBS.archiveSync,
  wikidata: CATALOG_JOBS.wikidataEnrich,
  anilist: ANIME_JOBS.enrich,
  offers: 'catalog.offers.check',
  'search-reindex': CATALOG_JOBS.searchReindex,
} as const;
export type ManualSync = keyof typeof MANUAL_SYNCS;

export type ArchiveOutcome = 'linked' | 'updated' | 'review' | 'skipped';

interface Candidate {
  titleId: string | null;
  tmdbId: string | null;
  title: string;
  year: number | null;
  score: number;
}

type Stats = Record<string, number>;
const today = () => new Date().toISOString().slice(0, 10);
const WIKIDATA_BATCH = 200;

@Injectable()
export class CatalogSyncService {
  private readonly logger = new Logger(CatalogSyncService.name);

  constructor(
    @Inject(KYSELY) private readonly db: Db,
    private readonly sources: CatalogSources,
    private readonly importer: TitleImporter,
    private readonly jobs: JobsService,
    private readonly indexer: SearchIndexer,
  ) {}

  // ---------- Tarefas ----------

  handlers(listPages: number, archiveMaxItems: number): JobHandler[] {
    const triggeredBy = (p: Record<string, unknown>) =>
      typeof p.triggeredBy === 'string' ? p.triggeredBy : null;
    return [
      {
        type: CATALOG_JOBS.tmdbImport,
        leaseSeconds: 120,
        handle: async (p) => {
          await this.importFromTmdb(String(p.externalId));
        },
      },
      {
        type: CATALOG_JOBS.tmdbReference,
        handle: (p) => this.withRun('tmdb-reference', triggeredBy(p), (s) => this.syncReference(s)),
      },
      {
        type: CATALOG_JOBS.tmdbLists,
        handle: (p) =>
          this.withRun('tmdb-lists', triggeredBy(p), (s) => this.enqueueLists(listPages, s)),
      },
      {
        type: CATALOG_JOBS.tmdbChanges,
        handle: (p) => this.withRun('tmdb-changes', triggeredBy(p), (s) => this.enqueueChanges(s)),
      },
      {
        type: CATALOG_JOBS.archiveSync,
        leaseSeconds: 1800,
        handle: (p) =>
          this.withRun('internet-archive', triggeredBy(p), (s) =>
            this.syncArchive(archiveMaxItems, s),
          ),
      },
      {
        type: CATALOG_JOBS.wikidataEnrich,
        leaseSeconds: 900,
        handle: (p) => this.withRun('wikidata', triggeredBy(p), (s) => this.enrichWikidata(s)),
      },
      {
        type: CATALOG_JOBS.searchReindex,
        leaseSeconds: 1800,
        handle: (p) =>
          this.withRun('search-reindex', triggeredBy(p), async (s) => {
            s.indexed = await this.indexer.reindexAll();
          }),
      },
    ];
  }

  recurring(): RecurringJob[] {
    const tmdb = () => this.sources.tmdb.configured;
    return [
      { type: CATALOG_JOBS.tmdbReference, intervalMinutes: 24 * 60, enabled: tmdb },
      { type: CATALOG_JOBS.tmdbLists, intervalMinutes: 24 * 60, enabled: tmdb },
      { type: CATALOG_JOBS.tmdbChanges, intervalMinutes: 24 * 60, enabled: tmdb },
      { type: CATALOG_JOBS.archiveSync, intervalMinutes: 7 * 24 * 60 },
      { type: CATALOG_JOBS.wikidataEnrich, intervalMinutes: 24 * 60 },
    ];
  }

  /** Enfileira uma sincronização pedida no painel. */
  async trigger(sync: ManualSync, userId: string): Promise<string | null> {
    return this.jobs.enqueue(
      MANUAL_SYNCS[sync],
      { triggeredBy: userId },
      // Uma execução manual por tipo a cada minuto (evita cliques repetidos).
      { dedupeKey: `${MANUAL_SYNCS[sync]}:manual@${Math.floor(Date.now() / 60_000)}` },
    );
  }

  // ---------- TMDB ----------

  async importFromTmdb(externalId: string): Promise<{ titleId: string; created: boolean } | null> {
    if (!this.sources.tmdb.configured)
      throw new PermanentJobError('TMDB_API_TOKEN não configurado');
    const parsed = parseTmdbExternalId(externalId);
    if (!parsed) throw new PermanentJobError(`Id do TMDB inválido: ${externalId}`);
    try {
      const title = await this.sources.tmdb.fetchTitle(parsed.kind, parsed.id);
      // Conteúdo adulto não entra no catálogo.
      if (!title) return null;
      const result = await this.importer.upsert(title);
      // Anime novo: liga ao AniList logo depois (ADR 0037).
      if (result.created && title.isAnime && this.sources.anilistEnabled) {
        await this.jobs.enqueue(
          ANIME_JOBS.title,
          { titleId: result.titleId },
          { dedupeKey: `${ANIME_JOBS.title}:${result.titleId}@${today()}` },
        );
      }
      return result;
    } catch (error) {
      if (error instanceof ExternalApiError && error.status === 404) {
        throw new PermanentJobError(`Título ${externalId} não existe no TMDB`);
      }
      throw error;
    }
  }

  private async syncReference(stats: Stats) {
    for (const kind of ['movie', 'series'] as const) {
      const { genres } = await this.sources.tmdb.genres(kind);
      if (genres.length) {
        await this.db
          .insertInto('genres')
          .values(genres.map((g) => ({ id: g.id, name: g.name })))
          .onConflict((oc) =>
            oc.column('id').doUpdateSet((eb) => ({ name: eb.ref('excluded.name') })),
          )
          .execute();
      }
      stats.genres = (stats.genres ?? 0) + genres.length;

      const { results } = await this.sources.tmdb.watchProviders(kind);
      if (results.length) {
        await this.db
          .insertInto('watch_providers')
          .values(
            results.map((p) => ({
              id: `tmdb-${p.provider_id}`,
              name: p.provider_name,
              logo_ref: p.logo_path ? `tmdb:${p.logo_path}` : null,
              display_priority:
                p.display_priorities?.[this.sources.region] ?? p.display_priority ?? 1000,
            })),
          )
          .onConflict((oc) =>
            oc.column('id').doUpdateSet((eb) => ({
              name: eb.ref('excluded.name'),
              logo_ref: eb.ref('excluded.logo_ref'),
              // Ordem decidida no painel prevalece (ADR 0038).
              display_priority: eb
                .case()
                .when('watch_providers.priority_curated', '=', true)
                .then(eb.ref('watch_providers.display_priority'))
                .else(eb.ref('excluded.display_priority'))
                .end(),
            })),
          )
          .execute();
      }
      stats.providers = (stats.providers ?? 0) + results.length;
    }
  }

  private async enqueueLists(pages: number, stats: Stats) {
    const lists: [TitleKind, TmdbList][] = [
      ['movie', 'popular'],
      ['movie', 'top_rated'],
      ['series', 'popular'],
      ['series', 'top_rated'],
    ];
    const day = today();
    for (const [kind, list] of lists) {
      for (let page = 1; page <= pages; page++) {
        const result = await this.sources.tmdb.list(kind, list, page);
        for (const item of result.results) {
          if (item.adult) continue;
          const externalId = tmdbExternalId(kind, item.id);
          const queued = await this.jobs.enqueue(
            CATALOG_JOBS.tmdbImport,
            { externalId },
            { dedupeKey: `${CATALOG_JOBS.tmdbImport}:${externalId}@${day}` },
          );
          stats.queued = (stats.queued ?? 0) + (queued ? 1 : 0);
        }
        if (page >= result.total_pages) break;
      }
    }
  }

  private async enqueueChanges(stats: Stats) {
    const end = today();
    const start = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10);
    for (const kind of ['movie', 'series'] as const) {
      for (let page = 1; ; page++) {
        const result = await this.sources.tmdb.changes(kind, start, end, page);
        const ids = result.results.map((r) => tmdbExternalId(kind, r.id));
        stats.changed = (stats.changed ?? 0) + ids.length;
        if (ids.length) {
          // Só atualiza o que já está no catálogo.
          const known = await this.db
            .selectFrom('title_external_ids')
            .select('external_id')
            .where('source', '=', 'tmdb')
            .where('external_id', 'in', ids)
            .execute();
          for (const { external_id } of known) {
            const queued = await this.jobs.enqueue(
              CATALOG_JOBS.tmdbImport,
              { externalId: external_id },
              { dedupeKey: `${CATALOG_JOBS.tmdbImport}:${external_id}@${end}` },
            );
            stats.queued = (stats.queued ?? 0) + (queued ? 1 : 0);
          }
        }
        if (page >= result.total_pages || page >= 500) break;
      }
    }
  }

  // ---------- Internet Archive ----------

  private async syncArchive(maxItems: number, stats: Stats) {
    let seen = 0;
    for (let page = 1; seen < maxItems; page++) {
      const { items } = await this.sources.archive.searchFeatureFilms(
        page,
        Math.min(100, maxItems),
      );
      if (!items.length) break;
      for (const item of items.slice(0, maxItems - seen)) {
        const outcome = await this.processArchiveItem(item);
        stats[outcome] = (stats[outcome] ?? 0) + 1;
      }
      seen += items.length;
    }
    stats.seen = seen;
  }

  /**
   * Liga um item do acervo a um título. Correspondência automática só com confiança alta;
   * o restante vai para a fila de revisão do painel.
   */
  async processArchiveItem(item: ArchiveItem): Promise<ArchiveOutcome> {
    const linked = await this.importer.findByExternalIds(this.db, [
      ['internet_archive', item.identifier],
    ]);
    if (linked) {
      await this.importer.linkArchiveItem(linked, item);
      return 'updated';
    }
    const reviewed = await this.db
      .selectFrom('match_candidates')
      .select('status')
      .where('source', '=', 'internet_archive')
      .where('external_id', '=', item.identifier)
      .executeTakeFirst();
    if (reviewed && reviewed.status !== 'pending') return 'skipped';

    const best = await this.bestCandidate(item);
    if (best && best.score >= AUTO_MATCH_THRESHOLD) {
      let titleId = best.titleId;
      if (!titleId && best.tmdbId)
        titleId = (await this.importFromTmdb(best.tmdbId))?.titleId ?? null;
      if (titleId) {
        await this.db.transaction().execute(async (trx) => {
          await this.importer.linkArchiveItem(titleId, item, trx);
          await trx
            .deleteFrom('match_candidates')
            .where('source', '=', 'internet_archive')
            .where('external_id', '=', item.identifier)
            .execute();
        });
        return 'linked';
      }
    }

    const suggestion = best && best.score >= REVIEW_THRESHOLD ? best : null;
    const sourceData = JSON.stringify({
      ...item,
      suggestion: suggestion
        ? { tmdbId: suggestion.tmdbId, title: suggestion.title, year: suggestion.year }
        : null,
    });
    await this.db
      .insertInto('match_candidates')
      .values({
        source: 'internet_archive',
        external_id: item.identifier,
        source_data: sourceData,
        suggested_title_id: suggestion?.titleId ?? null,
        score: suggestion?.score ?? null,
      })
      .onConflict((oc) =>
        oc.columns(['source', 'external_id']).doUpdateSet({
          source_data: sourceData,
          suggested_title_id: suggestion?.titleId ?? null,
          score: suggestion?.score ?? null,
        }),
      )
      .execute();
    return 'review';
  }

  private async bestCandidate(item: ArchiveItem): Promise<Candidate | null> {
    const query = cleanArchiveTitle(item.title);
    const candidates: Candidate[] = [];

    for (const row of await findLocalCandidates(this.db, query, item.year)) {
      const names = [row.original_title, ...(row.localized?.split('|') ?? [])];
      const score = Math.max(
        ...names.map((name) =>
          matchScore({ title: query, year: item.year }, { title: name, year: row.release_year }),
        ),
      );
      candidates.push({
        titleId: row.id,
        tmdbId: null,
        title: row.original_title,
        year: row.release_year,
        score,
      });
    }

    if (this.sources.tmdb.configured) {
      const { results } = await this.sources.tmdb.search('movie', query, item.year ?? undefined);
      for (const result of results.slice(0, 5)) {
        if (result.adult) continue;
        const year = yearOf(result.release_date);
        const score = Math.max(
          ...[result.title, result.original_title]
            .filter((name): name is string => Boolean(name))
            .map((name) => matchScore({ title: query, year: item.year }, { title: name, year })),
        );
        const tmdbId = tmdbExternalId('movie', result.id);
        const titleId = await this.importer.findByExternalIds(this.db, [['tmdb', tmdbId]]);
        candidates.push({
          titleId,
          tmdbId,
          title: result.original_title ?? result.title ?? '',
          year,
          score,
        });
      }
    }

    candidates.sort((a, b) => b.score - a.score);
    const [best, second] = candidates;
    if (!best) return null;
    // Dois candidatos diferentes quase empatados: ambíguo, vai para revisão.
    if (
      second &&
      best.score - second.score < 0.05 &&
      (second.titleId ?? second.tmdbId) !== (best.titleId ?? best.tmdbId) &&
      !(best.titleId && second.tmdbId && best.titleId === second.titleId)
    ) {
      return { ...best, score: Math.min(best.score, AUTO_MATCH_THRESHOLD - 0.01) };
    }
    return best;
  }

  // ---------- Wikidata ----------

  private async enrichWikidata(stats: Stats) {
    for (const kind of ['movie', 'series'] as const) {
      const rows = await this.db
        .selectFrom('titles as t')
        .innerJoin('title_external_ids as e', (j) =>
          j.onRef('e.title_id', '=', 't.id').on('e.source', '=', 'tmdb'),
        )
        .select(['t.id', 'e.external_id'])
        .where('t.kind', '=', kind)
        .where((eb) =>
          eb.or([
            eb('t.wikidata_checked_at', 'is', null),
            eb('t.wikidata_checked_at', '<', sql<Date>`now() - interval '30 days'`),
          ]),
        )
        .orderBy('t.popularity', 'desc')
        .limit(WIKIDATA_BATCH)
        .execute();
      const byTmdb = new Map<number, string>();
      for (const row of rows) {
        const parsed = parseTmdbExternalId(row.external_id);
        if (parsed) byTmdb.set(parsed.id, row.id);
      }
      if (!byTmdb.size) continue;

      const found = await this.sources.wikidata.byTmdbIds(kind, [...byTmdb.keys()]);
      await this.db.transaction().execute(async (trx) => {
        for (const [tmdb, entry] of found) {
          const titleId = byTmdb.get(Number(tmdb));
          if (!titleId) continue;
          const metadata = JSON.stringify({ copyrightStatus: entry.copyrightStatus });
          await trx
            .insertInto('title_external_ids')
            .values({ source: 'wikidata', external_id: entry.qid, title_id: titleId, metadata })
            .onConflict((oc) => oc.columns(['source', 'external_id']).doUpdateSet({ metadata }))
            .execute();
        }
        await trx
          .updateTable('titles')
          .set({ wikidata_checked_at: new Date() })
          .where('id', 'in', [...byTmdb.values()])
          .execute();
      });
      stats.checked = (stats.checked ?? 0) + byTmdb.size;
      stats.linked = (stats.linked ?? 0) + found.size;
    }
  }

  // ---------- Registro das execuções ----------

  /** Registra uma execução de sincronização (`sync_runs`) com as estatísticas e o erro, se houver. */
  async withRun(kind: string, triggeredBy: string | null, fn: (stats: Stats) => Promise<void>) {
    const run = await this.db
      .insertInto('sync_runs')
      .values({ kind, triggered_by: triggeredBy, stats: '{}' })
      .returning('id')
      .executeTakeFirstOrThrow();
    const stats: Stats = {};
    try {
      await fn(stats);
      await this.db
        .updateTable('sync_runs')
        .set({ status: 'succeeded', finished_at: new Date(), stats: JSON.stringify(stats) })
        .where('id', '=', run.id)
        .execute();
      this.logger.log(`Sincronização ${kind} concluída: ${JSON.stringify(stats)}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.db
        .updateTable('sync_runs')
        .set({
          status: 'failed',
          finished_at: new Date(),
          stats: JSON.stringify(stats),
          error: message.slice(0, 2000),
        })
        .where('id', '=', run.id)
        .execute();
      throw error;
    }
  }
}
