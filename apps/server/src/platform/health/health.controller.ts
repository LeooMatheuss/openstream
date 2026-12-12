import { Controller, Get, HttpCode, Inject, ServiceUnavailableException } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { sql } from 'kysely';
import type { Redis } from 'ioredis';
import { KYSELY, type Db } from '../database/database.js';
import { VALKEY } from '../redis/redis.module.js';
import { Public } from '../../modules/identity/http/auth.decorators.js';

@ApiExcludeController()
@Public()
@Controller('health')
export class HealthController {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(VALKEY) private readonly redis: Redis,
  ) {}

  /** O processo está de pé. */
  @Get('live')
  @HttpCode(200)
  live() {
    return { status: 'ok' };
  }

  /** O processo consegue atender: banco e Valkey respondem. */
  @Get('ready')
  async ready() {
    const checks = await Promise.allSettled([sql`SELECT 1`.execute(this.db), this.redis.ping()]);
    const [database, valkey] = checks.map((c) => (c.status === 'fulfilled' ? 'ok' : 'down'));
    if (database !== 'ok' || valkey !== 'ok') {
      throw new ServiceUnavailableException({ database, valkey });
    }
    return { status: 'ok', database, valkey };
  }
}
