import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { Redis } from 'ioredis';
import { APP_CONFIG, type AppConfig } from '../config/config.js';

/** Cliente Valkey (protocolo compatível com Redis). */
export const VALKEY = Symbol('VALKEY');

@Global()
@Module({
  providers: [
    {
      provide: VALKEY,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) =>
        new Redis(config.VALKEY_URL, { lazyConnect: true, maxRetriesPerRequest: 2 }),
    },
  ],
  exports: [VALKEY],
})
export class RedisModule implements OnApplicationShutdown {
  constructor(@Inject(VALKEY) private readonly redis: Redis) {}

  async onApplicationShutdown(): Promise<void> {
    if (this.redis.status !== 'end') await this.redis.quit().catch(() => undefined);
  }
}
