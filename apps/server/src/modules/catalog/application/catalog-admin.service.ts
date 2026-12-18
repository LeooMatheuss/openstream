import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { KYSELY, type Db } from '../../../platform/database/database.js';
import type { MatchStatus, TitleKind, TitleStatus } from '../../../platform/database/schema.js';
import { Errors } from '../../../platform/http/problem.js';
import type { RequestMeta } from '../../../platform/http/request-meta.js';
import { JobsService } from '../../../platform/jobs/jobs.service.js';
import { OutboxService } from '../../../platform/outbox/outbox.service.js';
import { AuditService } from '../../audit/audit.service.js';
import { imageUrl } from '../domain/images.js';
import { normalizeTitle, yearOf } from '../domain/normalize.js';
import { ExternalApiError } from '../sources/http-client.js';
import type { ArchiveItem } from '../sources/internet-archive.client.js';
import { tmdbExternalId } from '../sources/tmdb.client.js';
import { CatalogSources } from './catalog-sources.js';
import { externalUrl } from './catalog-query.service.js';
import { CatalogSyncService, MANUAL_SYNCS, type ManualSync } from './catalog-sync.service.js';
import { pickLocalization } from './localization.js';
import { SEARCH_INDEX_EVENT, TitleImporter } from './title-importer.service.js';

export interface AdminTitleFilter {
  q?: string;
  status?: TitleStatus;
  kind?: TitleKind;
  page: number;
  pageSize: number;
}

const tmdbNotConfigured = () =>
  Errors.conflict('TMDB_NOT_CONFIGURED', 'Configure TMDB_API_TOKEN no servidor para usar o TMDB.');

