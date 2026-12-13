import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { KYSELY, type Db } from '../../../platform/database/database.js';
import type { UserStatus } from '../../../platform/database/schema.js';
import { Errors } from '../../../platform/http/problem.js';
import type { RequestMeta } from '../../../platform/http/request-meta.js';
import { AuditService } from '../../audit/audit.service.js';
import { ADMIN_ROLE_KEY } from '../identity.constants.js';
import { AuthorizationService } from './authorization.service.js';
import { SessionService } from './session.service.js';

export interface UserListQuery {
  q?: string;
  status?: UserStatus;
  page: number;
  pageSize: number;
}

const escapeLike = (value: string) => value.replace(/[\\%_]/g, (c) => `\\${c}`);

@Injectable()
export class AdminUsersService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    private readonly sessions: SessionService,
    private readonly authz: AuthorizationService,
    private readonly audit: AuditService,
  ) {}

  async list(query: UserListQuery) {
    let base = this.db.selectFrom('users as u');
    if (query.status) base = base.where('u.status', '=', query.status);
    if (query.q) {
      const pattern = `%${escapeLike(query.q.trim())}%`;
      base = base.where((eb) =>
        eb.or([eb('u.email', 'ilike', pattern), eb('u.display_name', 'ilike', pattern)]),
      );
    }

    const [items, total] = await Promise.all([
      base
        .select([
          'u.id',
          'u.email',
          'u.display_name',
          'u.status',
          'u.email_verified_at',
          'u.last_login_at',
          'u.created_at',
          (eb) =>
            eb
              .selectFrom('user_roles as ur')
              .innerJoin('roles as r', 'r.id', 'ur.role_id')
              .select(sql<string[]>`coalesce(array_agg(r.key ORDER BY r.key), '{}')`.as('roles'))
              .whereRef('ur.user_id', '=', 'u.id')
              .as('roles'),
        ])
        .orderBy('u.created_at', 'desc')
        .orderBy('u.id', 'desc')
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize)
        .execute(),
      base.select((eb) => eb.fn.countAll<string>().as('total')).executeTakeFirstOrThrow(),
    ]);

    return {
      items: items.map((u) => ({ ...u, roles: u.roles ?? [] })),
      page: query.page,
      pageSize: query.pageSize,
      total: Number(total.total),
    };
  }

  async detail(userId: string) {
    const user = await this.db
      .selectFrom('users')
      .select([
        'id',
        'email',
        'display_name',
        'locale',
        'status',
        'blocked_reason',
        'email_verified_at',
        'last_login_at',
        'password_changed_at',
        'created_at',
        'updated_at',
        'deleted_at',
      ])
      .where('id', '=', userId)
      .executeTakeFirst();
    if (!user) throw Errors.notFound('Usuário não encontrado.');

    const [grants, sessions, profiles] = await Promise.all([
      this.authz.loadGrants(this.db, userId),
      this.sessions.listForUser(userId),
      this.db
        .selectFrom('profiles')
        .select(['id', 'name', 'is_kids', 'created_at'])
        .where('user_id', '=', userId)
        .orderBy('created_at')
        .execute(),
    ]);
    return { ...user, roles: grants.roles, permissions: grants.permissions, sessions, profiles };
  }

  async block(actorId: string, userId: string, reason: string, meta: RequestMeta) {
    if (actorId === userId) {
      throw Errors.badRequest('CANNOT_BLOCK_SELF', 'Você não pode bloquear a própria conta.');
    }
    const revoked = await this.db.transaction().execute(async (trx) => {
      const updated = await trx
        .updateTable('users')
        .set({ status: 'blocked', blocked_reason: reason })
        .where('id', '=', userId)
        .where('status', '=', 'active')
        .returning('id')
        .executeTakeFirst();
      if (!updated) throw Errors.notFound('Usuário ativo não encontrado.');
      const ids = await this.sessions.revokeAllForUser(trx, userId, 'account_blocked');
      await this.audit.record(
        {
          actorUserId: actorId,
          action: 'admin.user_blocked',
          entityType: 'user',
          entityId: userId,
          metadata: { reason },
          meta,
        },
        trx,
      );
      return ids;
    });
    await this.sessions.publishRevocations(revoked);
  }

  async unblock(actorId: string, userId: string, meta: RequestMeta) {
    await this.db.transaction().execute(async (trx) => {
      const updated = await trx
        .updateTable('users')
        .set({ status: 'active', blocked_reason: null })
        .where('id', '=', userId)
        .where('status', '=', 'blocked')
        .returning('id')
        .executeTakeFirst();
      if (!updated) throw Errors.notFound('Usuário bloqueado não encontrado.');
      await this.audit.record(
        {
          actorUserId: actorId,
          action: 'admin.user_unblocked',
          entityType: 'user',
          entityId: userId,
          meta,
        },
        trx,
      );
    });
  }

  async revokeSession(actorId: string, userId: string, sessionId: string, meta: RequestMeta) {
    await this.db.transaction().execute(async (trx) => {
      const ok = await this.sessions.revokeForUser(trx, userId, sessionId, 'revoked_by_admin');
      if (!ok) throw Errors.notFound('Sessão ativa não encontrada.');
      await this.audit.record(
        {
          actorUserId: actorId,
          action: 'admin.session_revoked',
          entityType: 'session',
          entityId: sessionId,
          metadata: { userId },
          meta,
        },
        trx,
      );
    });
    await this.sessions.publishRevocations([sessionId]);
  }

  /** Define o conjunto completo de funções do usuário. */
  async setRoles(actorId: string, userId: string, roleKeys: string[], meta: RequestMeta) {
    const keys = [...new Set(roleKeys)];
    await this.db.transaction().execute(async (trx) => {
      const user = await trx
        .selectFrom('users')
        .select('id')
        .where('id', '=', userId)
        .where('status', '!=', 'deleted')
        .executeTakeFirst();
      if (!user) throw Errors.notFound('Usuário não encontrado.');

      const roles = keys.length
        ? await trx.selectFrom('roles').select(['id', 'key']).where('key', 'in', keys).execute()
        : [];
      if (roles.length !== keys.length) {
        throw Errors.badRequest('UNKNOWN_ROLE', 'Uma ou mais funções não existem.');
      }

      const before = await this.authz.loadGrants(trx, userId);
      if (before.roles.includes(ADMIN_ROLE_KEY) && !keys.includes(ADMIN_ROLE_KEY)) {
        // Serializa remoções de administradores para não deixar o sistema sem nenhum.
        await sql`SELECT pg_advisory_xact_lock(hashtext('openstream:admin-role'))`.execute(trx);
        const { count } = await trx
          .selectFrom('user_roles as ur')
          .innerJoin('roles as r', 'r.id', 'ur.role_id')
          .innerJoin('users as u', 'u.id', 'ur.user_id')
          .select((eb) => eb.fn.countAll<string>().as('count'))
          .where('r.key', '=', ADMIN_ROLE_KEY)
          .where('u.status', '=', 'active')
          .executeTakeFirstOrThrow();
        if (Number(count) <= 1) {
          throw Errors.conflict('LAST_ADMIN', 'Não é possível remover o último administrador.');
        }
      }

      await trx.deleteFrom('user_roles').where('user_id', '=', userId).execute();
      if (roles.length) {
        await trx
          .insertInto('user_roles')
          .values(roles.map((r) => ({ user_id: userId, role_id: r.id, granted_by: actorId })))
          .execute();
      }
      await this.audit.record(
        {
          actorUserId: actorId,
          action: 'admin.user_roles_changed',
          entityType: 'user',
          entityId: userId,
          metadata: { before: before.roles, after: keys.sort() },
          meta,
        },
        trx,
      );
    });
    await this.authz.invalidate(userId);
    return this.detail(userId);
  }

  /** Catálogo de permissões (a matriz função × permissão no painel). */
  permissions() {
    return this.db
      .selectFrom('permissions')
      .select(['key', 'description'])
      .orderBy('key')
      .execute();
  }

  async roles() {
    const rows = await this.db
      .selectFrom('roles as r')
      .leftJoin('role_permissions as rp', 'rp.role_id', 'r.id')
      .select(['r.key', 'r.name', 'r.description', 'r.is_system', 'rp.permission_key'])
      .orderBy('r.key')
      .execute();
    const byKey = new Map<
      string,
      {
        key: string;
        name: string;
        description: string | null;
        isSystem: boolean;
        permissions: string[];
      }
    >();
    for (const row of rows) {
      const role = byKey.get(row.key) ?? {
        key: row.key,
        name: row.name,
        description: row.description,
        isSystem: row.is_system,
        permissions: [],
      };
      if (row.permission_key) role.permissions.push(row.permission_key);
      byKey.set(row.key, role);
    }
    return [...byKey.values()];
  }
}
