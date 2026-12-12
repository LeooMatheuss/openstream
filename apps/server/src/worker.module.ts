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
import { APP_CONFIG, type AppConfig } from './platform/config/config.js';
import { ConfigModule } from './platform/config/config.module.js';
import { KYSELY, type Db } from './platform/database/database.js';
import { DatabaseModule } from './platform/database/database.module.js';
import { loggerModule } from './platform/logging.js';
import {
  createMailTransport,
  MAIL_TRANSPORT,
  MailOutboxHandler,
} from './platform/mail/mail.service.js';
import { OUTBOX_HANDLERS, OutboxProcessor } from './platform/outbox/outbox.processor.js';
import { PlatformModule } from './platform/platform.module.js';
import { RedisModule } from './platform/redis/redis.module.js';

const POLL_INTERVAL_MS = 2_000;
const MAINTENANCE_INTERVAL_MS = 60 * 60 * 1000;

/** Limpeza periódica conforme a política de retenção (docs/architecture/data-retention.md). */
@Injectable()
export class MaintenanceService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    private readonly audit: AuditService,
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
  }
}

@Injectable()
export class WorkerRunner implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(WorkerRunner.name);
  private stopping = false;
  private loop?: Promise<void>;

  constructor(
    private readonly outbox: OutboxProcessor,
    private readonly maintenance: MaintenanceService,
  ) {}

  onApplicationBootstrap(): void {
    this.loop = this.run();
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopping = true;
    await this.loop;
  }

  private async run(): Promise<void> {
    let nextMaintenance = 0;
    while (!this.stopping) {
      try {
        if (Date.now() >= nextMaintenance) {
          await this.maintenance.run();
          nextMaintenance = Date.now() + MAINTENANCE_INTERVAL_MS;
        }
        const processed = await this.outbox.processBatch();
        if (processed > 0) continue;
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
        AuditModule,
      ],
      providers: [
        { provide: MAIL_TRANSPORT, inject: [APP_CONFIG], useFactory: createMailTransport },
        MailOutboxHandler,
        {
          provide: OUTBOX_HANDLERS,
          inject: [MailOutboxHandler],
          useFactory: (...handlers: MailOutboxHandler[]) => handlers,
        },
        OutboxProcessor,
        MaintenanceService,
        WorkerRunner,
      ],
    };
  }
}
