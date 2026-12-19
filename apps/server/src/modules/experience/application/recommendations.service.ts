import { Inject, Injectable, Logger } from '@nestjs/common';
import { sql, type RawBuilder } from 'kysely';
import { APP_CONFIG, type AppConfig } from '../../../platform/config/config.js';
import { KYSELY, type Db, type DbExecutor } from '../../../platform/database/database.js';
import type { RecommendationReason } from '../../../platform/database/schema.js';
import type { JobHandler } from '../../../platform/jobs/job.runner.js';
import type { RecurringJob } from '../../../platform/jobs/job.scheduler.js';
import { JobsService } from '../../../platform/jobs/jobs.service.js';
import { SettingsService } from '../../../platform/settings/settings.service.js';
import type { Viewer } from '../../identity/application/viewer.service.js';
import {
  chooseReason,
  diversify,
  type FeatureReasonKind,
  type SeedReasonKind,
} from '../domain/recommendation-ranking.js';
import { resolveWeights, type RecommendationWeights } from '../domain/recommendation-weights.js';

export const REFRESH_JOB = 'recommendations.refresh';
export const REFRESH_ALL_JOB = 'recommendations.refresh-all';
/** Recomendações guardadas por perfil (três fileiras). */
export const STORED_PER_PROFILE = 60;
/** Candidatos avaliados antes da diversidade. */
const POOL_SIZE = 300;
/** Elenco considerado: as primeiras posições dos créditos. */
const MAIN_CAST = 5;
/** Perfis "ativos" para o recálculo noturno. */
const ACTIVE_DAYS = 30;

const FEATURE_KINDS: Record<string, FeatureReasonKind> = {
  p: 'person',
  s: 'studio',
  f: 'franchise',
  c: 'collection',
};

export interface StoredRecommendation {
  titleId: string;
  isNew: boolean;
  reason: { kind: RecommendationReason; ref: string } | null;
}

interface ProfileContext {
  profileId: string;
  maxAge: number | null;
  browseSignals: boolean;
}

/**
 * Recomendações v2 (ADR 0040), calculadas no PostgreSQL e guardadas por perfil com o motivo.
 *
 * Sinais do perfil (avaliações, lista, reprodução e, com consentimento, navegação) perdem força com
 * o tempo; viram pesos sobre características dos títulos (gêneros, pessoas, estúdios, tags,
 * franquia, coleção, idioma, anime). Lançamentos recentes ganham um bônus; a ordem final limita
 * títulos do mesmo grupo por fileira. O worker recalcula pouco depois de um sinal novo e toda noite.
 */
@Injectable()
export class RecommendationService {
  private readonly logger = new Logger(RecommendationService.name);
  private readonly refreshDelayMs: number;

  constructor(
    @Inject(KYSELY) private readonly db: Db,
    private readonly settings: SettingsService,
    private readonly jobs: JobsService,
    @Inject(APP_CONFIG) config: AppConfig,
  ) {
    this.refreshDelayMs = config.RECOMMENDATIONS_REFRESH_DELAY_SECONDS * 1000;
  }

  handlers(): JobHandler[] {
    return [
      {
        type: REFRESH_JOB,
        leaseSeconds: 120,
        handle: async (payload) => {
          const profileId = String(payload.profileId);
          // Limpa a marcação antes de calcular: um sinal que chegar durante o cálculo marca de novo.
          const row = await this.db
            .updateTable('profiles')
            .set({ recs_stale_at: null })
            .where('id', '=', profileId)
            .returning('id')
            .executeTakeFirst();
          if (row) await this.refresh(profileId);
        },
      },
      {
        type: REFRESH_ALL_JOB,
        leaseSeconds: 3600,
        handle: async () => {
          await this.refreshActive();
        },
      },
    ];
  }

  recurring(): RecurringJob[] {
    return [{ type: REFRESH_ALL_JOB, intervalMinutes: 24 * 60 }];
  }

