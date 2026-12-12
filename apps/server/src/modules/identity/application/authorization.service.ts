import { Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { KYSELY, type Db, type DbExecutor } from '../../../platform/database/database.js';
import { VALKEY } from '../../../platform/redis/redis.module.js';

const CACHE_TTL_SECONDS = 60;
const cacheKey = (userId: string) => `authz:user:${userId}`;

export interface UserGrants {
  roles: string[];
  permissions: string[];
}

/** Funções e permissões efetivas do usuário, com cache curto no Valkey. */
@Injectable()
export class AuthorizationService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(VALKEY) private readonly redis: Redis,
  ) {}

  async grantsOf(userId: string): Promise<UserGrants> {
    const cached = await this.redis.get(cacheKey(userId));
    if (cached) return JSON.parse(cached) as UserGrants;

    const grants = await this.loadGrants(this.db, userId);
    await this.redis.set(cacheKey(userId), JSON.stringify(grants), 'EX', CACHE_TTL_SECONDS);
    return grants;
  }

  async loadGrants(db: DbExecutor, userId: string): Promise<UserGrants> {
    const rows = await db
      .selectFrom('user_roles as ur')
      .innerJoin('roles as r', 'r.id', 'ur.role_id')
      .leftJoin('role_permissions as rp', 'rp.role_id', 'r.id')
      .select(['r.key as role', 'rp.permission_key as permission'])
      .where('ur.user_id', '=', userId)
      .execute();
    return {
      roles: [...new Set(rows.map((r) => r.role))].sort(),
      permissions: [
        ...new Set(rows.map((r) => r.permission).filter((p): p is string => Boolean(p))),
      ].sort(),
    };
  }

  async hasPermissions(userId: string, required: string[]): Promise<boolean> {
    const { permissions } = await this.grantsOf(userId);
    return required.every((p) => permissions.includes(p));
  }

  async invalidate(userId: string): Promise<void> {
    await this.redis.del(cacheKey(userId));
  }
}
