import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { APP_CONFIG, type AppConfig } from '../../../platform/config/config.js';
import { KYSELY, type Db, type DbExecutor } from '../../../platform/database/database.js';
import type { UserTokenPurpose } from '../../../platform/database/schema.js';
import { AppError, Errors } from '../../../platform/http/problem.js';
import type { RequestMeta } from '../../../platform/http/request-meta.js';
import { MailService } from '../../../platform/mail/mail.service.js';
import { SettingsService } from '../../../platform/settings/settings.service.js';
import { AuditService } from '../../audit/audit.service.js';
import { generateOpaqueToken, hashOpaqueToken, normalizeEmail } from '../domain/opaque-token.js';
import { passwordIssues } from '../domain/password-policy.js';
import {
  DEFAULT_ROLE_KEY,
  EMAIL_VERIFICATION_TTL_SECONDS,
  PASSWORD_RESET_TTL_SECONDS,
} from '../identity.constants.js';
import { LoginThrottleService } from './login-throttle.service.js';
import { PasswordHasher } from './password-hasher.js';
import { SessionService, type DeviceInput, type IssuedTokens } from './session.service.js';

export interface RegisterInput {
  email: string;
  password: string;
  displayName: string;
}

export function assertStrongPassword(password: string, email?: string): void {
  const issues = passwordIssues(password, email);
  if (issues.length) {
    throw Errors.badRequest('WEAK_PASSWORD', issues[0]!, [{ field: 'password', messages: issues }]);
  }
}

const isUniqueViolation = (error: unknown) =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === '23505';

