import { Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { sql } from 'kysely';
import { KYSELY, type Db, type DbExecutor } from '../../../platform/database/database.js';
import type { DevicePlatform } from '../../../platform/database/schema.js';
import { Errors } from '../../../platform/http/problem.js';
import type { RequestMeta } from '../../../platform/http/request-meta.js';
import { VALKEY } from '../../../platform/redis/redis.module.js';
import { SettingsService } from '../../../platform/settings/settings.service.js';
import { AuditService } from '../../audit/audit.service.js';
import { generateOpaqueToken, hashOpaqueToken } from '../domain/opaque-token.js';
import {
  ACCESS_TOKEN_TTL_SECONDS,
  REFRESH_TOKEN_TTL_SECONDS,
  SESSION_MAX_AGE_SECONDS,
} from '../identity.constants.js';
import { AccessTokenService } from './access-token.service.js';

export interface DeviceInput {
  id?: string;
  name?: string;
  platform?: DevicePlatform;
}

export interface IssuedTokens {
  userId: string;
  sessionId: string;
  deviceId: string;
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresIn: number;
  refreshTokenExpiresIn: number;
}

const revokedKey = (sessionId: string) => `auth:revoked-session:${sessionId}`;

function describeDevice(userAgent: string | null): string {
  if (!userAgent) return 'Dispositivo desconhecido';
  const browser = /Edg\//.test(userAgent)
    ? 'Edge'
    : /Firefox\//.test(userAgent)
      ? 'Firefox'
      : /Chrome\//.test(userAgent)
        ? 'Chrome'
        : /Safari\//.test(userAgent)
          ? 'Safari'
          : null;
  const os = /Android/.test(userAgent)
    ? 'Android'
    : /iPhone|iPad/.test(userAgent)
      ? 'iOS'
      : /Windows/.test(userAgent)
        ? 'Windows'
        : /Mac OS X/.test(userAgent)
          ? 'macOS'
          : /Linux/.test(userAgent)
            ? 'Linux'
            : null;
  return [browser, os].filter(Boolean).join(' em ') || 'Navegador';
}

/**
 * Sessões com refresh token opaco rotativo e detecção de reuso:
 * se um refresh token já usado for apresentado de novo, a sessão inteira é encerrada.
 */
@Injectable()
export class SessionService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(VALKEY) private readonly redis: Redis,
    private readonly settings: SettingsService,
    private readonly accessTokens: AccessTokenService,
    private readonly audit: AuditService,
  ) {}

  /** Cria a sessão dentro da transação recebida. Retorna também as sessões encerradas por limite. */
  async create(
    trx: DbExecutor,
    userId: string,
    device: DeviceInput,
    meta: RequestMeta,
  ): Promise<{ tokens: IssuedTokens; evicted: string[] }> {
    const deviceId = await this.resolveDevice(trx, userId, device, meta);

    const max = await this.settings.get('auth.max_sessions_per_user', trx);
    const active = await trx
      .selectFrom('sessions')
      .select('id')
      .where('user_id', '=', userId)
      .where('revoked_at', 'is', null)
      .where('expires_at', '>', sql<Date>`now()`)
      .orderBy('last_used_at', 'asc')
      .execute();
    const evicted = active.slice(0, Math.max(0, active.length - max + 1)).map((s) => s.id);
    if (evicted.length) await this.markRevokedInDb(trx, evicted, 'session_limit');

    const session = await trx
      .insertInto('sessions')
      .values({
        user_id: userId,
        device_id: deviceId,
        ip: meta.ip,
        user_agent: meta.userAgent,
        expires_at: new Date(Date.now() + SESSION_MAX_AGE_SECONDS * 1000),
      })
      .returning(['id', 'expires_at'])
      .executeTakeFirstOrThrow();

    const tokens = await this.issue(trx, userId, session.id, deviceId, session.expires_at);
    return { tokens, evicted };
  }

  async refresh(refreshToken: string, meta: RequestMeta): Promise<IssuedTokens> {
    const hash = hashOpaqueToken(refreshToken);
    const result = await this.db.transaction().execute(async (trx) => {
      const row = await trx
        .selectFrom('refresh_tokens as rt')
        .innerJoin('sessions as s', 's.id', 'rt.session_id')
        .innerJoin('users as u', 'u.id', 's.user_id')
        .select([
          'rt.id as tokenId',
          'rt.used_at',
          'rt.expires_at as tokenExpiresAt',
          's.id as sessionId',
          's.user_id as userId',
          's.device_id as deviceId',
          's.revoked_at',
          's.expires_at as sessionExpiresAt',
          'u.status',
        ])
        .where('rt.token_hash', '=', hash)
        .forUpdate()
        .executeTakeFirst();

      if (!row) return { error: 'invalid' as const };
      if (row.used_at) {
        // Reuso: o token pode ter sido roubado. Encerra a sessão para todos os portadores.
        if (!row.revoked_at) {
          await this.markRevokedInDb(trx, [row.sessionId], 'refresh_token_reuse');
          await this.audit.record(
            {
              actorUserId: row.userId,
              action: 'auth.refresh_token_reused',
              entityType: 'session',
              entityId: row.sessionId,
              meta,
            },
            trx,
          );
        }
        return { error: 'reused' as const, sessionId: row.sessionId };
      }
      const now = Date.now();
      if (
        row.revoked_at ||
        row.status !== 'active' ||
        row.tokenExpiresAt.getTime() <= now ||
        row.sessionExpiresAt.getTime() <= now
      ) {
        return { error: 'invalid' as const };
      }

      await trx
        .updateTable('refresh_tokens')
        .set({ used_at: new Date() })
        .where('id', '=', row.tokenId)
        .execute();
      await trx
        .updateTable('sessions')
        .set({ last_used_at: new Date(), ip: meta.ip, user_agent: meta.userAgent })
        .where('id', '=', row.sessionId)
        .execute();
      await trx
        .updateTable('devices')
        .set({ last_seen_at: new Date(), last_ip: meta.ip })
        .where('id', '=', row.deviceId)
        .execute();
      const tokens = await this.issue(
        trx,
        row.userId,
        row.sessionId,
        row.deviceId,
        row.sessionExpiresAt,
      );
      return { tokens };
    });

    if ('error' in result) {
      if (result.error === 'reused') await this.publishRevocations([result.sessionId]);
      throw Errors.unauthorized('Sessão expirada. Entre novamente.');
    }
    return result.tokens;
  }

  async listForUser(userId: string) {
    return this.db
      .selectFrom('sessions as s')
      .innerJoin('devices as d', 'd.id', 's.device_id')
      .select([
        's.id',
        's.created_at',
        's.last_used_at',
        's.expires_at',
        's.ip',
        's.user_agent',
        'd.id as device_id',
        'd.name as device_name',
        'd.platform as device_platform',
      ])
      .where('s.user_id', '=', userId)
      .where('s.revoked_at', 'is', null)
      .where('s.expires_at', '>', sql<Date>`now()`)
      .orderBy('s.last_used_at', 'desc')
      .execute();
  }

  /** Encerra uma sessão do usuário. Retorna false se ela não existir ou já estiver encerrada. */
  async revokeForUser(
    trx: DbExecutor,
    userId: string,
    sessionId: string,
    reason: string,
  ): Promise<boolean> {
    const rows = await trx
      .updateTable('sessions')
      .set({ revoked_at: new Date(), revoked_reason: reason })
      .where('id', '=', sessionId)
      .where('user_id', '=', userId)
      .where('revoked_at', 'is', null)
      .returning('id')
      .execute();
    return rows.length > 0;
  }

  /** Encerra todas as sessões ativas do usuário (exceto, opcionalmente, uma). Retorna os ids. */
  async revokeAllForUser(
    trx: DbExecutor,
    userId: string,
    reason: string,
    exceptSessionId?: string,
  ): Promise<string[]> {
    let q = trx
      .updateTable('sessions')
      .set({ revoked_at: new Date(), revoked_reason: reason })
      .where('user_id', '=', userId)
      .where('revoked_at', 'is', null);
    if (exceptSessionId) q = q.where('id', '!=', exceptSessionId);
    const rows = await q.returning('id').execute();
    return rows.map((r) => r.id);
  }

  /**
   * Publica as revogações no Valkey para que tokens de acesso ainda válidos sejam recusados
   * imediatamente. Chamar somente depois do commit da transação.
   */
  async publishRevocations(sessionIds: string[]): Promise<void> {
    if (!sessionIds.length) return;
    const pipeline = this.redis.pipeline();
    for (const id of sessionIds) pipeline.set(revokedKey(id), '1', 'EX', ACCESS_TOKEN_TTL_SECONDS);
    await pipeline.exec();
  }

  async isRevoked(sessionId: string): Promise<boolean> {
    return (await this.redis.exists(revokedKey(sessionId))) === 1;
  }

  private async markRevokedInDb(trx: DbExecutor, ids: string[], reason: string) {
    await trx
      .updateTable('sessions')
      .set({ revoked_at: new Date(), revoked_reason: reason })
      .where('id', 'in', ids)
      .where('revoked_at', 'is', null)
      .execute();
  }

  private async resolveDevice(
    trx: DbExecutor,
    userId: string,
    device: DeviceInput,
    meta: RequestMeta,
  ): Promise<string> {
    if (device.id) {
      const existing = await trx
        .updateTable('devices')
        .set({
          last_seen_at: new Date(),
          last_ip: meta.ip,
          user_agent: meta.userAgent,
          ...(device.name ? { name: device.name } : {}),
        })
        .where('id', '=', device.id)
        .where('user_id', '=', userId)
        .returning('id')
        .executeTakeFirst();
      if (existing) return existing.id;
    }
    const created = await trx
      .insertInto('devices')
      .values({
        user_id: userId,
        name: device.name ?? describeDevice(meta.userAgent),
        platform: device.platform ?? 'web',
        user_agent: meta.userAgent,
        last_ip: meta.ip,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    return created.id;
  }

  private async issue(
    trx: DbExecutor,
    userId: string,
    sessionId: string,
    deviceId: string,
    sessionExpiresAt: Date,
  ): Promise<IssuedTokens> {
    const { token, hash } = generateOpaqueToken();
    const expiresAt = new Date(
      Math.min(Date.now() + REFRESH_TOKEN_TTL_SECONDS * 1000, sessionExpiresAt.getTime()),
    );
    await trx
      .insertInto('refresh_tokens')
      .values({ session_id: sessionId, token_hash: hash, expires_at: expiresAt })
      .execute();
    return {
      userId,
      sessionId,
      deviceId,
      accessToken: await this.accessTokens.sign({ userId, sessionId }),
      refreshToken: token,
      accessTokenExpiresIn: ACCESS_TOKEN_TTL_SECONDS,
      refreshTokenExpiresIn: Math.floor((expiresAt.getTime() - Date.now()) / 1000),
    };
  }
}
