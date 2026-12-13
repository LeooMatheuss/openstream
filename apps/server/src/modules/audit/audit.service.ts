import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { KYSELY, type Db, type DbExecutor } from '../../platform/database/database.js';
import type { RequestMeta } from '../../platform/http/request-meta.js';
import { APP_CONFIG, type AppConfig } from '../../platform/config/config.js';

export interface AuditEntry {
  actorUserId: string | null;
  /** Formato "dominio.acao", ex.: "auth.login_succeeded". */
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
  meta?: Partial<RequestMeta>;
}

export interface AuditQuery {
  actorUserId?: string;
  entityType?: string;
  entityId?: string;
  action?: string;
  /** Período em dias locais da instância (AAAA-MM-DD, inclusivos). */
  from?: string;
  to?: string;
  /** Cursor: retorna eventos anteriores a este id (uuidv7, ordenável por tempo). */
  before?: string;
  limit: number;
}

/** Exportação da auditoria em CSV: até 10 mil linhas por arquivo (refine o período para mais). */
export const AUDIT_EXPORT_MAX = 10_000;

@Injectable()
export class AuditService {
  private readonly timeZone: string;

  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(APP_CONFIG) config: AppConfig,
  ) {
    this.timeZone = config.APP_TIME_ZONE;
  }

  /** Registra um evento. Passe a transação para que o registro seja atômico com a mudança. */
  async record(entry: AuditEntry, db: DbExecutor = this.db): Promise<void> {
    await db
      .insertInto('audit_logs')
      .values({
        actor_user_id: entry.actorUserId,
        action: entry.action,
        entity_type: entry.entityType,
        entity_id: entry.entityId ?? null,
        ip: entry.meta?.ip ?? null,
        user_agent: entry.meta?.userAgent ?? null,
        request_id: entry.meta?.requestId ?? null,
        metadata: JSON.stringify(entry.metadata ?? {}),
      })
      .execute();
  }

  async list(query: AuditQuery) {
    let q = this.db
      .selectFrom('audit_logs as a')
      .leftJoin('users as u', 'u.id', 'a.actor_user_id')
      .select([
        'a.id',
        'a.occurred_at',
        'a.actor_user_id',
        'u.email as actor_email',
        'a.action',
        'a.entity_type',
        'a.entity_id',
        'a.ip',
        'a.user_agent',
        'a.request_id',
        'a.metadata',
      ])
      .orderBy('a.id', 'desc')
      .limit(query.limit + 1);
    if (query.actorUserId) q = q.where('a.actor_user_id', '=', query.actorUserId);
    if (query.entityType) q = q.where('a.entity_type', '=', query.entityType);
    if (query.entityId) q = q.where('a.entity_id', '=', query.entityId);
    if (query.action) q = q.where('a.action', '=', query.action);
    if (query.before) q = q.where('a.id', '<', query.before);
    // Os limites do dia local viram instantes; a partição por mês é aproveitada pelo occurred_at.
    if (query.from) {
      q = q.where(
        'a.occurred_at',
        '>=',
        sql<Date>`(${query.from}::date)::timestamp AT TIME ZONE ${this.timeZone}`,
      );
    }
    if (query.to) {
      q = q.where(
        'a.occurred_at',
        '<',
        sql<Date>`(${query.to}::date + 1)::timestamp AT TIME ZONE ${this.timeZone}`,
      );
    }

    const rows = await q.execute();
    const items = rows.slice(0, query.limit);
    return {
      items,
      nextCursor: rows.length > query.limit ? (items.at(-1)?.id ?? null) : null,
    };
  }

  /** Garante partições para o mês atual e o próximo. Executado periodicamente pelo worker. */
  async ensurePartitions(): Promise<void> {
    await sql`SELECT ensure_audit_partition(now()::date)`.execute(this.db);
    await sql`SELECT ensure_audit_partition((now() + interval '1 month')::date)`.execute(this.db);
  }
}
