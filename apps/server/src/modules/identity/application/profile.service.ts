import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { KYSELY, type Db } from '../../../platform/database/database.js';
import type { Profile, SubtitleMode } from '../../../platform/database/schema.js';
import { AppError, Errors } from '../../../platform/http/problem.js';
import type { RequestMeta } from '../../../platform/http/request-meta.js';
import { RateLimiter } from '../../../platform/rate-limit/rate-limit.js';
import { SettingsService } from '../../../platform/settings/settings.service.js';
import { AuditService } from '../../audit/audit.service.js';
import { PasswordHasher } from './password-hasher.js';

export interface ProfileInput {
  name?: string;
  avatar?: string;
  isKids?: boolean;
  maxMaturityRatingId?: string | null;
  preferredLocale?: string | null;
  /** Preferências do player (Fase 14): `null` = idioma original / idioma do perfil. */
  audioLanguage?: string | null;
  subtitleMode?: SubtitleMode;
  subtitleLanguage?: string | null;
  autoplayNext?: boolean;
  /** Consentimento para usar a navegação nas recomendações (ADR 0040); nunca em perfil infantil. */
  browseSignals?: boolean;
  /** String de 4 a 6 dígitos para definir; null para remover. */
  pin?: string | null;
}

const PIN_RULE = { name: 'profile.pin', limit: 5, windowSeconds: 15 * 60 };

export function toProfileView(p: Profile) {
  return {
    id: p.id,
    name: p.name,
    avatar: p.avatar,
    isKids: p.is_kids,
    maxMaturityRatingId: p.max_maturity_rating_id,
    preferredLocale: p.preferred_locale,
    playback: {
      audioLanguage: p.audio_language,
      subtitleMode: p.subtitle_mode,
      subtitleLanguage: p.subtitle_language,
      autoplayNext: p.autoplay_next,
    },
    browseSignals: p.browse_signals_enabled,
    hasPin: p.pin_hash !== null,
    createdAt: p.created_at,
  };
}

const isUniqueViolation = (error: unknown) =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === '23505';

