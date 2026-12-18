import { Inject, Injectable } from '@nestjs/common';
import { KYSELY, type Db } from '../../../platform/database/database.js';
import { Errors } from '../../../platform/http/problem.js';
import type { RequestMeta } from '../../../platform/http/request-meta.js';
import { JobsService } from '../../../platform/jobs/jobs.service.js';
import { AuditService } from '../../audit/audit.service.js';
import { offerState } from '../domain/availability.js';
import { imageUrl } from '../domain/images.js';
import { ExternalApiError } from '../sources/http-client.js';
import { CatalogSources } from './catalog-sources.js';
import { CATALOG_JOBS } from './catalog-sync.service.js';
import { OfferCheckService } from './offer-check.service.js';

/** Histórico mostrado no painel por título. */
const HISTORY_LIMIT = 100;

/**
 * Disponibilidade no painel (Fase 13, ADR 0038): provedores da região (exibição e ordem) e, por
 * título, as ofertas com estado, a última verificação e o histórico de entradas e saídas.
 */
@Injectable()
export class AvailabilityAdminService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    private readonly sources: CatalogSources,
    private readonly offers: OfferCheckService,
    private readonly jobs: JobsService,
    private readonly audit: AuditService,
  ) {}

  async providers() {
    const region = this.sources.region;
    const rows = await this.db
      .selectFrom('watch_providers as p')
      .leftJoin('title_offers as o', (j) =>
        j
          .onRef('o.provider_id', '=', 'p.id')
          .on('o.region', '=', region)
          .on('o.status', '=', 'available'),
      )
      .select([
        'p.id',
        'p.name',
        'p.logo_ref',
        'p.display_priority',
        'p.enabled',
        'p.priority_curated',
        (eb) => eb.fn.count<string>('o.title_id').distinct().as('titles'),
      ])
      .groupBy([
        'p.id',
        'p.name',
        'p.logo_ref',
        'p.display_priority',
        'p.enabled',
        'p.priority_curated',
      ])
      .orderBy('p.display_priority')
      .orderBy('p.name')
      .execute();
    return {
      region,
      items: rows.map((p) => ({
        id: p.id,
        name: p.name,
        logoUrl: imageUrl(p.logo_ref, 'logo', this.sources.images),
        displayPriority: p.display_priority,
        enabled: p.enabled,
        priorityCurated: p.priority_curated,
        titles: Number(p.titles),
      })),
    };
  }

  async updateProvider(
    actorId: string,
    id: string,
    patch: { enabled?: boolean; displayPriority?: number | null },
    meta: RequestMeta,
  ) {
    const before = await this.db
      .selectFrom('watch_providers')
      .select(['enabled', 'display_priority', 'priority_curated'])
      .where('id', '=', id)
      .executeTakeFirst();
    if (!before) throw Errors.notFound('Serviço não encontrado.');
    await this.db
      .updateTable('watch_providers')
      .set({
        ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
        // `null` devolve a ordem ao TMDB (na próxima sincronização de referência).
        ...(patch.displayPriority !== undefined
          ? patch.displayPriority === null
            ? { priority_curated: false }
            : { display_priority: patch.displayPriority, priority_curated: true }
          : {}),
      })
      .where('id', '=', id)
      .execute();
    // Ligar ou desligar muda os filtros e o selo "grátis" de muitos títulos: reindexa tudo.
    if (patch.enabled !== undefined && patch.enabled !== before.enabled) {
      await this.jobs.enqueue(
        CATALOG_JOBS.searchReindex,
        { triggeredBy: actorId },
        { dedupeKey: `${CATALOG_JOBS.searchReindex}:provider@${Math.floor(Date.now() / 60_000)}` },
      );
    }
    await this.audit.record({
      actorUserId: actorId,
      action: 'catalog.provider_updated',
      entityType: 'watch_provider',
      entityId: id,
      metadata: {
        before: { enabled: before.enabled, displayPriority: before.display_priority },
        after: patch,
      },
      meta,
    });
    return (await this.providers()).items.find((p) => p.id === id)!;
  }

  async titleAvailability(titleId: string) {
    const title = await this.db
      .selectFrom('titles')
      .select(['id', 'offers_checked_at'])
      .where('id', '=', titleId)
      .executeTakeFirst();
    if (!title) throw Errors.notFound('Título não encontrado.');
    const [offers, history, tmdb] = await Promise.all([
      this.db
        .selectFrom('title_offers as o')
        .innerJoin('watch_providers as p', 'p.id', 'o.provider_id')
        .select([
          'o.provider_id',
          'p.name',
          'p.enabled',
          'o.type',
          'o.region',
          'o.source',
          'o.link',
          'o.status',
          'o.checked_at',
          'o.status_changed_at',
        ])
        .where('o.title_id', '=', titleId)
        .orderBy('o.status')
        .orderBy('p.display_priority')
        .orderBy('o.type')
        .execute(),
      this.db
        .selectFrom('title_offer_history as h')
        .innerJoin('watch_providers as p', 'p.id', 'h.provider_id')
        .select(['h.provider_id', 'p.name', 'h.type', 'h.region', 'h.change', 'h.at'])
        .where('h.title_id', '=', titleId)
        .orderBy('h.at', 'desc')
        .orderBy('h.id', 'desc')
        .limit(HISTORY_LIMIT)
        .execute(),
      this.db
        .selectFrom('title_external_ids')
        .select('external_id')
        .where('title_id', '=', titleId)
        .where('source', '=', 'tmdb')
        .executeTakeFirst(),
    ]);
    const now = new Date();
    return {
      titleId,
      region: this.sources.region,
      checkedAt: title.offers_checked_at?.toISOString() ?? null,
      canCheck: Boolean(tmdb) && this.sources.tmdb.configured,
      offers: offers.map((o) => ({
        providerId: o.provider_id,
        provider: o.name,
        providerEnabled: o.enabled,
        type: o.type,
        region: o.region,
        source: o.source,
        link: o.link,
        state: offerState(o.status, o.checked_at, now),
        checkedAt: o.checked_at.toISOString(),
        since: o.status_changed_at.toISOString(),
      })),
      history: history.map((h) => ({
        providerId: h.provider_id,
        provider: h.name,
        type: h.type,
        region: h.region,
        change: h.change,
        at: h.at.toISOString(),
      })),
    };
  }

  /** Verifica agora as ofertas do título no TMDB. */
  async check(actorId: string, titleId: string, meta: RequestMeta) {
    if (!this.sources.tmdb.configured) {
      throw Errors.conflict(
        'TMDB_NOT_CONFIGURED',
        'Configure TMDB_API_TOKEN no servidor para usar o TMDB.',
      );
    }
    const tmdb = await this.db
      .selectFrom('title_external_ids')
      .select('external_id')
      .where('title_id', '=', titleId)
      .where('source', '=', 'tmdb')
      .executeTakeFirst();
    if (!tmdb) {
      throw Errors.conflict(
        'NOT_FROM_TMDB',
        'Este título não veio do TMDB: não há o que verificar.',
      );
    }
    let changed: boolean;
    try {
      changed = await this.offers.checkTitle(titleId, tmdb.external_id);
    } catch (error) {
      if (error instanceof ExternalApiError) {
        throw Errors.badRequest('TMDB_FAILED', `O TMDB não respondeu: ${error.message}`);
      }
      throw error;
    }
    await this.audit.record({
      actorUserId: actorId,
      action: 'catalog.offers_checked',
      entityType: 'title',
      entityId: titleId,
      metadata: { changed },
      meta,
    });
    return { changed, availability: await this.titleAvailability(titleId) };
  }
}
