import {
  Inject,
  Injectable,
  Logger,
  Module,
  type DynamicModule,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { sql } from 'kysely';
import { AuditModule } from './modules/audit/audit.module.js';
import { AuditService } from './modules/audit/audit.service.js';
import { CatalogCoreModule } from './modules/catalog/catalog.module.js';
import { CatalogSyncService } from './modules/catalog/application/catalog-sync.service.js';
import {
  SearchIndexer,
  SearchIndexOutboxHandler,
} from './modules/catalog/application/search-indexer.service.js';
import { APP_CONFIG, type AppConfig } from './platform/config/config.js';
import { ConfigModule } from './platform/config/config.module.js';
import { KYSELY, type Db } from './platform/database/database.js';
import { DatabaseModule } from './platform/database/database.module.js';
import { JOB_HANDLERS, JobRunner } from './platform/jobs/job.runner.js';
import { JobScheduler, RECURRING_JOBS } from './platform/jobs/job.scheduler.js';
import { JobsModule } from './platform/jobs/jobs.module.js';
import { JobsService } from './platform/jobs/jobs.service.js';
import { loggerModule } from './platform/logging.js';
import {
  createMailTransport,
  MAIL_TRANSPORT,
  MailOutboxHandler,
} from './platform/mail/mail.service.js';
import {
  OUTBOX_HANDLERS,
  OutboxProcessor,
  type OutboxHandler,
} from './platform/outbox/outbox.processor.js';
import { PlatformModule } from './platform/platform.module.js';
import { RedisModule } from './platform/redis/redis.module.js';
import { SearchModule } from './platform/search/search.client.js';
import { ObjectStorage, StorageModule } from './platform/storage/object-storage.js';
import { LicenseRetention } from './modules/licensing/application/license-retention.service.js';
import { LicenseCheckModule } from './modules/licensing/licensing.module.js';
import { LiveWorkerModule } from './modules/live/live.module.js';
import { ModerationService } from './modules/moderation/application/moderation.service.js';
import { StatsRollup } from './modules/stats/application/stats-rollup.service.js';
import { StatsWorkerModule } from './modules/stats/stats.module.js';
import { LiveSync, LIVE_TICK_MS } from './modules/live/application/live-sync.service.js';
import { MediaWorkerModule } from './modules/media/media.module.js';
import { MediaProcessor } from './modules/media/application/media-processor.js';
import type { JobHandler } from './platform/jobs/job.runner.js';

const POLL_INTERVAL_MS = 2_000;
const MAINTENANCE_INTERVAL_MS = 60 * 60 * 1000;
const SCHEDULER_INTERVAL_MS = 60 * 1000;

/** Limpeza periódica conforme a política de retenção (docs/architecture/data-retention.md). */
@Injectable()
export class MaintenanceService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    private readonly audit: AuditService,
    private readonly jobs: JobsService,
    private readonly storage: ObjectStorage,
    private readonly live: LiveSync,
    private readonly licenseRetention: LicenseRetention,
    private readonly media: MediaProcessor,
  ) {}

  async run(): Promise<void> {
    await this.audit.ensurePartitions();
    const days = (n: number) => sql<Date>`now() - make_interval(days => ${n})`;
    await this.db.deleteFrom('refresh_tokens').where('expires_at', '<', days(7)).execute();
    await this.db
      .deleteFrom('sessions')
      .where((eb) => eb.or([eb('revoked_at', '<', days(30)), eb('expires_at', '<', days(30))]))
      .execute();
    await this.db.deleteFrom('user_tokens').where('expires_at', '<', days(7)).execute();
    await this.db.deleteFrom('outbox_events').where('processed_at', '<', days(7)).execute();
    await this.jobs.purgeFinished(14);
    await this.db.deleteFrom('sync_runs').where('started_at', '<', days(90)).execute();

    // Reprodução: sessões sem batimento há 5 min são encerradas; o histórico fica 30 dias.
    await this.db
      .updateTable('playback_sessions')
      .set({ ended_at: new Date(), end_reason: 'expired' })
      .where('ended_at', 'is', null)
      .where('last_heartbeat_at', '<', sql<Date>`now() - interval '5 minutes'`)
      .execute();
    await this.db.deleteFrom('playback_sessions').where('ended_at', '<', days(30)).execute();

    // Ao vivo: programas encerrados há 7 dias e verificações de saúde há 30 dias.
    await this.live.purge();

    // Moderação: pedidos não confirmados em 7 dias; resolvidos após 5 anos.
    await ModerationService.purge(this.db);

    // Documentos de licenças encerradas há 5 anos.
    await this.licenseRetention.purgeDocuments();

    // Arquivos de vídeos substituídos, quando ninguém mais os assiste (ou após 24 h).
    await this.media.removeArchivedFiles();

    // Buscas recentes ficam 12 meses (política de retenção).
    await this.db.deleteFrom('search_history').where('searched_at', '<', days(365)).execute();

    // Envios abandonados há mais de 2 dias: libera as partes no S3 e marca como falha.
    const abandoned = await this.db
      .selectFrom('media_assets')
      .select(['id', 'master_key', 'upload_id'])
      .where('status', '=', 'uploading')
      .where('source', '=', 'upload')
      .where('updated_at', '<', days(2))
      .execute();
    for (const asset of abandoned) {
      if (asset.upload_id) {
        await this.storage.abortMultipart(asset.master_key, asset.upload_id).catch(() => undefined);
      }
      await this.db
        .updateTable('media_assets')
        .set({
          status: 'failed',
          upload_id: null,
          error: 'Envio abandonado (sem conclusão em 2 dias).',
        })
        .where('id', '=', asset.id)
        .execute();
      await this.db.deleteFrom('media_upload_parts').where('asset_id', '=', asset.id).execute();
    }
  }
}

