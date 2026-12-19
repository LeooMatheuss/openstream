import { createHmac, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { KYSELY, type Db } from '../../../platform/database/database.js';
import { Errors } from '../../../platform/http/problem.js';
import type { RequestMeta } from '../../../platform/http/request-meta.js';
import { SettingsService } from '../../../platform/settings/settings.service.js';
import { AuditService } from '../../audit/audit.service.js';
import {
  DEFAULT_WEIGHTS,
  recommendationWeightsSchema,
  resolveWeights,
} from '../domain/recommendation-weights.js';
import { RecommendationService } from './recommendations.service.js';

/** Um título só entra na exportação de treino se ao menos tantos perfis interagiram com ele. */
export const TRAINING_MIN_PROFILES = 5;
/** Janela das origens de reprodução (as sessões ficam 30 dias). */
const ORIGIN_DAYS = 30;

/**
 * Painel das recomendações (ADR 0040): situação do cálculo, origem das reproduções (só totais),
 * pesos, exclusões e a exportação anonimizada para treino. Nunca mostra as recomendações de um
 * perfil específico.
 */
@Injectable()
export class RecommendationsAdminService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly recommendations: RecommendationService,
  ) {}

  async overview() {
    const [profiles, coverage, published, origins, exclusions, weights] = await Promise.all([
      this.db
        .selectFrom('profiles')
        .select([
          sql<number>`count(*)::int`.as('total'),
          sql<number>`count(*) FILTER (WHERE recs_computed_at IS NOT NULL)::int`.as('computed'),
          sql<number>`count(*) FILTER (WHERE recs_stale_at IS NOT NULL)::int`.as('stale'),
          sql<number>`count(*) FILTER (WHERE browse_signals_enabled)::int`.as('consenting'),
          sql<Date | null>`max(recs_computed_at)`.as('lastComputedAt'),
        ])
        .executeTakeFirstOrThrow(),
      this.db
        .selectFrom('profile_recommendations')
        .select([
          sql<number>`count(DISTINCT title_id)::int`.as('titles'),
          sql<number>`count(DISTINCT profile_id)::int`.as('profiles'),
        ])
        .executeTakeFirstOrThrow(),
      this.db
        .selectFrom('titles')
        .select(sql<number>`count(*)::int`.as('n'))
        .where('status', '=', 'published')
        .executeTakeFirstOrThrow(),
      this.db
        .selectFrom('playback_sessions')
        .select([
          'origin',
          sql<number>`count(*)::int`.as('plays'),
          sql<number>`count(DISTINCT profile_id)::int`.as('profiles'),
        ])
        .where('started_at', '>', sql<Date>`now() - make_interval(days => ${ORIGIN_DAYS})`)
        .groupBy('origin')
        .orderBy('plays', 'desc')
        .execute(),
      this.exclusions(),
      this.recommendations.weights(),
    ]);
    return {
      profiles: {
        total: profiles.total,
        computed: profiles.computed,
        withRecommendations: coverage.profiles,
        stale: profiles.stale,
        consenting: profiles.consenting,
        lastComputedAt: profiles.lastComputedAt,
      },
      coverage: { recommendedTitles: coverage.titles, publishedTitles: published.n },
      origins: origins.map((o) => ({ origin: o.origin, plays: o.plays, profiles: o.profiles })),
      originDays: ORIGIN_DAYS,
      exclusions,
      weights,
      defaults: DEFAULT_WEIGHTS,
    };
  }

  /** Grava os pesos (o que não vier volta ao padrão) e agenda o recálculo de todos. */
  async setWeights(input: unknown, actorUserId: string, meta: RequestMeta) {
    const parsed = recommendationWeightsSchema.safeParse(input);
    if (!parsed.success) {
      throw Errors.badRequest('INVALID_WEIGHTS', 'Pesos fora dos limites permitidos.');
    }
    await this.db.transaction().execute(async (trx) => {
      await this.settings.set('recommendations.weights', parsed.data, actorUserId, trx);
      await this.audit.record(
        {
          actorUserId,
          action: 'recommendations.weights_changed',
          entityType: 'system_setting',
          entityId: 'recommendations.weights',
          metadata: { value: parsed.data },
          meta,
        },
        trx,
      );
    });
    await this.recommendations.scheduleRefreshAll();
    return resolveWeights(parsed.data);
  }

  async exclusions() {
    const rows = await this.db
      .selectFrom('recommendation_exclusions as e')
      .innerJoin('titles as t', 't.id', 'e.title_id')
      .leftJoin('users as u', 'u.id', 'e.created_by')
      .select([
        'e.title_id as titleId',
        't.release_year as year',
        'e.reason',
        'u.display_name as createdBy',
        'e.created_at as createdAt',
      ])
      // Título em português, como no resto do painel; sem tradução, o original.
      .select((eb) =>
        eb.fn
          .coalesce(
            eb
              .selectFrom('title_localizations as l')
              .select('l.title')
              .whereRef('l.title_id', '=', 't.id')
              .orderBy(sql`l.locale = 'pt-BR'`, 'desc')
              .limit(1),
            't.original_title',
          )
          .as('title'),
      )
      .orderBy('e.created_at', 'desc')
      .execute();
    return rows;
  }

  async exclude(titleId: string, reason: string | null, actorUserId: string, meta: RequestMeta) {
    const title = await this.db
      .selectFrom('titles')
      .select('id')
      .where('id', '=', titleId)
      .executeTakeFirst();
    if (!title) throw Errors.notFound('Título não encontrado.');
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto('recommendation_exclusions')
        .values({ title_id: titleId, reason, created_by: actorUserId })
        .onConflict((oc) => oc.column('title_id').doUpdateSet({ reason }))
        .execute();
      // Sai das recomendações guardadas na hora (a leitura também filtra).
      await trx.deleteFrom('profile_recommendations').where('title_id', '=', titleId).execute();
      await this.audit.record(
        {
          actorUserId,
          action: 'recommendations.title_excluded',
          entityType: 'title',
          entityId: titleId,
          metadata: { reason },
          meta,
        },
        trx,
      );
    });
  }

  async include(titleId: string, actorUserId: string, meta: RequestMeta) {
    const result = await this.db
      .deleteFrom('recommendation_exclusions')
      .where('title_id', '=', titleId)
      .executeTakeFirst();
    if (!result.numDeletedRows) throw Errors.notFound('O título não está excluído.');
    await this.audit.record({
      actorUserId,
      action: 'recommendations.title_included',
      entityType: 'title',
      entityId: titleId,
      meta,
    });
  }

  async refreshAll(actorUserId: string, meta: RequestMeta) {
    await this.recommendations.scheduleRefreshAll();
    await this.audit.record({
      actorUserId,
      action: 'recommendations.refresh_requested',
      entityType: 'system',
      entityId: null,
      meta,
    });
  }

  /**
   * Interações para treinar um modelo no futuro, em JSON Lines. Só perfis que consentiram (nunca
   * infantis); o perfil vira um código feito com um segredo sorteado a cada exportação e
   * descartado (duas exportações não se cruzam); a data fica só na semana; só entram títulos com
   * interações de ao menos 5 perfis. Nada da conta (e-mail, nome, aparelho, IP) sai.
   */
  async trainingData(actorUserId: string, meta: RequestMeta) {
    const result = await sql<{ profile_id: string; title_id: string; event: string; week: string }>`
      WITH consented AS (
        SELECT id FROM profiles WHERE browse_signals_enabled AND NOT is_kids
      ),
      events AS (
        SELECT r.profile_id, r.title_id,
               CASE r.rating WHEN 2 THEN 'love' WHEN 1 THEN 'like' ELSE 'dislike' END AS event,
               r.updated_at AS at
          FROM title_ratings r JOIN consented c ON c.id = r.profile_id
        UNION ALL
        SELECT l.profile_id, l.title_id, 'list', l.added_at
          FROM profile_list_items l JOIN consented c ON c.id = l.profile_id
        UNION ALL
        SELECT g.profile_id, g.title_id,
               CASE WHEN bool_or(g.completed) THEN 'complete' ELSE 'start' END, max(g.updated_at)
          FROM playback_progress g JOIN consented c ON c.id = g.profile_id
         GROUP BY g.profile_id, g.title_id
        UNION ALL
        SELECT b.profile_id, b.title_id, b.kind::text, max(b.last_at)
          FROM profile_browse_signals b JOIN consented c ON c.id = b.profile_id
         GROUP BY b.profile_id, b.title_id, b.kind, date_trunc('week', b.day)
        UNION ALL
        SELECT n.profile_id, n.title_id, 'not_interested', n.created_at
          FROM profile_not_interested n JOIN consented c ON c.id = n.profile_id
      ),
      titles_ok AS (
        SELECT title_id FROM events GROUP BY title_id
        HAVING count(DISTINCT profile_id) >= ${TRAINING_MIN_PROFILES}::int
      )
      SELECT e.profile_id, e.title_id, e.event, to_char(date_trunc('week', e.at), 'IYYY-"W"IW') AS week
        FROM events e JOIN titles_ok USING (title_id)
    `.execute(this.db);

    const secret = randomBytes(32);
    const pseudonym = (id: string) =>
      createHmac('sha256', secret).update(id).digest('base64url').slice(0, 16);
    const lines = result.rows
      .map((r) => ({
        profile: pseudonym(r.profile_id),
        title: r.title_id,
        event: r.event,
        week: r.week,
      }))
      .sort(
        (a, b) =>
          a.week.localeCompare(b.week) ||
          a.profile.localeCompare(b.profile) ||
          a.title.localeCompare(b.title) ||
          a.event.localeCompare(b.event),
      )
      .map((r) => JSON.stringify(r));
    const summary = {
      events: lines.length,
      profiles: new Set(result.rows.map((r) => r.profile_id)).size,
      titles: new Set(result.rows.map((r) => r.title_id)).size,
    };
    await this.audit.record({
      actorUserId,
      action: 'recommendations.training_exported',
      entityType: 'system',
      entityId: null,
      metadata: summary,
      meta,
    });
    return { body: lines.length ? lines.join('\n') + '\n' : '', summary };
  }
}
