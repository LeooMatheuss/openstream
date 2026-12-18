import { Inject, Injectable, Logger } from '@nestjs/common';
import { sql } from 'kysely';
import { KYSELY, type Db } from '../../../platform/database/database.js';
import type { JobHandler } from '../../../platform/jobs/job.runner.js';
import type { RecurringJob } from '../../../platform/jobs/job.scheduler.js';
import { OutboxService } from '../../../platform/outbox/outbox.service.js';
import {
  HOT_POPULARITY_RANK,
  OFFER_HISTORY_DAYS,
  RECHECK_DAYS,
  RECHECK_HOT_DAYS,
} from '../domain/availability.js';
import { ExternalApiError } from '../sources/http-client.js';
import { parseTmdbExternalId } from '../sources/tmdb.client.js';
import { CatalogSources } from './catalog-sources.js';
import { CatalogSyncService } from './catalog-sync.service.js';
import { SEARCH_INDEX_EVENT, TitleImporter } from './title-importer.service.js';

export const OFFER_JOBS = { check: 'catalog.offers.check' } as const;

type Stats = Record<string, number>;

/**
 * Reverificação de "onde assistir" (ADR 0038): a cada hora, consulta no TMDB as ofertas dos títulos
 * com verificação mais antiga. Títulos procurados (em alguma lista, reproduzidos nos últimos 30 dias
 * ou entre os mais populares) são verificados todo dia; os demais, toda semana. Não usa acessos às
 * páginas (decisão C3).
 */
@Injectable()
export class OfferCheckService {
  private readonly logger = new Logger(OfferCheckService.name);

  constructor(
    @Inject(KYSELY) private readonly db: Db,
    private readonly sources: CatalogSources,
    private readonly importer: TitleImporter,
    private readonly outbox: OutboxService,
    private readonly sync: CatalogSyncService,
  ) {}

  handlers(perRun: number): JobHandler[] {
    return [
      {
        type: OFFER_JOBS.check,
        leaseSeconds: 1800,
        handle: (p) =>
          this.sync.withRun(
            'offers',
            typeof p.triggeredBy === 'string' ? p.triggeredBy : null,
            (s) => this.checkBatch(perRun, s),
          ),
      },
    ];
  }

  recurring(): RecurringJob[] {
    return [
      { type: OFFER_JOBS.check, intervalMinutes: 60, enabled: () => this.sources.tmdb.configured },
    ];
  }

  /** Títulos a verificar agora, dos mais procurados e mais antigos para os demais. */
  async due(limit: number, hotRank = HOT_POPULARITY_RANK) {
    const threshold = await this.db
      .selectFrom('titles')
      .select('popularity')
      .where('status', '=', 'published')
      .orderBy('popularity', 'desc')
      .offset(hotRank - 1)
      .limit(1)
      .executeTakeFirst();
    const hot = sql<boolean>`(
      t.popularity >= ${threshold?.popularity ?? 0}::real
      OR EXISTS (SELECT 1 FROM profile_list_items l WHERE l.title_id = t.id)
      OR EXISTS (
        SELECT 1 FROM playback_sessions s
        WHERE s.title_id = t.id AND s.started_at > now() - interval '30 days'
      )
    )`;
    return this.db
      .selectFrom('titles as t')
      .innerJoin('title_external_ids as e', (j) =>
        j.onRef('e.title_id', '=', 't.id').on('e.source', '=', 'tmdb'),
      )
      .select(['t.id', 'e.external_id'])
      .where('t.status', '=', 'published')
      .where((eb) =>
        eb.or([
          eb('t.offers_checked_at', 'is', null),
          eb(
            't.offers_checked_at',
            '<',
            sql<Date>`now() - make_interval(days => CASE WHEN ${hot} THEN ${RECHECK_HOT_DAYS}::int ELSE ${RECHECK_DAYS}::int END)`,
          ),
        ]),
      )
      .orderBy(hot, 'desc')
      .orderBy(sql`t.offers_checked_at NULLS FIRST`)
      .limit(limit)
      .execute();
  }

  async checkBatch(perRun: number, stats: Stats) {
    if (!this.sources.tmdb.configured) {
      stats.disabled = 1;
      return;
    }
    for (const title of await this.due(perRun)) {
      try {
        const changed = await this.checkTitle(title.id, title.external_id);
        stats.checked = (stats.checked ?? 0) + 1;
        if (changed) stats.changed = (stats.changed ?? 0) + 1;
      } catch (error) {
        // Fonte fora do ar: para aqui e tenta na próxima hora.
        if (error instanceof ExternalApiError && error.retryable) throw error;
        stats.failed = (stats.failed ?? 0) + 1;
        this.logger.warn(`Ofertas de ${title.external_id}: ${(error as Error).message}`);
      }
    }
    stats.purged = await this.purgeHistory();
  }

  /** Verifica um título agora. Devolve se alguma oferta entrou ou saiu. */
  async checkTitle(titleId: string, tmdbExternalId: string): Promise<boolean> {
    const parsed = parseTmdbExternalId(tmdbExternalId);
    if (!parsed) throw new Error(`Id do TMDB inválido: ${tmdbExternalId}`);
    // Título que saiu do TMDB: as ofertas viram indisponíveis.
    const offers = (await this.sources.tmdb.fetchOffers(parsed.kind, parsed.id)) ?? [];
    return this.db.transaction().execute(async (trx) => {
      const changed = await this.importer.syncTmdbOffers(trx, titleId, offers);
      if (changed) await this.outbox.publish(trx, SEARCH_INDEX_EVENT, { titleId });
      return changed;
    });
  }

  /** Histórico e ofertas indisponíveis há mais de 2 anos (política de retenção). */
  async purgeHistory(): Promise<number> {
    const cutoff = sql<Date>`now() - make_interval(days => ${OFFER_HISTORY_DAYS}::int)`;
    const history = await this.db
      .deleteFrom('title_offer_history')
      .where('at', '<', cutoff)
      .executeTakeFirst();
    await this.db
      .deleteFrom('title_offers')
      .where('status', '=', 'unavailable')
      .where('status_changed_at', '<', cutoff)
      .execute();
    return Number(history.numDeletedRows);
  }
}