@Injectable()
export class AuthService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly hasher: PasswordHasher,
    private readonly sessions: SessionService,
    private readonly throttle: LoginThrottleService,
    private readonly settings: SettingsService,
    private readonly mail: MailService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Cadastro. A resposta é a mesma para e-mail novo ou já cadastrado (evita enumeração de contas);
   * no segundo caso o titular recebe um aviso por e-mail.
   */
  async register(input: RegisterInput, meta: RequestMeta): Promise<void> {
    if (!(await this.settings.get('auth.registration_enabled'))) {
      throw new AppError(
        HttpStatus.FORBIDDEN,
        'REGISTRATION_DISABLED',
        'O cadastro de novas contas está desativado.',
      );
    }
    const email = normalizeEmail(input.email);
    const displayName = input.displayName.trim();
    assertStrongPassword(input.password, email);
    const passwordHash = await this.hasher.hash(input.password);

    try {
      await this.db.transaction().execute(async (trx) => {
        const existing = await trx
          .selectFrom('users')
          .select(['id', 'display_name', 'status'])
          .where('email', '=', email)
          .executeTakeFirst();
        if (existing) {
          if (existing.status === 'active')
            await this.notifyAlreadyRegistered(trx, email, existing);
          return;
        }

        const user = await trx
          .insertInto('users')
          .values({ email, password_hash: passwordHash, display_name: displayName })
          .returning('id')
          .executeTakeFirstOrThrow();
        await trx
          .insertInto('user_roles')
          .columns(['user_id', 'role_id'])
          .expression((eb) =>
            eb
              .selectFrom('roles')
              .select([eb.val(user.id).as('user_id'), 'id'])
              .where('key', '=', DEFAULT_ROLE_KEY),
          )
          .execute();
        await trx
          .insertInto('profiles')
          .values({ user_id: user.id, name: displayName.slice(0, 40) })
          .execute();
        await this.sendVerification(trx, user.id, email, displayName);
        await this.audit.record(
          {
            actorUserId: user.id,
            action: 'auth.registered',
            entityType: 'user',
            entityId: user.id,
            meta,
          },
          trx,
        );
      });
    } catch (error) {
      // Cadastro concorrente com o mesmo e-mail: mesma resposta do caso "já cadastrado".
      if (!isUniqueViolation(error)) throw error;
    }
  }

  async verifyEmail(token: string, meta: RequestMeta): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      const row = await this.consumeToken(trx, token, 'email_verification');
      await trx
        .updateTable('users')
        .set({ email_verified_at: sql<Date>`coalesce(email_verified_at, now())` })
        .where('id', '=', row.user_id)
        .execute();
      await this.audit.record(
        {
          actorUserId: row.user_id,
          action: 'auth.email_verified',
          entityType: 'user',
          entityId: row.user_id,
          meta,
        },
        trx,
      );
    });
  }

  async resendVerification(rawEmail: string): Promise<void> {
    const email = normalizeEmail(rawEmail);
    await this.db.transaction().execute(async (trx) => {
      const user = await trx
        .selectFrom('users')
        .select(['id', 'display_name'])
        .where('email', '=', email)
        .where('status', '=', 'active')
        .where('email_verified_at', 'is', null)
        .executeTakeFirst();
      if (user) await this.sendVerification(trx, user.id, email, user.display_name);
    });
  }

  async login(
    rawEmail: string,
    password: string,
    device: DeviceInput,
    meta: RequestMeta,
  ): Promise<IssuedTokens> {
    const email = normalizeEmail(rawEmail);
    const lockedFor = await this.throttle.lockedFor(email);
    if (lockedFor !== null) {
      throw new AppError(
        HttpStatus.TOO_MANY_REQUESTS,
        'ACCOUNT_TEMPORARILY_LOCKED',
        `Muitas tentativas sem sucesso. Tente novamente em ${Math.ceil(lockedFor / 60)} minuto(s) ou redefina sua senha.`,
      );
    }

    const user = await this.db
      .selectFrom('users')
      .select(['id', 'password_hash', 'status', 'email_verified_at'])
      .where('email', '=', email)
      .where('status', '!=', 'deleted')
      .executeTakeFirst();

    const valid = user?.password_hash
      ? await this.hasher.verify(user.password_hash, password)
      : (await this.hasher.verifyDummy(password), false);

    if (!user || !valid) {
      await this.throttle.registerFailure(email);
      await this.audit.record({
        actorUserId: user?.id ?? null,
        action: 'auth.login_failed',
        entityType: 'user',
        entityId: user?.id ?? null,
        metadata: { reason: user ? 'invalid_password' : 'unknown_account' },
        meta,
      });
      throw new AppError(
        HttpStatus.UNAUTHORIZED,
        'INVALID_CREDENTIALS',
        'E-mail ou senha incorretos.',
      );
    }
    await this.throttle.clear(email);

    if (user.status === 'blocked') {
      throw new AppError(
        HttpStatus.FORBIDDEN,
        'ACCOUNT_BLOCKED',
        'Esta conta está bloqueada. Entre em contato com o suporte.',
      );
    }
    if (!user.email_verified_at) {
      throw new AppError(
        HttpStatus.FORBIDDEN,
        'EMAIL_NOT_VERIFIED',
        'Confirme seu e-mail antes de entrar. Verifique sua caixa de entrada.',
      );
    }

    const rehash =
      user.password_hash && this.hasher.needsRehash(user.password_hash)
        ? await this.hasher.hash(password)
        : null;

    const { tokens, evicted } = await this.db.transaction().execute(async (trx) => {
      const created = await this.sessions.create(trx, user.id, device, meta);
      await trx
        .updateTable('users')
        .set({ last_login_at: new Date(), ...(rehash ? { password_hash: rehash } : {}) })
        .where('id', '=', user.id)
        .execute();
      await this.audit.record(
        {
          actorUserId: user.id,
          action: 'auth.login_succeeded',
          entityType: 'session',
          entityId: created.tokens.sessionId,
          metadata: created.evicted.length ? { evictedSessions: created.evicted } : {},
          meta,
        },
        trx,
      );
      return created;
    });
    await this.sessions.publishRevocations(evicted);
    return tokens;
  }

  refresh(refreshToken: string, meta: RequestMeta): Promise<IssuedTokens> {
    return this.sessions.refresh(refreshToken, meta);
  }

  async logout(userId: string, sessionId: string, meta: RequestMeta): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      await this.sessions.revokeForUser(trx, userId, sessionId, 'logout');
      await this.audit.record(
        {
          actorUserId: userId,
          action: 'auth.logout',
          entityType: 'session',
          entityId: sessionId,
          meta,
        },
        trx,
      );
    });
    await this.sessions.publishRevocations([sessionId]);
  }

  /** Sempre responde igual, exista ou não a conta. */
  async forgotPassword(rawEmail: string, meta: RequestMeta): Promise<void> {
    const email = normalizeEmail(rawEmail);
    await this.db.transaction().execute(async (trx) => {
      const user = await trx
        .selectFrom('users')
        .select(['id', 'display_name'])
        .where('email', '=', email)
        .where('status', '=', 'active')
        .executeTakeFirst();
      if (!user) return;
      const token = await this.createToken(
        trx,
        user.id,
        'password_reset',
        PASSWORD_RESET_TTL_SECONDS,
      );
      await this.mail.enqueue(trx, email, {
        template: 'reset-password',
        data: { name: user.display_name, link: this.webLink('/redefinir-senha', token) },
      });
      await this.audit.record(
        {
          actorUserId: user.id,
          action: 'auth.password_reset_requested',
          entityType: 'user',
          entityId: user.id,
          meta,
        },
        trx,
      );
    });
  }

  async resetPassword(token: string, password: string, meta: RequestMeta): Promise<void> {
    const result = await this.db.transaction().execute(async (trx) => {
      const row = await this.consumeToken(trx, token, 'password_reset');
      const user = await trx
        .selectFrom('users')
        .select(['id', 'email', 'display_name', 'status'])
        .where('id', '=', row.user_id)
        .executeTakeFirstOrThrow();
      if (user.status !== 'active') throw this.invalidToken();
      assertStrongPassword(password, user.email);

      await trx
        .updateTable('users')
        .set({
          password_hash: await this.hasher.hash(password),
          password_changed_at: new Date(),
          // Quem recebeu o link comprovou o acesso à caixa de e-mail.
          email_verified_at: sql<Date>`coalesce(email_verified_at, now())`,
        })
        .where('id', '=', user.id)
        .execute();
      const revoked = await this.sessions.revokeAllForUser(trx, user.id, 'password_reset');
      await this.mail.enqueue(trx, user.email, {
        template: 'password-changed',
        data: { name: user.display_name },
      });
      await this.audit.record(
        {
          actorUserId: user.id,
          action: 'auth.password_reset_completed',
          entityType: 'user',
          entityId: user.id,
          meta,
        },
        trx,
      );
      return { revoked, email: user.email };
    });
    await this.sessions.publishRevocations(result.revoked);
    await this.throttle.clear(result.email);
  }

  async changePassword(
    userId: string,
    sessionId: string,
    currentPassword: string,
    newPassword: string,
    meta: RequestMeta,
  ): Promise<void> {
    const user = await this.db
      .selectFrom('users')
      .select(['email', 'display_name', 'password_hash'])
      .where('id', '=', userId)
      .executeTakeFirstOrThrow();
    if (!user.password_hash || !(await this.hasher.verify(user.password_hash, currentPassword))) {
      throw new AppError(
        HttpStatus.BAD_REQUEST,
        'INVALID_CURRENT_PASSWORD',
        'A senha atual está incorreta.',
      );
    }
    assertStrongPassword(newPassword, user.email);
    const hash = await this.hasher.hash(newPassword);

    const revoked = await this.db.transaction().execute(async (trx) => {
      await trx
        .updateTable('users')
        .set({ password_hash: hash, password_changed_at: new Date() })
        .where('id', '=', userId)
        .execute();
      const ids = await this.sessions.revokeAllForUser(trx, userId, 'password_changed', sessionId);
      await this.mail.enqueue(trx, user.email, {
        template: 'password-changed',
        data: { name: user.display_name },
      });
      await this.audit.record(
        {
          actorUserId: userId,
          action: 'auth.password_changed',
          entityType: 'user',
          entityId: userId,
          meta,
        },
        trx,
      );
      return ids;
    });
    await this.sessions.publishRevocations(revoked);
  }

  private async sendVerification(trx: DbExecutor, userId: string, email: string, name: string) {
    const token = await this.createToken(
      trx,
      userId,
      'email_verification',
      EMAIL_VERIFICATION_TTL_SECONDS,
    );
    await this.mail.enqueue(trx, email, {
      template: 'verify-email',
      data: { name, link: this.webLink('/verificar-email', token) },
    });
  }

  private async notifyAlreadyRegistered(
    trx: DbExecutor,
    email: string,
    user: { display_name: string },
  ) {
    await this.mail.enqueue(trx, email, {
      template: 'already-registered',
      data: {
        name: user.display_name,
        loginLink: new URL('/entrar', this.config.WEB_PUBLIC_URL).toString(),
        resetLink: new URL('/esqueci-senha', this.config.WEB_PUBLIC_URL).toString(),
      },
    });
  }

  /** Cria um token de uso único, invalidando os anteriores do mesmo propósito. */
  private async createToken(
    trx: DbExecutor,
    userId: string,
    purpose: UserTokenPurpose,
    ttlSeconds: number,
  ): Promise<string> {
    await trx
      .updateTable('user_tokens')
      .set({ used_at: new Date() })
      .where('user_id', '=', userId)
      .where('purpose', '=', purpose)
      .where('used_at', 'is', null)
      .execute();
    const { token, hash } = generateOpaqueToken();
    await trx
      .insertInto('user_tokens')
      .values({
        user_id: userId,
        purpose,
        token_hash: hash,
        expires_at: new Date(Date.now() + ttlSeconds * 1000),
      })
      .execute();
    return token;
  }

  private async consumeToken(trx: DbExecutor, token: string, purpose: UserTokenPurpose) {
    const row = await trx
      .updateTable('user_tokens')
      .set({ used_at: new Date() })
      .where('token_hash', '=', hashOpaqueToken(token))
      .where('purpose', '=', purpose)
      .where('used_at', 'is', null)
      .where('expires_at', '>', sql<Date>`now()`)
      .returning(['user_id'])
      .executeTakeFirst();
    if (!row) throw this.invalidToken();
    return row;
  }

  private invalidToken() {
    return Errors.badRequest('INVALID_TOKEN', 'Este link é inválido ou expirou. Solicite um novo.');
  }

  private webLink(path: string, token: string): string {
    // O token vai no fragmento (#): não é enviado ao servidor web nem vaza no cabeçalho Referer.
    const url = new URL(path, this.config.WEB_PUBLIC_URL);
    url.hash = `token=${token}`;
    return url.toString();
  }
}