  /**
   * Marca as recomendações do perfil como desatualizadas e agenda o recálculo. Só a primeira
   * marcação agenda: as seguintes, até o recálculo, não escrevem nada.
   */
  async markStale(profileId: string, db: DbExecutor = this.db): Promise<void> {
    const row = await db
      .updateTable('profiles')
      .set({ recs_stale_at: new Date() })
      .where('id', '=', profileId)
      .where('recs_stale_at', 'is', null)
      .returning('id')
      .executeTakeFirst();
    if (!row) return;
    await this.jobs.enqueue(
      REFRESH_JOB,
      { profileId },
      { runAt: new Date(Date.now() + this.refreshDelayMs) },
      db,
    );
  }

  /** Agenda o recálculo de todos os perfis ativos (botão do painel, mudança de pesos). */
  async scheduleRefreshAll(): Promise<void> {
    await this.jobs.enqueue(REFRESH_ALL_JOB, {}, { dedupeKey: `${REFRESH_ALL_JOB}@${Date.now()}` });
  }

  async weights(): Promise<RecommendationWeights> {
    return resolveWeights(await this.settings.get('recommendations.weights'));
  }

  /** Recalcula os perfis usados nos últimos 30 dias e os que ficaram marcados. */
  async refreshActive(): Promise<number> {
    const since = sql<Date>`now() - make_interval(days => ${ACTIVE_DAYS})`;
    const rows = await this.db
      .selectFrom('profiles as p')
      .select('p.id')
      .where((eb) =>
        eb.or([
          eb('p.recs_stale_at', 'is not', null),
          eb.exists(
            eb
              .selectFrom('sessions as s')
              .select('s.id')
              .whereRef('s.active_profile_id', '=', 'p.id')
              .where('s.last_used_at', '>', since),
          ),
          eb.exists(
            eb
              .selectFrom('playback_progress as g')
              .select('g.id')
              .whereRef('g.profile_id', '=', 'p.id')
              .where('g.updated_at', '>', since),
          ),
        ]),
      )
      .execute();
    for (const { id } of rows) {
      try {
        await this.db
          .updateTable('profiles')
          .set({ recs_stale_at: null })
          .where('id', '=', id)
          .execute();
        await this.refresh(id);
      } catch (error) {
        this.logger.error({ err: error, profileId: id }, 'Falha ao recalcular recomendações');
      }
    }
    return rows.length;
  }

  /** Calcula e guarda as recomendações do perfil (substitui as anteriores). */
  async refresh(profileId: string): Promise<number> {
    const profile = await this.db
      .selectFrom('profiles as p')
      .leftJoin('maturity_ratings as m', 'm.id', 'p.max_maturity_rating_id')
      .select(['p.id', 'p.browse_signals_enabled', 'm.min_age'])
      .where('p.id', '=', profileId)
      .executeTakeFirst();
    if (!profile) return 0;
    const weights = await this.weights();
    const context: ProfileContext = {
      profileId,
      maxAge: profile.min_age,
      browseSignals: profile.browse_signals_enabled,
    };
    const rows = await this.score(context, weights, null, POOL_SIZE);
    const ranked = diversify(
      rows.map((r) => ({
        titleId: r.title_id,
        score: Number(r.score),
        isNew: r.is_new,
        groups: [
          r.genres ? `g:${r.genres}` : null,
          r.franchise ? `f:${r.franchise}` : null,
          r.collection_id ? `c:${r.collection_id}` : null,
        ].filter((g): g is string => g !== null),
        reason: chooseReason({
          score: Number(r.raw),
          feature:
            r.feature && FEATURE_KINDS[r.feature[0]!]
              ? {
                  kind: FEATURE_KINDS[r.feature[0]!]!,
                  ref: r.feature.slice(1),
                  contribution: Number(r.contribution),
                }
              : null,
          seed: r.seed_id && r.seed_reason ? { kind: r.seed_reason, titleId: r.seed_id } : null,
        }),
      })),
      weights.maxPerGroup,
    ).slice(0, STORED_PER_PROFILE);

    await this.db.transaction().execute(async (trx) => {
      await trx.deleteFrom('profile_recommendations').where('profile_id', '=', profileId).execute();
      if (ranked.length) {
        await trx
          .insertInto('profile_recommendations')
          .values(
            ranked.map((r, i) => ({
              profile_id: profileId,
              title_id: r.titleId,
              rank: i + 1,
              score: r.score,
              is_new: r.isNew,
              reason_kind: r.reason?.kind ?? null,
              reason_ref: r.reason?.ref ?? null,
            })),
          )
          .execute();
      }
      await trx
        .updateTable('profiles')
        .set({ recs_computed_at: new Date() })
        .where('id', '=', profileId)
        .execute();
    });
    return ranked.length;
  }

