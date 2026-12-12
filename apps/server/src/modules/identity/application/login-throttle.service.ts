import { Inject, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Redis } from 'ioredis';
import { VALKEY } from '../../../platform/redis/redis.module.js';
import { LOGIN_LOCK_WINDOW_SECONDS, LOGIN_MAX_FAILURES } from '../identity.constants.js';

/**
 * Proteção contra força bruta por conta (complementa o limite por IP):
 * após N falhas na janela, novas tentativas para o mesmo e-mail são recusadas até a janela expirar.
 */
@Injectable()
export class LoginThrottleService {
  constructor(@Inject(VALKEY) private readonly redis: Redis) {}

  private key(email: string) {
    return `auth:login-fail:${createHash('sha256').update(email).digest('hex')}`;
  }

  /** Retorna os segundos restantes de bloqueio, ou null se pode tentar. */
  async lockedFor(email: string): Promise<number | null> {
    const key = this.key(email);
    const [count, ttl] = await Promise.all([this.redis.get(key), this.redis.ttl(key)]);
    return Number(count ?? 0) >= LOGIN_MAX_FAILURES ? Math.max(ttl, 1) : null;
  }

  async registerFailure(email: string): Promise<void> {
    const key = this.key(email);
    const count = await this.redis.incr(key);
    if (count === 1) await this.redis.expire(key, LOGIN_LOCK_WINDOW_SECONDS);
  }

  async clear(email: string): Promise<void> {
    await this.redis.del(this.key(email));
  }
}
