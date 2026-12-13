import { Inject, Injectable, Logger } from '@nestjs/common';
import { sql } from 'kysely';
import { APP_CONFIG, type AppConfig } from '../../../platform/config/config.js';
import { KYSELY, type Db } from '../../../platform/database/database.js';
import type { JobHandler } from '../../../platform/jobs/job.runner.js';
import type { RecurringJob } from '../../../platform/jobs/job.scheduler.js';
import { addDays, todayIn } from '../../licensing/domain/license-rules.js';

/** Agregados diários ficam 25 meses (comparação ano contra ano), sem dado pessoal. */
export const AGGREGATE_RETENTION_MONTHS = 25;
export const ROLLUP_JOB = 'stats.rollup';

/**
 * Consolida as sessões de reprodução em totais por dia (ADR 0025). O dia é o do fuso da instância.
 * Roda de hora em hora e recalcula hoje e ontem por inteiro (idempotente: apaga e regrava o dia),
 * porque as sessões brutas só ficam 30 dias e uma sessão iniciada ontem pode terminar hoje.
 */
@Injectable()
export class StatsRollup {
  private readonly logger = new Logger(StatsRollup.name);
  private readonly timeZone: string;

  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(APP_CONFIG) config: AppConfig,
  ) {
    this.timeZone = config.APP_TIME_ZONE;
  }

  handlers(): JobHandler[] {
    return [{ type: ROLLUP_JOB, leaseSeconds: 300, handle: () => this.rollupRecent() }];
  }

  recurring(): RecurringJob[] {
    return [{ type: ROLLUP_JOB, intervalMinutes: 60 }];
  }

  async rollupRecent(now = new Date()): Promise<void> {
    const today = todayIn(this.timeZone, now);
    await this.rollupDay(addDays(today, -1));
    await this.rollupDay(today);
    await this.purge();
  }

  /** Recalcula um dia (AAAA-MM-DD no fuso da instância). */
  async rollupDay(day: string): Promise<void> {
    const tz = this.timeZone;
    // Limites do dia local convertidos para instantes.
    const from = sql<Date>`(${day}::date)::timestamp AT TIME ZONE ${tz}`;
    const to = sql<Date>`(${day}::date + 1)::timestamp AT TIME ZONE ${tz}`;
    const watched = sql<number>`greatest(0, extract(epoch FROM coalesce(s.ended_at, s.last_heartbeat_at) - s.started_at))`;

    await this.db.transaction().execute(async (trx) => {
      await trx.deleteFrom('playback_daily_stats').where('day', '=', day).execute();
      await trx
        .insertInto('playback_daily_stats')
        .columns([
          'day',
          'subject_kind',
          'subject_id',
          'plays',
          'profiles',
          'watch_seconds',
          'avg_startup_ms',
          'rebuffer_plays',
          'error_plays',
        ])
        .expression(
          trx
            .selectFrom('playback_sessions as s')
            .select([
              sql<string>`${day}::date`.as('day'),
              sql<
                'title' | 'channel'
              >`CASE WHEN s.channel_id IS NULL THEN 'title' ELSE 'channel' END`.as('subject_kind'),
              sql<string>`coalesce(s.title_id, s.channel_id)`.as('subject_id'),
              sql<number>`count(*)::int`.as('plays'),
              sql<number>`count(DISTINCT s.profile_id)::int`.as('profiles'),
              sql<string>`round(sum(${watched}))::bigint`.as('watch_seconds'),
              sql<number | null>`round(avg(s.startup_ms))::int`.as('avg_startup_ms'),
              sql<number>`count(*) FILTER (WHERE s.rebuffer_count > 0)::int`.as('rebuffer_plays'),
              sql<number>`count(*) FILTER (WHERE s.error_code IS NOT NULL)::int`.as('error_plays'),
            ])
            .where('s.started_at', '>=', from)
            .where('s.started_at', '<', to)
            .groupBy(sql`coalesce(s.title_id, s.channel_id)`)
            .groupBy(sql`s.channel_id IS NULL`),
        )
        .execute();

      // Ativos = contas que deram play no dia; novos = cadastros do dia.
      await trx.deleteFrom('daily_activity').where('day', '=', day).execute();
      await trx
        .insertInto('daily_activity')
        .columns(['day', 'new_users', 'active_users', 'active_profiles', 'plays', 'watch_seconds'])
        .expression(
          trx.selectNoFrom([
            sql<string>`${day}::date`.as('day'),
            sql<number>`(SELECT count(*)::int FROM users u WHERE u.created_at >= ${from} AND u.created_at < ${to})`.as(
              'new_users',
            ),
            sql<number>`(SELECT count(DISTINCT s.user_id)::int FROM playback_sessions s WHERE s.started_at >= ${from} AND s.started_at < ${to})`.as(
              'active_users',
            ),
            sql<number>`(SELECT count(DISTINCT s.profile_id)::int FROM playback_sessions s WHERE s.started_at >= ${from} AND s.started_at < ${to})`.as(
              'active_profiles',
            ),
            sql<number>`(SELECT count(*)::int FROM playback_sessions s WHERE s.started_at >= ${from} AND s.started_at < ${to})`.as(
              'plays',
            ),
            sql<string>`(SELECT coalesce(round(sum(${watched})), 0)::bigint FROM playback_sessions s WHERE s.started_at >= ${from} AND s.started_at < ${to})`.as(
              'watch_seconds',
            ),
          ]),
        )
        .execute();
    });
  }

  async purge(): Promise<void> {
    const cutoff = sql<string>`(now() - make_interval(months => ${AGGREGATE_RETENTION_MONTHS}))::date`;
    await this.db.deleteFrom('playback_daily_stats').where('day', '<', cutoff).execute();
    await this.db.deleteFrom('daily_activity').where('day', '<', cutoff).execute();
  }
}