  /**
   * Recomendações guardadas do perfil, sem o que ele marcou depois do cálculo (lista, avaliação,
   * reprodução, "não me interessa") e sem as exclusões do painel. Um perfil que nunca teve cálculo,
   * ou que tem sinais novos e nenhuma recomendação guardada, é calculado na hora.
   */
  async forProfile(viewer: Viewer): Promise<StoredRecommendation[]> {
    const profile = await this.db
      .selectFrom('profiles as p')
      .select([
        'p.recs_computed_at',
        'p.recs_stale_at',
        (eb) =>
          eb
            .exists(
              eb
                .selectFrom('profile_recommendations as r')
                .select('r.title_id')
                .whereRef('r.profile_id', '=', 'p.id'),
            )
            .as('has_stored'),
      ])
      .where('p.id', '=', viewer.profileId)
      .executeTakeFirst();
    // Nunca calculado, ou com sinais novos e nada guardado (o perfil acabou de começar): calcula
    // na hora, para a primeira sessão já ter recomendações. O resto espera o worker.
    if (
      profile &&
      (profile.recs_computed_at === null || (profile.recs_stale_at !== null && !profile.has_stored))
    ) {
      await this.refresh(viewer.profileId);
    }
    const p = viewer.profileId;
    const rows = await this.db
      .selectFrom('profile_recommendations as r')
      .select(['r.title_id', 'r.is_new', 'r.reason_kind', 'r.reason_ref'])
      .where('r.profile_id', '=', p)
      .where(
        'r.title_id',
        'not in',
        sql<string>`(
          SELECT title_id FROM title_ratings WHERE profile_id = ${p}
          UNION SELECT title_id FROM profile_list_items WHERE profile_id = ${p}
          UNION SELECT title_id FROM playback_progress WHERE profile_id = ${p}
          UNION SELECT title_id FROM profile_not_interested WHERE profile_id = ${p}
          UNION SELECT title_id FROM recommendation_exclusions)`,
      )
      .orderBy('r.rank')
      .execute();
    return rows.map((r) => ({
      titleId: r.title_id,
      isNew: r.is_new,
      reason: r.reason_kind && r.reason_ref ? { kind: r.reason_kind, ref: r.reason_ref } : null,
    }));
  }

  /** Parecidos com um título específico (fileira "Porque você assistiu …"), calculado na hora. */
  async similarTo(viewer: Viewer, titleId: string, limit: number): Promise<string[]> {
    const profile = await this.db
      .selectFrom('profiles')
      .select('browse_signals_enabled')
      .where('id', '=', viewer.profileId)
      .executeTakeFirst();
    const rows = await this.score(
      {
        profileId: viewer.profileId,
        maxAge: viewer.maxAge,
        browseSignals: profile?.browse_signals_enabled ?? false,
      },
      await this.weights(),
      titleId,
      limit,
    );
    return rows.map((r) => r.title_id);
  }

  /** Título mais recente que o perfil assistiu e não marcou como "não gostei". */
  async lastWatched(viewer: Viewer): Promise<string | null> {
    const row = await this.db
      .selectFrom('playback_progress as p')
      .select('p.title_id')
      .where('p.profile_id', '=', viewer.profileId)
      .where((eb) =>
        eb.not(
          eb.exists(
            eb
              .selectFrom('title_ratings as r')
              .select('r.title_id')
              .whereRef('r.title_id', '=', 'p.title_id')
              .where('r.profile_id', '=', viewer.profileId)
              .where('r.rating', '<', 0),
          ),
        ),
      )
      .orderBy('p.updated_at', 'desc')
      .limit(1)
      .executeTakeFirst();
    return row?.title_id ?? null;
  }

