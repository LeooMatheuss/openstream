import { Inject, Injectable } from '@nestjs/common';
import { KYSELY, type Db } from '../../../platform/database/database.js';
import type { RequestMeta } from '../../../platform/http/request-meta.js';
import { AuditService } from '../../audit/audit.service.js';

/**
 * Cópia dos dados pessoais da conta em JSON (LGPD, art. 18, II e V: acesso e portabilidade).
 * Traz tudo o que o Open Stream guarda sobre o titular; nunca senha, PIN, tokens ou dados de outras
 * pessoas. Fica registrada na auditoria.
 */
@Injectable()
export class DataExportService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    private readonly audit: AuditService,
  ) {}

  async export(userId: string, meta: RequestMeta) {
    const db = this.db;
    const account = await db
      .selectFrom('users')
      .select([
        'email',
        'display_name as displayName',
        'locale',
        'email_verified_at as emailVerifiedAt',
        'last_login_at as lastLoginAt',
        'password_changed_at as passwordChangedAt',
        'created_at as createdAt',
      ])
      .where('id', '=', userId)
      .executeTakeFirstOrThrow();
    const roles = await db
      .selectFrom('user_roles as ur')
      .innerJoin('roles as r', 'r.id', 'ur.role_id')
      .select(['r.name as role', 'ur.granted_at as grantedAt'])
      .where('ur.user_id', '=', userId)
      .execute();

    const profileRows = await db
      .selectFrom('profiles')
      .leftJoin('maturity_ratings as m', 'm.id', 'profiles.max_maturity_rating_id')
      .select([
        'profiles.id',
        'profiles.name',
        'profiles.avatar',
        'profiles.is_kids as isKids',
        'm.label as maxMaturityRating',
        'profiles.preferred_locale as preferredLocale',
        'profiles.audio_language as audioLanguage',
        'profiles.subtitle_mode as subtitleMode',
        'profiles.subtitle_language as subtitleLanguage',
        'profiles.autoplay_next as autoplayNext',
        'profiles.browse_signals_enabled as browseSignals',
        'profiles.browse_signals_consent_at as browseSignalsConsentAt',
        'profiles.pin_hash',
        'profiles.created_at as createdAt',
      ])
      .where('profiles.user_id', '=', userId)
      .orderBy('profiles.created_at')
      .execute();

    const profiles = [];
    for (const { id, pin_hash, ...profile } of profileRows) {
      const [progress, myList, ratings, searches, browsingSignals, notInterested, recommendations] =
        await Promise.all([
          db
            .selectFrom('playback_progress as p')
            .innerJoin('titles as t', 't.id', 'p.title_id')
            .select([
              't.original_title as title',
              'p.season_number as season',
              'p.episode_number as episode',
              'p.position_seconds as positionSeconds',
              'p.duration_seconds as durationSeconds',
              'p.completed',
              'p.updated_at as updatedAt',
            ])
            .where('p.profile_id', '=', id)
            .orderBy('p.updated_at', 'desc')
            .execute(),
          db
            .selectFrom('profile_list_items as l')
            .innerJoin('titles as t', 't.id', 'l.title_id')
            .select(['t.original_title as title', 'l.added_at as addedAt'])
            .where('l.profile_id', '=', id)
            .orderBy('l.added_at', 'desc')
            .execute(),
          db
            .selectFrom('title_ratings as r')
            .innerJoin('titles as t', 't.id', 'r.title_id')
            .select(['t.original_title as title', 'r.rating', 'r.updated_at as updatedAt'])
            .where('r.profile_id', '=', id)
            .execute(),
          db
            .selectFrom('search_history')
            .select(['query', 'searched_at as searchedAt'])
            .where('profile_id', '=', id)
            .orderBy('searched_at', 'desc')
            .execute(),
          db
            .selectFrom('profile_browse_signals as b')
            .innerJoin('titles as t', 't.id', 'b.title_id')
            .select([
              't.original_title as title',
              'b.kind',
              'b.day',
              'b.count',
              'b.last_at as lastAt',
            ])
            .where('b.profile_id', '=', id)
            .orderBy('b.last_at', 'desc')
            .execute(),
          db
            .selectFrom('profile_not_interested as n')
            .innerJoin('titles as t', 't.id', 'n.title_id')
            .select(['t.original_title as title', 'n.created_at as createdAt'])
            .where('n.profile_id', '=', id)
            .execute(),
          db
            .selectFrom('profile_recommendations as r')
            .innerJoin('titles as t', 't.id', 'r.title_id')
            .select([
              't.original_title as title',
              'r.rank',
              'r.reason_kind as reason',
              'r.computed_at as computedAt',
            ])
            .where('r.profile_id', '=', id)
            .orderBy('r.rank')
            .execute(),
        ]);
      profiles.push({
        ...profile,
        hasPin: pin_hash !== null,
        progress,
        myList,
        ratings: ratings.map((r) => ({
          ...r,
          rating: r.rating >= 2 ? 'amei' : r.rating > 0 ? 'gostei' : 'não gostei',
        })),
        searches,
        browsingSignals,
        notInterested,
        recommendations,
      });
    }

    const [devices, sessions, playback, reports, activity] = await Promise.all([
      db
        .selectFrom('devices')
        .select([
          'name',
          'platform',
          'user_agent as userAgent',
          'last_ip as lastIp',
          'last_seen_at as lastSeenAt',
          'created_at as createdAt',
        ])
        .where('user_id', '=', userId)
        .execute(),
      db
        .selectFrom('sessions')
        .select([
          'ip',
          'user_agent as userAgent',
          'created_at as createdAt',
          'last_used_at as lastUsedAt',
          'expires_at as expiresAt',
          'revoked_at as revokedAt',
        ])
        .where('user_id', '=', userId)
        .orderBy('created_at', 'desc')
        .execute(),
      db
        .selectFrom('playback_sessions as s')
        .innerJoin('profiles as p', 'p.id', 's.profile_id')
        .innerJoin('titles as t', 't.id', 's.title_id')
        .select([
          'p.name as profile',
          't.original_title as title',
          's.season_number as season',
          's.episode_number as episode',
          's.started_at as startedAt',
          's.ended_at as endedAt',
        ])
        .where('s.user_id', '=', userId)
        .orderBy('s.started_at', 'desc')
        .execute(),
      db
        .selectFrom('moderation_reports as r')
        .leftJoin('titles as t', 't.id', 'r.title_id')
        .select([
          'r.kind',
          'r.reason',
          'r.status',
          't.original_title as title',
          'r.details',
          'r.created_at as createdAt',
        ])
        .where('r.reporter_user_id', '=', userId)
        .orderBy('r.created_at', 'desc')
        .execute(),
      db
        .selectFrom('audit_logs')
        .select(['occurred_at as occurredAt', 'action', 'ip', 'user_agent as userAgent'])
        .where('actor_user_id', '=', userId)
        .orderBy('occurred_at', 'desc')
        .execute(),
    ]);

    await this.audit.record({
      actorUserId: userId,
      action: 'account.data_exported',
      entityType: 'user',
      entityId: userId,
      meta,
    });

    return {
      generatedAt: new Date().toISOString(),
      account: { ...account, roles },
      profiles,
      devices,
      sessions,
      playback,
      reports,
      activity,
    };
  }
}