@Injectable()
export class ProfileService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    private readonly settings: SettingsService,
    private readonly hasher: PasswordHasher,
    private readonly limiter: RateLimiter,
    private readonly audit: AuditService,
  ) {}

  async list(userId: string) {
    const rows = await this.db
      .selectFrom('profiles')
      .selectAll()
      .where('user_id', '=', userId)
      .orderBy('created_at')
      .execute();
    return rows.map(toProfileView);
  }

  async create(userId: string, input: ProfileInput & { name: string }, meta: RequestMeta) {
    this.assertKidsRule(input);
    this.assertBrowseRule(input.isKids ?? false, input.browseSignals);
    const pinHash = input.pin ? await this.hasher.hash(input.pin) : null;
    return this.withNameGuard(() =>
      this.db.transaction().execute(async (trx) => {
        // Bloqueia a linha do usuário para que o limite de perfis valha sob concorrência.
        await trx.selectFrom('users').select('id').where('id', '=', userId).forUpdate().execute();
        const max = await this.settings.get('profiles.max_per_account', trx);
        const { count } = await trx
          .selectFrom('profiles')
          .select((eb) => eb.fn.countAll<string>().as('count'))
          .where('user_id', '=', userId)
          .executeTakeFirstOrThrow();
        if (Number(count) >= max) {
          throw Errors.conflict(
            'PROFILE_LIMIT_REACHED',
            `Limite de ${max} perfis por conta atingido.`,
          );
        }
        const profile = await trx
          .insertInto('profiles')
          .values({
            user_id: userId,
            name: input.name.trim(),
            ...(input.avatar ? { avatar: input.avatar } : {}),
            is_kids: input.isKids ?? false,
            max_maturity_rating_id: input.maxMaturityRatingId ?? null,
            preferred_locale: input.preferredLocale ?? null,
            audio_language: input.audioLanguage ?? null,
            ...(input.subtitleMode ? { subtitle_mode: input.subtitleMode } : {}),
            subtitle_language: input.subtitleLanguage ?? null,
            ...(input.autoplayNext !== undefined ? { autoplay_next: input.autoplayNext } : {}),
            ...(input.browseSignals
              ? { browse_signals_enabled: true, browse_signals_consent_at: new Date() }
              : {}),
            pin_hash: pinHash,
          })
          .returningAll()
          .executeTakeFirstOrThrow();
        await this.audit.record(
          {
            actorUserId: userId,
            action: 'profile.created',
            entityType: 'profile',
            entityId: profile.id,
            meta,
          },
          trx,
        );
        if (input.browseSignals) {
          await this.audit.record(
            {
              actorUserId: userId,
              action: 'profile.browse_signals_enabled',
              entityType: 'profile',
              entityId: profile.id,
              meta,
            },
            trx,
          );
        }
        return toProfileView(profile);
      }),
    );
  }

  async update(userId: string, profileId: string, input: ProfileInput, meta: RequestMeta) {
    const current = await this.get(userId, profileId);
    this.assertKidsRule({
      isKids: input.isKids ?? current.is_kids,
      maxMaturityRatingId:
        input.maxMaturityRatingId !== undefined
          ? input.maxMaturityRatingId
          : current.max_maturity_rating_id,
    });
    const isKids = input.isKids ?? current.is_kids;
    this.assertBrowseRule(isKids, input.browseSignals);
    // Virar perfil infantil retira o consentimento (e apaga os sinais, abaixo).
    const browse = isKids ? false : (input.browseSignals ?? current.browse_signals_enabled);
    const browseChanged = browse !== current.browse_signals_enabled;
    // Mudanças que alteram o que pode ser recomendado: recalcula na próxima home.
    const recsChanged =
      browseChanged ||
      (input.isKids !== undefined && input.isKids !== current.is_kids) ||
      (input.maxMaturityRatingId !== undefined &&
        input.maxMaturityRatingId !== current.max_maturity_rating_id);
    const changes = {
      ...(browseChanged
        ? {
            browse_signals_enabled: browse,
            browse_signals_consent_at: browse ? new Date() : null,
          }
        : {}),
      ...(recsChanged ? { recs_computed_at: null } : {}),
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      ...(input.avatar !== undefined ? { avatar: input.avatar } : {}),
      ...(input.isKids !== undefined ? { is_kids: input.isKids } : {}),
      ...(input.maxMaturityRatingId !== undefined
        ? { max_maturity_rating_id: input.maxMaturityRatingId }
        : {}),
      ...(input.preferredLocale !== undefined ? { preferred_locale: input.preferredLocale } : {}),
      ...(input.audioLanguage !== undefined ? { audio_language: input.audioLanguage } : {}),
      ...(input.subtitleMode !== undefined ? { subtitle_mode: input.subtitleMode } : {}),
      ...(input.subtitleLanguage !== undefined
        ? { subtitle_language: input.subtitleLanguage }
        : {}),
      ...(input.autoplayNext !== undefined ? { autoplay_next: input.autoplayNext } : {}),
      ...(input.pin !== undefined
        ? { pin_hash: input.pin === null ? null : await this.hasher.hash(input.pin) }
        : {}),
    };
    if (!Object.keys(changes).length) return toProfileView(current);

    return this.withNameGuard(() =>
      this.db.transaction().execute(async (trx) => {
        const profile = await trx
          .updateTable('profiles')
          .set(changes)
          .where('id', '=', profileId)
          .where('user_id', '=', userId)
          .returningAll()
          .executeTakeFirstOrThrow();
        await this.audit.record(
          {
            actorUserId: userId,
            action: 'profile.updated',
            entityType: 'profile',
            entityId: profileId,
            // Registra quais campos mudaram, nunca os valores do PIN.
            metadata: { fields: Object.keys(input) },
            meta,
          },
          trx,
        );
        if (browseChanged) {
          // Revogar apaga na hora os sinais de navegação guardados.
          if (!browse) {
            await trx
              .deleteFrom('profile_browse_signals')
              .where('profile_id', '=', profileId)
              .execute();
          }
          await this.audit.record(
            {
              actorUserId: userId,
              action: browse ? 'profile.browse_signals_enabled' : 'profile.browse_signals_disabled',
              entityType: 'profile',
              entityId: profileId,
              meta,
            },
            trx,
          );
        }
        return toProfileView(profile);
      }),
    );
  }

  async remove(userId: string, profileId: string, meta: RequestMeta) {
    await this.get(userId, profileId);
    await this.db.transaction().execute(async (trx) => {
      await trx.selectFrom('users').select('id').where('id', '=', userId).forUpdate().execute();
      const { count } = await trx
        .selectFrom('profiles')
        .select((eb) => eb.fn.countAll<string>().as('count'))
        .where('user_id', '=', userId)
        .executeTakeFirstOrThrow();
      if (Number(count) <= 1) {
        throw Errors.conflict('LAST_PROFILE', 'A conta precisa ter ao menos um perfil.');
      }
      await trx
        .deleteFrom('profiles')
        .where('id', '=', profileId)
        .where('user_id', '=', userId)
        .execute();
      await this.audit.record(
        {
          actorUserId: userId,
          action: 'profile.deleted',
          entityType: 'profile',
          entityId: profileId,
          meta,
        },
        trx,
      );
    });
  }

  /**
   * Seleciona o perfil ativo da sessão, exigindo o PIN quando houver. O perfil ativo fica no
   * servidor: é ele que define o filtro de classificação indicativa do catálogo.
   */
  async select(userId: string, sessionId: string, profileId: string, pin: string | undefined) {
    const profile = await this.get(userId, profileId);
    if (profile.pin_hash) {
      const subject = `${userId}:${profileId}`;
      const retryAfter = await this.limiter.consume(PIN_RULE, subject);
      if (retryAfter !== null) throw Errors.tooManyRequests(retryAfter);
      if (!pin || !(await this.hasher.verify(profile.pin_hash, pin))) {
        throw new AppError(HttpStatus.FORBIDDEN, 'INVALID_PIN', 'PIN incorreto.');
      }
      await this.limiter.reset(PIN_RULE, subject);
    }
    await this.db
      .updateTable('sessions')
      .set({ active_profile_id: profile.id })
      .where('id', '=', sessionId)
      .where('user_id', '=', userId)
      .execute();
    return toProfileView(profile);
  }

  async maturityRatings() {
    return this.db
      .selectFrom('maturity_ratings')
      .select(['id', 'system', 'code', 'min_age', 'label'])
      .orderBy('system')
      .orderBy('sort_order')
      .execute();
  }

  private async get(userId: string, profileId: string): Promise<Profile> {
    const profile = await this.db
      .selectFrom('profiles')
      .selectAll()
      .where('id', '=', profileId)
      .where('user_id', '=', userId)
      .executeTakeFirst();
    if (!profile) throw Errors.notFound('Perfil não encontrado.');
    return profile;
  }

  private assertBrowseRule(isKids: boolean, browseSignals: boolean | undefined) {
    if (isKids && browseSignals) {
      throw Errors.badRequest(
        'KIDS_PROFILE_NO_BROWSE_SIGNALS',
        'Perfis infantis não usam sinais de navegação nas recomendações.',
      );
    }
  }

  private assertKidsRule(input: Pick<ProfileInput, 'isKids' | 'maxMaturityRatingId'>) {
    if (input.isKids && !input.maxMaturityRatingId) {
      throw Errors.badRequest(
        'KIDS_PROFILE_NEEDS_RATING',
        'Perfis infantis precisam de uma classificação indicativa máxima.',
      );
    }
  }

  private async withNameGuard<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw Errors.conflict('PROFILE_NAME_TAKEN', 'Já existe um perfil com este nome.');
      }
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === '23503'
      ) {
        throw Errors.badRequest('INVALID_MATURITY_RATING', 'Classificação indicativa inválida.');
      }
      throw error;
    }
  }
}