@Injectable()
export class WorkerRunner implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(WorkerRunner.name);
  private stopping = false;
  private loop?: Promise<void>;

  constructor(
    private readonly outbox: OutboxProcessor,
    private readonly jobs: JobRunner,
    private readonly scheduler: JobScheduler,
    private readonly maintenance: MaintenanceService,
    private readonly indexer: SearchIndexer,
    private readonly storage: ObjectStorage,
    private readonly live: LiveSync,
  ) {}

  onApplicationBootstrap(): void {
    this.loop = this.run();
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopping = true;
    await this.loop;
    await this.jobs.drain();
  }

  private async run(): Promise<void> {
    let nextMaintenance = 0;
    let nextSchedule = 0;
    let nextLive = 0;
    let indexReady = false;
    let bucketReady = false;
    while (!this.stopping) {
      try {
        if (!indexReady) {
          // Aplica as configurações do índice de busca antes de indexar qualquer título.
          await this.indexer.ensureIndex();
          indexReady = true;
        }
        if (!bucketReady) {
          await this.storage.ensureBucket();
          bucketReady = true;
        }
        if (Date.now() >= nextMaintenance) {
          await this.maintenance.run();
          nextMaintenance = Date.now() + MAINTENANCE_INTERVAL_MS;
        }
        if (Date.now() >= nextSchedule) {
          await this.scheduler.tick();
          nextSchedule = Date.now() + SCHEDULER_INTERVAL_MS;
        }
        if (Date.now() >= nextLive) {
          // Antes de agendar o próximo: uma falha aqui não segura o restante do worker.
          nextLive = Date.now() + LIVE_TICK_MS;
          await this.live.tick();
        }
        const events = await this.outbox.processBatch();
        const jobs = await this.jobs.startAvailable();
        if (events + jobs > 0) continue;
      } catch (error) {
        this.logger.error(error);
      }
      await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    }
  }
}

@Module({})
export class WorkerModule {
  static forRoot(config: AppConfig): DynamicModule {
    return {
      module: WorkerModule,
      imports: [
        ConfigModule.forRoot(config),
        loggerModule(config),
        DatabaseModule,
        RedisModule,
        PlatformModule,
        JobsModule,
        SearchModule,
        StorageModule,
        AuditModule,
        CatalogCoreModule.register(),
        MediaWorkerModule.register(),
        LiveWorkerModule.register(),
        LicenseCheckModule,
        StatsWorkerModule,
      ],
      providers: [
        { provide: MAIL_TRANSPORT, inject: [APP_CONFIG], useFactory: createMailTransport },
        MailOutboxHandler,
        {
          provide: OUTBOX_HANDLERS,
          inject: [MailOutboxHandler, SearchIndexOutboxHandler],
          useFactory: (...handlers: OutboxHandler[]) => handlers,
        },
        {
          provide: JOB_HANDLERS,
          inject: [CatalogSyncService, MediaProcessor, LiveSync, StatsRollup, APP_CONFIG],
          useFactory: (
            sync: CatalogSyncService,
            media: MediaProcessor,
            live: LiveSync,
            stats: StatsRollup,
            cfg: AppConfig,
          ): JobHandler[] => [
            ...sync.handlers(cfg.CATALOG_TMDB_LIST_PAGES, cfg.CATALOG_IA_MAX_ITEMS),
            ...media.handlers(),
            ...live.handlers(),
            ...stats.handlers(),
          ],
        },
        {
          provide: RECURRING_JOBS,
          inject: [CatalogSyncService, LiveSync, StatsRollup],
          useFactory: (sync: CatalogSyncService, live: LiveSync, stats: StatsRollup) => [
            ...sync.recurring(),
            ...live.recurring(),
            ...stats.recurring(),
          ],
        },
        OutboxProcessor,
        JobRunner,
        JobScheduler,
        MaintenanceService,
        WorkerRunner,
      ],
    };
  }
}
