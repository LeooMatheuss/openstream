import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { KYSELY, type Db } from '../../../platform/database/database.js';
import type { Viewer } from '../../identity/application/viewer.service.js';

/**
 * Pesos dos sinais do perfil (ADR 0018). Gostei e não gostei pesam mais que assistir; terminar pesa
 * mais que começar. Um título com vários sinais soma os pesos.
 */
export const SIGNAL_WEIGHTS = {
  like: 3,
  dislike: -3,
  listed: 2,
  completed: 2,
  started: 1,
} as const;
/** Pesos das características em comum: pessoas dizem mais que gêneros, que são poucos e amplos. */
export const FEATURE_WEIGHTS = { genre: 1, person: 2 } as const;
/** Elenco considerado: as primeiras posições dos créditos. */
const MAIN_CAST = 5;

/**
 * Recomendações por conteúdo, calculadas no PostgreSQL a cada pedido: sem modelo treinado nem
 * serviço à parte. Títulos parecidos com o que o perfil assistiu, curtiu ou guardou; afastados do
 * que ele não curtiu; nunca o que ele já tem sinal; sempre dentro da classificação do perfil.
 */
@Injectable()
export class RecommendationService {
  constructor(@Inject(KYSELY) private readonly db: Db) {}

  /** Recomendados para o perfil, do mais para o menos parecido. */
  forProfile(viewer: Viewer, limit: number): Promise<string[]> {
    return this.rank(viewer, null, limit);
  }

  /** Parecidos com um título específico (fileira "Porque você assistiu …"). */
  similarTo(viewer: Viewer, titleId: string, limit: number): Promise<string[]> {
    return this.rank(viewer, titleId, limit);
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

  private async rank(viewer: Viewer, seedTitleId: string | null, limit: number): Promise<string[]> {
    const w = SIGNAL_WEIGHTS;
    const f = FEATURE_WEIGHTS;
    const profile = viewer.profileId;
    // Sinais do perfil: todos os títulos com algum sinal saem da lista de candidatos.
    const signals = sql`
      SELECT title_id, sum(weight) AS weight FROM (
        SELECT title_id, CASE WHEN rating > 0 THEN ${w.like}::int ELSE ${w.dislike}::int END AS weight
          FROM title_ratings WHERE profile_id = ${profile}
        UNION ALL
        SELECT title_id, ${w.listed}::int FROM profile_list_items WHERE profile_id = ${profile}
        UNION ALL
        SELECT title_id, CASE WHEN bool_or(completed) THEN ${w.completed}::int ELSE ${w.started}::int END
          FROM playback_progress WHERE profile_id = ${profile} GROUP BY title_id
      ) s GROUP BY title_id`;
    // Sementes: os sinais do perfil, ou só o título de referência.
    const seeds =
      seedTitleId === null
        ? sql`SELECT title_id, weight FROM signals`
        : sql`SELECT ${seedTitleId}::uuid AS title_id, 1 AS weight`;

    const result = await sql<{ title_id: string }>`
      WITH signals AS (${signals}),
      seeds AS (${seeds}),
      features AS (
        SELECT title_id, 'g' || genre_id AS feature, ${f.genre}::int AS weight FROM title_genres
        UNION ALL
        SELECT DISTINCT title_id, 'p' || person_id, ${f.person}::int FROM title_credits
          WHERE (kind = 'cast' AND sort_order < ${MAIN_CAST}::int)
             OR (kind = 'crew' AND job IN ('Director', 'Creator'))
      ),
      seed_features AS (
        SELECT fe.feature, sum(s.weight * fe.weight) AS weight
          FROM seeds s JOIN features fe ON fe.title_id = s.title_id
         GROUP BY fe.feature
      )
      SELECT c.title_id
        FROM features c
        JOIN seed_features sf ON sf.feature = c.feature
        JOIN titles t ON t.id = c.title_id
        LEFT JOIN maturity_ratings m ON m.id = t.maturity_rating_id
       WHERE t.status = 'published'
         AND (${viewer.maxAge}::int IS NULL OR m.min_age <= ${viewer.maxAge}::int)
         AND NOT EXISTS (SELECT 1 FROM signals sg WHERE sg.title_id = c.title_id)
         AND c.title_id IS DISTINCT FROM ${seedTitleId}::uuid
       GROUP BY c.title_id, t.popularity
      HAVING sum(sf.weight * c.weight) > 0
       ORDER BY sum(sf.weight * c.weight) DESC, t.popularity DESC, c.title_id
       LIMIT ${limit}::int
    `.execute(this.db);
    return result.rows.map((r) => r.title_id);
  }
}
