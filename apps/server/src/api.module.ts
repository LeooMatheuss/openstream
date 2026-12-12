import {
  Module,
  type DynamicModule,
  type MiddlewareConsumer,
  type NestModule,
} from '@nestjs/common';
import { AuditController } from './modules/audit/audit.controller.js';
import { AuditModule } from './modules/audit/audit.module.js';
import { IdentityModule } from './modules/identity/identity.module.js';
import type { AppConfig } from './platform/config/config.js';
import { ConfigModule } from './platform/config/config.module.js';
import { DatabaseModule } from './platform/database/database.module.js';
import { HealthController } from './platform/health/health.controller.js';
import { OriginCheckMiddleware } from './platform/http/origin-check.middleware.js';
import { loggerModule } from './platform/logging.js';
import { PlatformModule, RateLimitModule } from './platform/platform.module.js';
import { RedisModule } from './platform/redis/redis.module.js';
import { SettingsController } from './platform/settings/settings.controller.js';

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
        RateLimitModule,
        AuditModule,
        IdentityModule,
      ],
      controllers: [HealthController, AuditController, SettingsController],
    };
  }

  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(OriginCheckMiddleware).forRoutes('*');
  }
}
