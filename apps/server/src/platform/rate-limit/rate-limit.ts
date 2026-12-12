import {
  Inject,
  Injectable,
  SetMetadata,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import type { Redis } from 'ioredis';
import { Errors } from '../http/problem.js';
import { VALKEY } from '../redis/redis.module.js';

export interface RateLimitRule {
  /** Identificador do limite (ex.: "auth.login"). */
  name: string;
  limit: number;
  windowSeconds: number;
}

const RATE_LIMIT_KEY = 'openstream:rate-limit';

/** Limita requisições por IP em janela fixa, armazenada no Valkey (vale para várias instâncias). */
export const RateLimit = (...rules: RateLimitRule[]) => SetMetadata(RATE_LIMIT_KEY, rules);

@Injectable()
export class RateLimiter {
  constructor(@Inject(VALKEY) private readonly redis: Redis) {}

  /** Consome uma unidade; retorna os segundos de espera se o limite foi excedido. */
  async consume(rule: RateLimitRule, subject: string): Promise<number | null> {
    const key = `rl:${rule.name}:${subject}`;
    const [[, count], [, ttl]] = (await this.redis.multi().incr(key).ttl(key).exec()) as [
      [null, number],
      [null, number],
    ];
    if (ttl < 0) await this.redis.expire(key, rule.windowSeconds);
    return count > rule.limit ? Math.max(ttl, 1) : null;
  }

  async reset(rule: RateLimitRule, subject: string): Promise<void> {
    await this.redis.del(`rl:${rule.name}:${subject}`);
  }
}

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly limiter: RateLimiter,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const rules = this.reflector.getAllAndOverride<RateLimitRule[] | undefined>(RATE_LIMIT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!rules?.length) return true;

    const req = context.switchToHttp().getRequest<Request>();
    const subject = req.ip ?? 'unknown';
    for (const rule of rules) {
      const retryAfter = await this.limiter.consume(rule, subject);
      if (retryAfter !== null) {
        context.switchToHttp().getResponse<Response>().setHeader('Retry-After', String(retryAfter));
        throw Errors.tooManyRequests(retryAfter);
      }
    }
    return true;
  }
}