  /**
   * Pontua os candidatos. Com `seedTitleId`, a única semente é esse título (peso 1); sem ele, as
   * sementes são os sinais do perfil, com o decaimento. Fora dos candidatos: o que o perfil já
   * avaliou, guardou, começou ou marcou "não me interessa", as exclusões do painel e o que está
   * acima da classificação do perfil.
   */
  private async score(
    profile: ProfileContext,
    w: RecommendationWeights,
    seedTitleId: string | null,
    limit: number,
  ) {
    const p = profile.profileId;
    const s = w.signals;
    const f = w.features;
    const num = (n: number) => sql<number>`${n}::float8`;
    const signals: RawBuilder<unknown> = sql`
      SELECT title_id,
             CASE rating WHEN 2 THEN ${num(s.loved)} WHEN 1 THEN ${num(s.liked)} ELSE ${num(s.disliked)} END AS weight,
             updated_at AS at,
             CASE rating WHEN 2 THEN 'loved' WHEN 1 THEN 'liked' END AS reason,
             CASE rating WHEN 2 THEN 1 WHEN 1 THEN 2 ELSE 9 END AS prio
        FROM title_ratings WHERE profile_id = ${p}
      UNION ALL
      SELECT title_id, ${num(s.listed)}, added_at, 'listed', 4
        FROM profile_list_items WHERE profile_id = ${p}
      UNION ALL
      SELECT title_id, CASE WHEN bool_or(completed) THEN ${num(s.completed)} ELSE ${num(s.started)} END,
             max(updated_at), 'watched', 3
        FROM playback_progress WHERE profile_id = ${p} GROUP BY title_id
      UNION ALL
      SELECT title_id,
             least(count(*), 3) * CASE kind WHEN 'view' THEN ${num(s.viewed)}
                                            WHEN 'trailer' THEN ${num(s.trailer)}
                                            ELSE ${num(s.searchClick)} END,
             max(last_at), 'viewed', 5
        FROM profile_browse_signals
       WHERE profile_id = ${p} AND ${profile.browseSignals}::boolean
       GROUP BY title_id, kind`;
    const seeds =
      seedTitleId === null
        ? sql`
          SELECT title_id,
                 sum(weight * power(0.5, greatest(0, extract(epoch FROM now() - at)) / 86400.0
                                         / ${w.halfLifeDays}::float8)) AS weight,
                 (array_agg(reason ORDER BY prio) FILTER (WHERE reason IS NOT NULL))[1] AS reason
            FROM raw GROUP BY title_id`
        : sql`SELECT ${seedTitleId}::uuid AS title_id, 1::float8 AS weight, NULL::text AS reason`;

    const withReasons = seedTitleId === null;
    const result = await sql<{
      title_id: string;
      raw: number;
      score: number;
      is_new: boolean;
      genres: string | null;
      franchise: string | null;
      collection_id: string | null;
      feature: string | null;
      contribution: number | null;
      seed_id: string | null;
      seed_reason: SeedReasonKind | null;
    }>`
      WITH raw AS (${signals}),
      seeds AS (${seeds}),
      seen AS (
        SELECT title_id FROM title_ratings WHERE profile_id = ${p}
        UNION SELECT title_id FROM profile_list_items WHERE profile_id = ${p}
        UNION SELECT title_id FROM playback_progress WHERE profile_id = ${p}
        UNION SELECT title_id FROM profile_not_interested WHERE profile_id = ${p}
        UNION SELECT title_id FROM recommendation_exclusions
      ),
      features AS (
        SELECT title_id, 'g' || genre_id AS feature, ${num(f.genre)} AS weight FROM title_genres
        UNION ALL
        SELECT DISTINCT title_id, 'p' || person_id, ${num(f.person)} FROM title_credits
         WHERE (kind = 'cast' AND sort_order < ${MAIN_CAST}::int)
            OR (kind = 'crew' AND job IN ('Director', 'Creator'))
        UNION ALL
        SELECT title_id, 's' || company_id, ${num(f.studio)} FROM title_companies
         WHERE role = 'animation_studio'
        UNION ALL
        SELECT title_id, 't' || tag_id, ${num(f.tag)} FROM title_tags
        UNION ALL
        SELECT title_id, 'f' || franchise_id, ${num(f.franchise)} FROM franchise_titles
        UNION ALL
        SELECT id, 'c' || collection_id, ${num(f.collection)} FROM titles
         WHERE collection_id IS NOT NULL
        UNION ALL
        SELECT id, 'l' || original_language, ${num(f.language)} FROM titles
         WHERE original_language IS NOT NULL
        UNION ALL
        SELECT id, 'a', ${num(f.anime)} FROM titles WHERE is_anime
      ),
      -- Cada semente conta para os outros títulos, nunca para si mesma (um título só visto
      -- continua candidato, mas não por se parecer consigo).
      scored AS (
        SELECT c.title_id, sum(sd.weight * fs.weight * c.weight) AS raw
          FROM seeds sd
          JOIN features fs ON fs.title_id = sd.title_id
          JOIN features c ON c.feature = fs.feature AND c.title_id <> sd.title_id
         GROUP BY c.title_id
        HAVING sum(sd.weight * fs.weight * c.weight) > 0
      ),
      top AS (
        SELECT sc.title_id, sc.raw, t.popularity, t.collection_id,
               coalesce(t.release_date BETWEEN current_date - ${w.noveltyDays}::int AND current_date,
                        false) AS is_new
          FROM scored sc
          JOIN titles t ON t.id = sc.title_id
          LEFT JOIN maturity_ratings m ON m.id = t.maturity_rating_id
         WHERE t.status = 'published'
           AND (${profile.maxAge}::int IS NULL OR m.min_age <= ${profile.maxAge}::int)
           AND NOT EXISTS (SELECT 1 FROM seen WHERE seen.title_id = sc.title_id)
           AND sc.title_id IS DISTINCT FROM ${seedTitleId}::uuid
      ),
      ranked AS (
        SELECT top.*, raw * CASE WHEN is_new THEN 1 + ${num(w.noveltyBoost)} ELSE 1 END AS score
          FROM top
         ORDER BY score DESC, popularity DESC, title_id
         LIMIT ${limit}::int
      )
      ${
        withReasons
          ? sql`,
      best_feature AS (
        SELECT DISTINCT ON (rk.title_id) rk.title_id, c.feature,
               sum(sd.weight * fs.weight * c.weight) AS contribution
          FROM ranked rk
          JOIN features c ON c.title_id = rk.title_id
          JOIN features fs ON fs.feature = c.feature AND fs.title_id <> rk.title_id
          JOIN seeds sd ON sd.title_id = fs.title_id
         WHERE left(c.feature, 1) IN ('p', 's', 'f', 'c')
         GROUP BY rk.title_id, c.feature
        HAVING sum(sd.weight * fs.weight * c.weight) > 0
         ORDER BY rk.title_id, sum(sd.weight * fs.weight * c.weight) DESC, c.feature
      ),
      best_seed AS (
        SELECT DISTINCT ON (rk.title_id) rk.title_id, sd.title_id AS seed_id, sd.reason
          FROM ranked rk
          JOIN features c ON c.title_id = rk.title_id
          JOIN features fs ON fs.feature = c.feature AND fs.title_id <> rk.title_id
          JOIN seeds sd ON sd.title_id = fs.title_id AND sd.weight > 0 AND sd.reason IS NOT NULL
         GROUP BY rk.title_id, sd.title_id, sd.reason
         ORDER BY rk.title_id, sum(sd.weight * fs.weight * c.weight) DESC, sd.title_id
      )
      SELECT rk.title_id, rk.raw, rk.score, rk.is_new, rk.collection_id,
             (SELECT string_agg(g.genre_id::text, ',' ORDER BY g.genre_id)
                FROM title_genres g WHERE g.title_id = rk.title_id) AS genres,
             (SELECT min(ft.franchise_id::text)
                FROM franchise_titles ft WHERE ft.title_id = rk.title_id) AS franchise,
             bf.feature, bf.contribution, bs.seed_id, bs.reason AS seed_reason
        FROM ranked rk
        LEFT JOIN best_feature bf ON bf.title_id = rk.title_id
        LEFT JOIN best_seed bs ON bs.title_id = rk.title_id
       ORDER BY rk.score DESC, rk.popularity DESC, rk.title_id`
          : sql`
      SELECT rk.title_id, rk.raw, rk.score, rk.is_new, rk.collection_id,
             NULL AS genres, NULL AS franchise, NULL AS feature, NULL AS contribution,
             NULL AS seed_id, NULL AS seed_reason
        FROM ranked rk
       ORDER BY rk.score DESC, rk.popularity DESC, rk.title_id`
      }
    `.execute(this.db);
    return result.rows;
  }
}
