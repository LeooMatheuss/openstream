import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { APP_CONFIG, type AppConfig } from '../../../platform/config/config.js';
import { KYSELY, type Db } from '../../../platform/database/database.js';
import { LicenseService } from '../../licensing/application/license.service.js';

/** Relatórios para exportar em CSV. Só agregados e dados de gestão — nada de contas de quem assiste. */
@Injectable()
export class ReportsService {
  private readonly locale: string;
  private readonly timeZone: string;

  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(APP_CONFIG) config: AppConfig,
    private readonly licenses: LicenseService,
  ) {
    this.locale = config.CATALOG_LANGUAGE;
    this.timeZone = config.APP_TIME_ZONE;
  }

  /** Reproduções por título ou canal no mês (AAAA-MM), a partir dos agregados diários. */
  async plays(month: string, kind: 'title' | 'channel') {
    const from = `${month}-01`;
    const rows = await this.db
      .selectFrom('playback_daily_stats as d')
      .leftJoin('titles as t', (j) =>
        j.onRef('t.id', '=', 'd.subject_id').on('d.subject_kind', '=', 'title'),
      )
      .leftJoin('live_channels as c', (j) =>
        j.onRef('c.id', '=', 'd.subject_id').on('d.subject_kind', '=', 'channel'),
      )
      .select([
        'd.subject_id',
        sql<string>`coalesce(c.name, (
          SELECT l.title FROM title_localizations l WHERE l.title_id = t.id AND l.locale = ${this.locale}
        ), t.original_title, '(removido)')`.as('name'),
        sql<string>`sum(d.plays)`.as('plays'),
        sql<string>`max(d.profiles)`.as('peak_daily_profiles'),
        sql<string>`sum(d.watch_seconds)`.as('watch_seconds'),
        sql<
          string | null
        >`round(sum(d.avg_startup_ms * d.plays)::numeric / nullif(sum(d.plays) FILTER (WHERE d.avg_startup_ms IS NOT NULL), 0))`.as(
          'avg_startup_ms',
        ),
        sql<string>`sum(d.rebuffer_plays)`.as('rebuffer_plays'),
        sql<string>`sum(d.error_plays)`.as('error_plays'),
      ])
      .where('d.subject_kind', '=', kind)
      .where('d.day', '>=', from)
      .where('d.day', '<', sql<string>`(${from}::date + interval '1 month')::date`)
      .groupBy(['d.subject_id', 'c.name', 't.id', 't.original_title'])
      .orderBy(sql`sum(d.plays)`, 'desc')
      .execute();
    return {
      header: [
        'month',
        `${kind}_id`,
        'name',
        'plays',
        'peak_daily_profiles',
        'watch_hours',
        'avg_startup_ms',
        'rebuffer_plays',
        'error_plays',
      ],
      rows: rows.map((r) => [
        month,
        r.subject_id,
        r.name,
        Number(r.plays),
        Number(r.peak_daily_profiles),
        Math.round(Number(r.watch_seconds) / 36) / 100,
        r.avg_startup_ms === null ? null : Number(r.avg_startup_ms),
        Number(r.rebuffer_plays),
        Number(r.error_plays),
      ]),
    };
  }

  /** Licenças vencendo (30 dias), com revisão atrasada, suspensas ou aguardando revisão. */
  async licensePending() {
    const p = await this.licenses.pending();
    const groups = [
      ['expiring', p.expiring],
      ['review_overdue', p.reviewOverdue],
      ['suspended', p.suspended],
      ['in_review', p.inReview],
    ] as const;
    return {
      header: [
        'situation',
        'license_id',
        'subject_kind',
        'subject_id',
        'subject_name',
        'licensor',
        'status',
        'valid_until',
        'review_due_on',
      ],
      rows: groups.flatMap(([situation, items]) =>
        items.map((i) => [
          situation,
          i.id,
          i.subject.kind,
          i.subject.id,
          i.subject.name,
          i.licensor,
          i.status,
          i.validUntil,
          i.reviewDueOn,
        ]),
      ),
    };
  }

  /** Denúncias e pedidos de retirada criados no período (dias locais), sem dados de quem denunciou. */
  async moderation(from: string, to: string) {
    const rows = await this.db
      .selectFrom('moderation_reports as r')
      .leftJoin('titles as t', 't.id', 'r.title_id')
      .leftJoin('live_channels as c', 'c.id', 'r.channel_id')
      .select([
        'r.id',
        'r.kind',
        'r.reason',
        'r.status',
        'r.title_id',
        'r.channel_id',
        sql<string>`coalesce(c.name, (
          SELECT l.title FROM title_localizations l WHERE l.title_id = t.id AND l.locale = ${this.locale}
        ), t.original_title, '(removido)')`.as('name'),
        'r.created_at',
        'r.confirmed_at',
        'r.due_at',
        'r.resolved_at',
        'r.action',
        'r.interim',
      ])
      .where('r.status', '<>', 'unconfirmed')
      .where(
        'r.created_at',
        '>=',
        sql<Date>`(${from}::date)::timestamp AT TIME ZONE ${this.timeZone}`,
      )
      .where(
        'r.created_at',
        '<',
        sql<Date>`(${to}::date + 1)::timestamp AT TIME ZONE ${this.timeZone}`,
      )
      .orderBy('r.created_at')
      .limit(50_000)
      .execute();
    return {
      header: [
        'id',
        'kind',
        'reason',
        'status',
        'subject_kind',
        'subject_id',
        'subject_name',
        'created_at',
        'confirmed_at',
        'due_at',
        'resolved_at',
        'resolved_on_time',
        'action',
        'interim',
      ],
      rows: rows.map((r) => [
        r.id,
        r.kind,
        r.reason,
        r.status,
        r.title_id ? 'title' : 'channel',
        r.title_id ?? r.channel_id,
        r.name,
        r.created_at,
        r.confirmed_at,
        r.due_at,
        r.resolved_at,
        r.resolved_at && r.due_at ? r.resolved_at <= r.due_at : null,
        r.action,
        r.interim,
      ]),
    };
  }
}