/** Gestão do catálogo no painel: títulos, importação, sincronizações e revisão de correspondências. */
@Injectable()
export class CatalogAdminService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    private readonly sources: CatalogSources,
    private readonly importer: TitleImporter,
    private readonly sync: CatalogSyncService,
    private readonly jobs: JobsService,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
  ) {}

  get tmdbConfigured() {
    return this.sources.tmdb.configured;
  }

  async listTitles(filter: AdminTitleFilter) {
    const normalized = filter.q ? normalizeTitle(filter.q) : '';
    let query = this.db.selectFrom('titles as t');
    if (filter.status) query = query.where('t.status', '=', filter.status);
    if (filter.kind) query = query.where('t.kind', '=', filter.kind);
    if (normalized) {
      query = query.where((eb) =>
        eb.or([
          eb('t.normalized_title', 'like', `%${normalized.replace(/[%_\\]/g, '')}%`),
          eb.exists(
            eb
              .selectFrom('title_localizations as l')
              .select('l.title_id')
              .whereRef('l.title_id', '=', 't.id')
              .where('l.normalized_title', 'like', `%${normalized.replace(/[%_\\]/g, '')}%`),
          ),
        ]),
      );
    }
    const [rows, total] = await Promise.all([
      query
        .select([
          't.id',
          't.kind',
          't.status',
          't.original_title',
          't.release_year',
          't.poster_ref',
          't.maturity_rating_id',
          't.popularity',
          't.last_synced_at',
        ])
        .select((eb) =>
          eb
            .selectFrom('title_localizations as l')
            .select('l.title')
            .whereRef('l.title_id', '=', 't.id')
            .orderBy(sql`l.locale = 'pt-BR'`, 'desc')
            .limit(1)
            .as('localized_title'),
        )
        .orderBy('t.popularity', 'desc')
        .orderBy('t.id')
        .limit(filter.pageSize)
        .offset((filter.page - 1) * filter.pageSize)
        .execute(),
      query.select((eb) => eb.fn.countAll<string>().as('count')).executeTakeFirstOrThrow(),
    ]);
    return {
      items: rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        status: r.status,
        title: r.localized_title ?? r.original_title,
        originalTitle: r.original_title,
        year: r.release_year,
        posterUrl: imageUrl(r.poster_ref, 'thumb', this.sources.images),
        maturityRatingId: r.maturity_rating_id,
        popularity: r.popularity,
        lastSyncedAt: r.last_synced_at,
      })),
      total: Number(total.count),
      page: filter.page,
      pageSize: filter.pageSize,
    };
  }

  async getTitle(id: string) {
    const title = await this.db
      .selectFrom('titles')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst();
    if (!title) throw Errors.notFound('Título não encontrado.');
    const [localizations, externalIds, offers] = await Promise.all([
      this.db
        .selectFrom('title_localizations')
        .select(['locale', 'title'])
        .where('title_id', '=', id)
        .execute(),
      this.db
        .selectFrom('title_external_ids')
        .select(['source', 'external_id', 'metadata'])
        .where('title_id', '=', id)
        .execute(),
      this.db
        .selectFrom('title_offers as o')
        .innerJoin('watch_providers as p', 'p.id', 'o.provider_id')
        .select(['p.name', 'o.type', 'o.region', 'o.source', 'o.link'])
        .where('o.title_id', '=', id)
        .where('o.status', '=', 'available')
        .execute(),
    ]);
    const wikidata = externalIds.find((e) => e.source === 'wikidata');
    return {
      id: title.id,
      kind: title.kind,
      status: title.status,
      hiddenReason: title.hidden_reason,
      title: pickLocalization(localizations, 'pt-BR')?.title ?? title.original_title,
      originalTitle: title.original_title,
      year: title.release_year,
      maturityRatingId: title.maturity_rating_id,
      posterUrl: imageUrl(title.poster_ref, 'poster', this.sources.images),
      lastSyncedAt: title.last_synced_at,
      createdAt: title.created_at,
      externalIds: externalIds.map((e) => ({
        source: e.source,
        externalId: e.external_id,
        url: externalUrl(e.source, e.external_id),
        licenseUrl: (e.metadata as { licenseUrl?: string }).licenseUrl ?? null,
      })),
      // Pista para a revisão de direitos (Fase 3): nunca libera reprodução sozinha.
      copyrightHints:
        (wikidata?.metadata as { copyrightStatus?: { id: string; label: string }[] } | undefined)
          ?.copyrightStatus ?? [],
      offers: offers.map((o) => ({
        provider: o.name,
        type: o.type,
        region: o.region,
        source: o.source,
        link: o.link,
      })),
    };
  }

  async setStatus(
    actorId: string,
    id: string,
    status: TitleStatus,
    reason: string | undefined,
    meta: RequestMeta,
  ) {
    if (status === 'hidden' && !reason?.trim()) {
      throw Errors.badRequest('HIDDEN_REASON_REQUIRED', 'Informe o motivo para ocultar o título.');
    }
    await this.db.transaction().execute(async (trx) => {
      const updated = await trx
        .updateTable('titles')
        .set({ status, hidden_reason: status === 'hidden' ? reason!.trim() : null })
        .where('id', '=', id)
        .returning('id')
        .executeTakeFirst();
      if (!updated) throw Errors.notFound('Título não encontrado.');
      await this.audit.record(
        {
          actorUserId: actorId,
          action: status === 'hidden' ? 'catalog.title_hidden' : 'catalog.title_published',
          entityType: 'title',
          entityId: id,
          metadata: status === 'hidden' ? { reason: reason!.trim() } : {},
          meta,
        },
        trx,
      );
      await this.outbox.publish(trx, SEARCH_INDEX_EVENT, { titleId: id });
    });
    return this.getTitle(id);
  }

  async searchTmdb(kind: TitleKind, query: string) {
    if (!this.tmdbConfigured) throw tmdbNotConfigured();
    const { results } = await this.sources.tmdb.search(kind, query);
    const ids = results.map((r) => tmdbExternalId(kind, r.id));
    const known = ids.length
      ? await this.db
          .selectFrom('title_external_ids')
          .select(['external_id', 'title_id'])
          .where('source', '=', 'tmdb')
          .where('external_id', 'in', ids)
          .execute()
      : [];
    const byId = new Map(known.map((k) => [k.external_id, k.title_id]));
    return results
      .filter((r) => !r.adult)
      .slice(0, 20)
      .map((r) => {
        const externalId = tmdbExternalId(kind, r.id);
        return {
          tmdbId: externalId,
          title: r.title ?? r.name ?? '',
          originalTitle: r.original_title ?? r.original_name ?? '',
          year: yearOf(r.release_date ?? r.first_air_date),
          posterUrl: imageUrl(
            r.poster_path ? `tmdb:${r.poster_path}` : null,
            'thumb',
            this.sources.images,
          ),
          overview: r.overview ?? null,
          titleId: byId.get(externalId) ?? null,
        };
      });
  }

  async importFromTmdb(actorId: string, externalId: string, meta: RequestMeta) {
    if (!this.tmdbConfigured) throw tmdbNotConfigured();
    let result: Awaited<ReturnType<CatalogSyncService['importFromTmdb']>>;
    try {
      result = await this.sync.importFromTmdb(externalId);
    } catch (error) {
      if (error instanceof ExternalApiError) {
        throw Errors.badRequest(
          'TMDB_IMPORT_FAILED',
          `Falha ao importar do TMDB: ${error.message}`,
        );
      }
      if (error instanceof Error && /não existe no TMDB|inválido/.test(error.message)) {
        throw Errors.badRequest('TMDB_IMPORT_FAILED', error.message);
      }
      throw error;
    }
    if (!result) {
      throw Errors.badRequest('TMDB_IMPORT_REJECTED', 'Conteúdo adulto não é importado.');
    }
    await this.audit.record({
      actorUserId: actorId,
      action: 'catalog.title_imported',
      entityType: 'title',
      entityId: result.titleId,
      metadata: { source: 'tmdb', externalId, created: result.created },
      meta,
    });
    return result;
  }

  async triggerSync(actorId: string, sync: ManualSync, meta: RequestMeta) {
    if (sync.startsWith('tmdb') && !this.tmdbConfigured) throw tmdbNotConfigured();
    const jobId = await this.sync.trigger(sync, actorId);
    await this.audit.record({
      actorUserId: actorId,
      action: 'catalog.sync_triggered',
      entityType: 'sync',
      entityId: null,
      metadata: { sync, job: MANUAL_SYNCS[sync], queued: jobId !== null },
      meta,
    });
    return { queued: jobId !== null };
  }

  async syncOverview() {
    const [runs, queue, failures] = await Promise.all([
      this.db
        .selectFrom('sync_runs as r')
        .leftJoin('users as u', 'u.id', 'r.triggered_by')
        .select([
          'r.id',
          'r.kind',
          'r.status',
          'r.started_at',
          'r.finished_at',
          'r.stats',
          'r.error',
          'u.email as triggered_by_email',
        ])
        .orderBy('r.started_at', 'desc')
        .limit(30)
        .execute(),
      this.jobs.stats(),
      this.jobs.recentFailures(10),
    ]);
    return {
      tmdbConfigured: this.tmdbConfigured,
      runs: runs.map((r) => ({
        id: r.id,
        kind: r.kind,
        status: r.status,
        startedAt: r.started_at,
        finishedAt: r.finished_at,
        stats: r.stats as Record<string, number>,
        error: r.error,
        triggeredBy: r.triggered_by_email,
      })),
      queue,
      failures: failures.map((f) => ({
        id: f.id,
        type: f.type,
        payload: f.payload,
        attempts: f.attempts,
        error: f.last_error,
        finishedAt: f.finished_at,
      })),
    };
  }

  // ---------- Revisão de correspondências ----------

  async listMatches(status: MatchStatus, page: number, pageSize: number) {
    const base = this.db.selectFrom('match_candidates as c').where('c.status', '=', status);
    const [rows, total] = await Promise.all([
      base
        .leftJoin('titles as t', 't.id', 'c.suggested_title_id')
        .select([
          'c.id',
          'c.external_id',
          'c.source_data',
          'c.score',
          'c.status',
          'c.created_at',
          'c.resolved_title_id',
          't.id as suggested_id',
          't.original_title as suggested_title',
          't.release_year as suggested_year',
        ])
        .orderBy('c.created_at', 'desc')
        .limit(pageSize)
        .offset((page - 1) * pageSize)
        .execute(),
      base.select((eb) => eb.fn.countAll<string>().as('count')).executeTakeFirstOrThrow(),
    ]);
    return {
      items: rows.map((r) => {
        const data = r.source_data as unknown as ArchiveItem & {
          suggestion?: { tmdbId: string | null; title: string; year: number | null } | null;
        };
        return {
          id: r.id,
          source: 'internet_archive' as const,
          externalId: r.external_id,
          url: externalUrl('internet_archive', r.external_id)!,
          title: data.title,
          year: data.year,
          licenseUrl: data.licenseUrl,
          description: data.description,
          posterUrl: imageUrl(`ia:${r.external_id}`, 'thumb', this.sources.images),
          score: r.score,
          status: r.status,
          suggestion: r.suggested_id
            ? {
                titleId: r.suggested_id,
                tmdbId: null,
                title: r.suggested_title!,
                year: r.suggested_year,
              }
            : data.suggestion?.tmdbId
              ? {
                  titleId: null,
                  tmdbId: data.suggestion.tmdbId,
                  title: data.suggestion.title,
                  year: data.suggestion.year,
                }
              : null,
          resolvedTitleId: r.resolved_title_id,
          createdAt: r.created_at,
        };
      }),
      total: Number(total.count),
      page,
      pageSize,
    };
  }

  /**
   * Resolve uma correspondência pendente: `link` liga ao título indicado (ou importa a sugestão do
   * TMDB), `create` cria um título só com os dados do acervo e `reject` descarta.
   */
  async resolveMatch(
    actorId: string,
    id: string,
    action: 'link' | 'create' | 'reject',
    target: { titleId?: string; tmdbId?: string },
    meta: RequestMeta,
  ) {
    const candidate = await this.db
      .selectFrom('match_candidates')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst();
    if (!candidate) throw Errors.notFound('Correspondência não encontrada.');
    if (candidate.status !== 'pending') {
      throw Errors.conflict('MATCH_ALREADY_RESOLVED', 'Esta correspondência já foi revisada.');
    }
    const item = candidate.source_data as unknown as ArchiveItem;

    let titleId: string | null = null;
    if (action === 'link') {
      titleId = target.titleId ?? null;
      if (!titleId && target.tmdbId) {
        titleId = (await this.importFromTmdb(actorId, target.tmdbId, meta)).titleId;
      }
      if (!titleId) {
        throw Errors.badRequest('MATCH_TARGET_REQUIRED', 'Informe o título a ser ligado.');
      }
      const exists = await this.db
        .selectFrom('titles')
        .select('id')
        .where('id', '=', titleId)
        .executeTakeFirst();
      if (!exists)
        throw Errors.badRequest('MATCH_TARGET_REQUIRED', 'Título de destino não existe.');
    }

    await this.db.transaction().execute(async (trx) => {
      if (action === 'link') await this.importer.linkArchiveItem(titleId!, item, trx);
      if (action === 'create') titleId = await this.importer.createFromArchive(item, trx);
      await trx
        .updateTable('match_candidates')
        .set({
          status: action === 'link' ? 'accepted' : action === 'create' ? 'created' : 'rejected',
          resolved_title_id: titleId,
          reviewed_by: actorId,
          reviewed_at: new Date(),
        })
        .where('id', '=', id)
        .execute();
      await this.audit.record(
        {
          actorUserId: actorId,
          action: `catalog.match_${action === 'link' ? 'accepted' : action === 'create' ? 'created' : 'rejected'}`,
          entityType: 'match_candidate',
          entityId: id,
          metadata: { externalId: candidate.external_id, titleId },
          meta,
        },
        trx,
      );
    });
    return { titleId };
  }
}
