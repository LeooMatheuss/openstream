import { Module, type DynamicModule } from '@nestjs/common';
import type { AppConfig } from '../../platform/config/config.js';
import { ConfigModule } from '../../platform/config/config.module.js';
import { DatabaseModule } from '../../platform/database/database.module.js';
import { JobsModule } from '../../platform/jobs/jobs.module.js';
import { PlatformModule } from '../../platform/platform.module.js';
import { RedisModule } from '../../platform/redis/redis.module.js';
import { SearchModule } from '../../platform/search/search.client.js';
import { CatalogCoreModule } from './catalog.module.js';

/** Contexto mínimo para os comandos de catálogo da CLI (sem HTTP e sem o laço do worker). */
@Module({})
export class CatalogCliModule {
  static forRoot(config: AppConfig, fetchImpl?: typeof fetch): DynamicModule {
    return {
      module: CatalogCliModule,
      imports: [
        ConfigModule.forRoot(config),
        DatabaseModule,
        RedisModule,
        PlatformModule,
        JobsModule,
        SearchModule,
        CatalogCoreModule.register(fetchImpl ? { fetch: fetchImpl } : {}),
      ],
    };
  }
}
