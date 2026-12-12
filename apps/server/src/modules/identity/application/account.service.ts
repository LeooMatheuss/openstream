import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { KYSELY, type Db } from '../../../platform/database/database.js';
import { AppError, Errors } from '../../../platform/http/problem.js';
import type { RequestMeta } from '../../../platform/http/request-meta.js';
import { MailService } from '../../../platform/mail/mail.service.js';
import { AuditService } from '../../audit/audit.service.js';
import { AuthorizationService } from './authorization.service.js';
import { PasswordHasher } from './password-hasher.js';
import { SessionService } from './session.service.js';

@Injectable()
export class AccountService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    private readonly authz: AuthorizationService,
    private readonly hasher: PasswordHasher,
    private readonly sessions: SessionService,
    private readonly mail: MailService,
    private readonly audit: AuditService,
  ) {}

  async me(userId: string) {
    const user = await this.db
      .selectFrom('users')
      .select(['id', 'email', 'display_name', 'locale', 'email_verified_at', 'created_at'])
      .where('id', '=', userId)
      .where('status', '=', 'active')
      .executeTakeFirst();
    if (!user) throw Errors.unauthorized();
    const grants = await this.authz.grantsOf(userId);
    return {
      id: user.id,
      email: user.email,
      displayName: user.display_name,
      locale: user.locale,
      emailVerified: Boolean(user.email_verified_at),
      createdAt: user.created_at,
      roles: grants.roles,
      permissions: grants.permissions,
    };
  }

  async update(
    userId: string,
    input: { displayName?: string; locale?: string },
    meta: RequestMeta,
  ) {
    const changes = {
      ...(input.displayName !== undefined ? { display_name: input.displayName.trim() } : {}),
      ...(input.locale !== undefined ? { locale: input.locale } : {}),
    };
    if (Object.keys(changes).length) {
      await this.db.transaction().execute(async (trx) => {
        await trx.updateTable('users').set(changes).where('id', '=', userId).execute();
        await this.audit.record(
          {
            actorUserId: userId,
            action: 'account.updated',
            entityType: 'user',
            entityId: userId,
            metadata: { fields: Object.keys(input) },
            meta,
          },
          trx,
        );
      });
    }
    return this.me(userId);
  }

  /**
   * Exclusão da conta a pedido do titular (LGPD, art. 18, VI).
   * Os dados pessoais são removidos ou anonimizados imediatamente; a linha do usuário permanece
   * apenas como referência anônima da trilha de auditoria.
   */
  async deleteAccount(userId: string, password: string, meta: RequestMeta): Promise<void> {
    const user = await this.db
      .selectFrom('users')
      .select(['email', 'display_name', 'password_hash'])
      .where('id', '=', userId)
      .where('status', '=', 'active')
      .executeTakeFirst();
    if (!user?.password_hash || !(await this.hasher.verify(user.password_hash, password))) {
      throw new AppError(HttpStatus.BAD_REQUEST, 'INVALID_CURRENT_PASSWORD', 'Senha incorreta.');
    }

    const revoked = await this.db.transaction().execute(async (trx) => {
      const ids = await this.sessions.revokeAllForUser(trx, userId, 'account_deleted');
      await trx.deleteFrom('profiles').where('user_id', '=', userId).execute();
      await trx.deleteFrom('devices').where('user_id', '=', userId).execute();
      await trx.deleteFrom('user_tokens').where('user_id', '=', userId).execute();
      await trx.deleteFrom('user_roles').where('user_id', '=', userId).execute();
      await trx
        .updateTable('users')
        .set({
          email: `deleted-${userId}@deleted.invalid`,
          display_name: 'Conta excluída',
          password_hash: null,
          email_verified_at: null,
          blocked_reason: null,
          last_login_at: null,
          status: 'deleted',
          deleted_at: new Date(),
        })
        .where('id', '=', userId)
        .execute();
      await this.mail.enqueue(trx, user.email, {
        template: 'account-deleted',
        data: { name: user.display_name },
      });
      await this.audit.record(
        {
          actorUserId: userId,
          action: 'account.deleted',
          entityType: 'user',
          entityId: userId,
          meta,
        },
        trx,
      );
      return ids;
    });
    await this.sessions.publishRevocations(revoked);
    await this.authz.invalidate(userId);
  }
}
