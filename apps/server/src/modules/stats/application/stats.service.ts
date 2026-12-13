import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { APP_CONFIG, type AppConfig } from '../../../platform/config/config.js';
import { KYSELY, type Db } from '../../../platform/database/database.js';
import { LicenseService } from '../../licensing/application/license.service.js';
import { addDays, effectiveStatus, todayIn } from '../../licensing/domain/license-rules.js';
import { ModerationService } from '../../moderation/application/moderation.service.js';

/** Sessão sem batimento há mais de 2 min não conta como "assistindo agora" (batimento: 15 s). */
const LIVE_WINDOW = sql<Date>`now() - interval '2 minutes'`;
export const DASHBOARD_DAYS = 30;

/** Painel inicial e monitoramento da reprodução (ADR 0025). Leitura apenas. */
@Injectable()
export class StatsService {
  private readonly timeZone: string;
  private readonly locale: string;

  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(APP_CONFIG) config: AppConfig,
    private readonly licenses: LicenseService,
    private readonly moderation: ModerationService,
  ) {
    this.timeZone = config.APP_TIME_ZONE;
    this.locale = config.CATALOG_LANGUAGE;
  }

  async dashboard(now = new Date()) {
    const today = todayIn(this.timeZone, now);
    const since = addDays(today, -(DASHBOARD_DAYS - 1));
    const qualitySince = addDays(today, -6);

    const [streams, users, days, top, quality, licenseRows, channels, reports, pending] =
      await Promise.all([
        this.db
          .selectFrom('playback_sessions')
          .select([
            sql<string>`count(*) FILTER (WHERE channel_id IS NULL)`.as('titles'),
            sql<string>`count(*) FILTER (WHERE channel_id IS NOT NULL)`.as('channels'),
          ])
          .where('ended_at', 'is', null)
          .where('last_heartbeat_at', '>', LIVE_WINDOW)
          .executeTakeFirstOrThrow(),
        this.db
          .selectFrom('users')
          .select(({ fn }) => fn.countAll<string>().as('total'))
          .where('deleted_at', 'is', null)
          .executeTakeFirstOrThrow(),
        this.db
          .selectFrom('daily_activity')
          .selectAll()
          .where('day', '>=', since)
          .orderBy('day')
          .execute(),
        this.db
          .selectFrom('playback_daily_stats as d')
          .leftJoin('titles as t', (j) =>
            j.onRef('t.id', '=', 'd.subject_id').on('d.subject_kind', '=', 'title'),
          )
          .leftJoin('live_channels as c', (j) =>
            j.onRef('c.id', '=', 'd.subject_id').on('d.subject_kind', '=', 'channel'),
          )
          .select([
            'd.subject_kind',
            'd.subject_id',
            sql<string>`coalesce(c.name, (
            SELECT l.title FROM title_localizations l WHERE l.title_id = t.id AND l.locale = ${this.locale}
          ), t.original_title, '(removido)')`.as('name'),
            sql<string>`sum(d.plays)`.as('plays'),
            sql<string>`sum(d.watch_seconds)`.as('watch_seconds'),
          ])
          .where('d.day', '>=', since)
          .groupBy(['d.subject_kind', 'd.subject_id', 'c.name', 't.id', 't.original_title'])
          .orderBy(sql`sum(d.plays)`, 'desc')
          .limit(40)
          .execute(),
        this.db
          .selectFrom('playback_daily_stats')
          .select([
            sql<string>`coalesce(sum(plays), 0)`.as('plays'),
            sql<
              string | null
            >`round(sum(avg_startup_ms * plays)::numeric / nullif(sum(plays) FILTER (WHERE avg_startup_ms IS NOT NULL), 0))`.as(
              'avg_startup_ms',
            ),
            sql<string>`coalesce(sum(rebuffer_plays), 0)`.as('rebuffer_plays'),
            sql<string>`coalesce(sum(error_plays), 0)`.as('error_plays'),
          ])
          .where('day', '>=', qualitySince)
          .executeTakeFirstOrThrow(),
        this.db.selectFrom('licenses').select(['status', 'valid_until', 'restrictions']).execute(),
        this.db
          .selectFrom('live_channels')
          .select(['id', 'name', 'health', 'health_changed_at'])
          .where('status', '=', 'published')
          .where('health', 'in', ['offline', 'unstable'])
          .orderBy('name')
          .execute(),
        this.moderation.counts(),
        this.licenses.pending(),
      ]);

    const licensesByState: Record<string, number> = {};
    for (const l of licenseRows) {
      const state = effectiveStatus(
        { status: l.status, validUntil: l.valid_until, restrictions: l.restrictions },
        today,
      );
      licensesByState[state] = (licensesByState[state] ?? 0) + 1;
    }

    const byDay = new Map(days.map((d) => [d.day, d]));
    const series = Array.from({ length: DASHBOARD_DAYS }, (_, i) => {
      const day = addDays(since, i);
      const d = byDay.get(day);
      return {
        day,
        plays: d?.plays ?? 0,
        activeUsers: d?.active_users ?? 0,
        newUsers: d?.new_users ?? 0,
        watchSeconds: Number(d?.watch_seconds ?? 0),
      };
    });
    const plays7 = Number(quality.plays);
    const ratio = (n: string) => (plays7 ? Number(n) / plays7 : 0);
    const topOf = (kind: 'title' | 'channel') =>
      top
        .filter((t) => t.subject_kind === kind)
        .slice(0, 10)
        .map((t) => ({
          id: t.subject_id,
          name: t.name,
          plays: Number(t.plays),
          watchSeconds: Number(t.watch_seconds),
        }));

    return {
      today,
      timeZone: this.timeZone,
      days: DASHBOARD_DAYS,
      streamsNow: { titles: Number(streams.titles), channels: Number(streams.channels) },
      users: {
        total: Number(users.total),
        newInPeriod: series.reduce((a, d) => a + d.newUsers, 0),
      },
      series,
      topTitles: topOf('title'),
      topChannels: topOf('channel'),
      quality: {
        days: 7,
        plays: plays7,
        avgStartupMs: quality.avg_startup_ms === null ? null : Number(quality.avg_startup_ms),
        rebufferRatio: ratio(quality.rebuffer_plays),
        errorRatio: ratio(quality.error_plays),
      },
      licensesByState,
      licensePending: {
        expiring: pending.expiring.length,
        reviewOverdue: pending.reviewOverdue.length,
        suspended: pending.suspended.length,
        inReview: pending.inReview.length,
      },
      channelsAttention: channels.map((c) => ({
        id: c.id,
        name: c.name,
        health: c.health,
        since: c.health_changed_at,
      })),
      moderation: reports,
    };
  }

  /** Quem está assistindo agora (sem dado da conta) e os erros das últimas 24 h. */
  async monitoring() {
    const [sessions, errors] = await Promise.all([
      this.db
        .selectFrom('playback_sessions as s')
        .leftJoin('titles as t', 't.id', 's.title_id')
        .leftJoin('live_channels as c', 'c.id', 's.channel_id')
        .select([
          's.id',
          's.title_id',
          's.channel_id',
          's.season_number',
          's.episode_number',
          sql<string>`coalesce(c.name, (
            SELECT l.title FROM title_localizations l WHERE l.title_id = t.id AND l.locale = ${this.locale}
          ), t.original_title, '(removido)')`.as('name'),
          's.started_at',
          's.last_heartbeat_at',
          's.startup_ms',
          's.rebuffer_count',
          's.rebuffer_ms',
          's.bitrate_kbps',
          's.height',
          's.error_code',
        ])
        .where('s.ended_at', 'is', null)
        .where('s.last_heartbeat_at', '>', LIVE_WINDOW)
        .orderBy('s.started_at', 'desc')
        .limit(200)
        .execute(),
      this.db
        .selectFrom('playback_sessions')
        .select([
          'error_code',
          sql<string>`count(*)`.as('count'),
          sql<Date>`max(started_at)`.as('last_at'),
        ])
        .where('error_code', 'is not', null)
        .where('started_at', '>', sql<Date>`now() - interval '24 hours'`)
        .groupBy('error_code')
        .orderBy(sql`count(*)`, 'desc')
        .limit(20)
        .execute(),
    ]);
    return {
      sessions: sessions.map((s) => ({
        id: s.id,
        subject: s.channel_id
          ? { kind: 'channel', id: s.channel_id, name: s.name }
          : { kind: 'title', id: s.title_id!, name: s.name },
        seasonNumber: s.season_number,
        episodeNumber: s.episode_number,
        startedAt: s.started_at,
        lastHeartbeatAt: s.last_heartbeat_at,
        startupMs: s.startup_ms,
        rebufferCount: s.rebuffer_count,
        rebufferMs: s.rebuffer_ms,
        bitrateKbps: s.bitrate_kbps,
        height: s.height,
        errorCode: s.error_code,
      })),
      errors: errors.map((e) => ({
        code: e.error_code!,
        count: Number(e.count),
        lastAt: e.last_at,
      })),
    };
  }
}
