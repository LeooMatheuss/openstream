import {
  Module,
  type DynamicModule,
  type MiddlewareConsumer,
  type NestModule,
} from '@nestjs/common';
import { AuditController } from './modules/audit/audit.controller.js';
import { AuditModule } from './modules/audit/audit.module.js';
import { CatalogModule } from './modules/catalog/catalog.module.js';
import { IdentityModule } from './modules/identity/identity.module.js';
import { LicensingModule } from './modules/licensing/licensing.module.js';
import { LiveModule } from './modules/live/live.module.js';
import { ModerationModule } from './modules/moderation/moderation.module.js';
import { ReportsModule } from './modules/reports/reports.module.js';
import { StatsModule } from './modules/stats/stats.module.js';
import { MediaModule } from './modules/media/media.module.js';
import { PlaybackModule } from './modules/playback/playback.module.js';
import { ExperienceModule } from './modules/experience/experience.module.js';
import type { AppConfig } from './platform/config/config.js';
import { ConfigModule } from './platform/config/config.module.js';
import { DatabaseModule } from './platform/database/database.module.js';
import { HealthController } from './platform/health/health.controller.js';
import { JobsModule } from './platform/jobs/jobs.module.js';
import { OriginCheckMiddleware } from './platform/http/origin-check.middleware.js';
import { loggerModule } from './platform/logging.js';
import { PlatformModule, RateLimitModule } from './platform/platform.module.js';
import { RedisModule } from './platform/redis/redis.module.js';
import { SearchModule } from './platform/search/search.client.js';
import { SettingsController } from './platform/settings/settings.controller.js';
import { StorageModule } from './platform/storage/object-storage.js';

@Module({})
export class ApiModule implements NestModule {
  static forRoot(config: AppConfig): DynamicModule {
    return {
      module: ApiModule,
      imports: [
        ConfigModule.forRoot(config),
        loggerModule(config),
        DatabaseModule,
        RedisModule,
        PlatformModule,
        JobsModule,
        SearchModule,
        StorageModule,
        RateLimitModule,
        AuditModule,
        IdentityModule,
        CatalogModule,
        LicensingModule,
        MediaModule,
        LiveModule,
        ModerationModule,
        StatsModule,
        ReportsModule,
        PlaybackModule,
        ExperienceModule,
      ],
      controllers: [HealthController, AuditController, SettingsController],
    };
  }

  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(OriginCheckMiddleware).forRoutes('*');
  }
}
