import { Inject, Injectable } from '@nestjs/common';
import { KYSELY, type Db } from '../../../platform/database/database.js';
import { Errors } from '../../../platform/http/problem.js';
import type { Viewer } from '../../identity/application/viewer.service.js';
import { CatalogQueryService } from '../../catalog/application/catalog-query.service.js';
import { PlaybackAvailability } from '../../playback/application/playback-availability.service.js';
import { cleanSearch, normalizeSearch } from '../domain/search-text.js';

export const LIST_LIMIT = 500;
export const SEARCH_HISTORY_SIZE = 20;
const CONTINUE_SIZE = 20;
/** Abaixo disso não vale "continuar": começa do início (mesma regra da retomada no player). */
const MIN_RESUME_SECONDS = 30;

export type Rating = 'like' | 'dislike';

export interface ContinueEntry {
  titleId: string;
  kind: 'resume' | 'next';
  seasonNumber: number | null;
  episodeNumber: number | null;
  episodeName: string | null;
  positionSeconds: number;
  durationSeconds: number | null;
}

/**
 * Dados pessoais de cada perfil: lista, avaliações, histórico, buscas recentes e "continuar
 * assistindo". Tudo pertence ao perfil ativo e some com ele (ON DELETE CASCADE).
 */
@Injectable()
export class PersonalService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    private readonly catalog: CatalogQueryService,
    private readonly playback: PlaybackAvailability,
  ) {}

  private async assertVisible(viewer: Viewer, titleId: string) {
    const [card] = await this.catalog.cardsFor(viewer, [titleId]);
    if (!card) throw Errors.notFound('Título não encontrado.');
  }

  // ---------- Minha lista ----------

  async listIds(viewer: Viewer, limit = LIST_LIMIT): Promise<string[]> {
    const rows = await this.db
      .selectFrom('profile_list_items')
      .select('title_id')
      .where('profile_id', '=', viewer.profileId)
      .orderBy('added_at', 'desc')
      .limit(limit)
      .execute();
    return rows.map((r) => r.title_id);
  }

  async addToList(viewer: Viewer, titleId: string) {
    await this.assertVisible(viewer, titleId);
    const count = await this.db
      .selectFrom('profile_list_items')
      .select((eb) => eb.fn.countAll<string>().as('n'))
      .where('profile_id', '=', viewer.profileId)
      .executeTakeFirstOrThrow();
    if (Number(count.n) >= LIST_LIMIT) {
      throw Errors.conflict('LIST_FULL', `A lista comporta até ${LIST_LIMIT} títulos.`);
    }
    await this.db
      .insertInto('profile_list_items')
      .values({ profile_id: viewer.profileId, title_id: titleId })
      .onConflict((oc) => oc.columns(['profile_id', 'title_id']).doNothing())
      .execute();
  }

  async removeFromList(viewer: Viewer, titleId: string) {
    await this.db
      .deleteFrom('profile_list_items')
      .where('profile_id', '=', viewer.profileId)
      .where('title_id', '=', titleId)
      .execute();
  }

  // ---------- Avaliações ----------

  async rate(viewer: Viewer, titleId: string, rating: Rating) {
    await this.assertVisible(viewer, titleId);
    const value = rating === 'like' ? 1 : -1;
    await this.db
      .insertInto('title_ratings')
      .values({ profile_id: viewer.profileId, title_id: titleId, rating: value })
      .onConflict((oc) =>
        oc
          .columns(['profile_id', 'title_id'])
          .doUpdateSet({ rating: value, updated_at: new Date() }),
      )
      .execute();
  }

  async clearRating(viewer: Viewer, titleId: string) {
    await this.db
      .deleteFrom('title_ratings')
      .where('profile_id', '=', viewer.profileId)
      .where('title_id', '=', titleId)
      .execute();
  }

  /** Estado do título para o perfil: na lista? avaliado? */
  async titleState(viewer: Viewer, titleId: string) {
    const [listed, rated] = await Promise.all([
      this.db
        .selectFrom('profile_list_items')
        .select('title_id')
        .where('profile_id', '=', viewer.profileId)
        .where('title_id', '=', titleId)
        .executeTakeFirst(),
      this.db
        .selectFrom('title_ratings')
        .select('rating')
        .where('profile_id', '=', viewer.profileId)
        .where('title_id', '=', titleId)
        .executeTakeFirst(),
    ]);
    const rating: Rating | null = rated ? (rated.rating > 0 ? 'like' : 'dislike') : null;
    return { inMyList: Boolean(listed), rating };
  }

  // ---------- Histórico ----------

  async history(viewer: Viewer, page: number, pageSize: number) {
    const base = this.db
      .selectFrom('playback_progress as p')
      .where('p.profile_id', '=', viewer.profileId);
    const [rows, total] = await Promise.all([
      base
        .leftJoin('seasons as s', (j) =>
          j.onRef('s.title_id', '=', 'p.title_id').onRef('s.season_number', '=', 'p.season_number'),
        )
        .leftJoin('episodes as e', (j) =>
          j.onRef('e.season_id', '=', 's.id').onRef('e.episode_number', '=', 'p.episode_number'),
        )
        .select([
          'p.id',
          'p.title_id',
          'p.season_number',
          'p.episode_number',
          'e.name as episode_name',
          'p.position_seconds',
          'p.duration_seconds',
          'p.completed',
          'p.updated_at',
        ])
        .orderBy('p.updated_at', 'desc')
        .orderBy('p.id', 'desc')
        .limit(pageSize)
        .offset((page - 1) * pageSize)
        .execute(),
      base.select((eb) => eb.fn.countAll<string>().as('n')).executeTakeFirstOrThrow(),
    ]);
    const cards = new Map(
      (
        await this.catalog.cardsFor(
          viewer,
          rows.map((r) => r.title_id),
        )
      ).map((c) => [c.id, c]),
    );
    return {
      total: Number(total.n),
      page,
      pageSize,
      // Títulos que deixaram de ser visíveis para o perfil (ocultos, classificação) não aparecem.
      items: rows.flatMap((r) => {
        const title = cards.get(r.title_id);
        if (!title) return [];
        return [
          {
            id: r.id,
            title,
            seasonNumber: r.season_number,
            episodeNumber: r.episode_number,
            episodeName: r.episode_name,
            positionSeconds: Number(r.position_seconds),
            durationSeconds: Number(r.duration_seconds),
            completed: r.completed,
            watchedAt: r.updated_at,
          },
        ];
      }),
    };
  }

  async deleteHistoryEntry(viewer: Viewer, entryId: string) {
    const result = await this.db
      .deleteFrom('playback_progress')
      .where('id', '=', entryId)
      .where('profile_id', '=', viewer.profileId)
      .executeTakeFirst();
    if (!result.numDeletedRows) throw Errors.notFound('Item do histórico não encontrado.');
  }

  async clearHistory(viewer: Viewer) {
    await this.db
      .deleteFrom('playback_progress')
      .where('profile_id', '=', viewer.profileId)
      .execute();
  }

  // ---------- Continuar assistindo ----------

  /**
   * O mais recente de cada título: retoma o que ficou pela metade ou, em séries, oferece o próximo
   * episódio com vídeo disponível depois de um episódio terminado.
   */
  async continueWatching(viewer: Viewer): Promise<ContinueEntry[]> {
    const rows = await this.db
      .selectFrom('playback_progress as p')
      .select([
        'p.title_id',
        'p.season_number',
        'p.episode_number',
        'p.position_seconds',
        'p.duration_seconds',
        'p.completed',
      ])
      .where('p.profile_id', '=', viewer.profileId)
      .where('p.dismissed_at', 'is', null)
      .orderBy('p.updated_at', 'desc')
      .limit(200)
      .execute();
    const latest = new Map<string, (typeof rows)[number]>();
    for (const r of rows) if (!latest.has(r.title_id)) latest.set(r.title_id, r);

    const entries: ContinueEntry[] = [];
    for (const r of latest.values()) {
      if (entries.length >= CONTINUE_SIZE) break;
      if (!r.completed && Number(r.position_seconds) >= MIN_RESUME_SECONDS) {
        entries.push({
          titleId: r.title_id,
          kind: 'resume',
          seasonNumber: r.season_number,
          episodeNumber: r.episode_number,
          episodeName: await this.episodeName(r.title_id, r.season_number, r.episode_number),
          positionSeconds: Number(r.position_seconds),
          durationSeconds: Number(r.duration_seconds),
        });
      } else if (r.completed && r.season_number !== null && r.episode_number !== null) {
        const next = await this.nextEpisode(viewer, r.title_id, r.season_number, r.episode_number);
        if (next) {
          entries.push({
            titleId: r.title_id,
            kind: 'next',
            seasonNumber: next.season,
            episodeNumber: next.episode,
            episodeName: next.name,
            positionSeconds: 0,
            durationSeconds: null,
          });
        }
      }
    }
    // A ordem vem do mais recente; tira o que o perfil não pode mais ver.
    const visible = new Set(
      (
        await this.catalog.cardsFor(
          viewer,
          entries.map((e) => e.titleId),
        )
      ).map((c) => c.id),
    );
    return entries.filter((e) => visible.has(e.titleId));
  }

  async dismissContinue(viewer: Viewer, titleId: string) {
    await this.db
      .updateTable('playback_progress')
      .set({ dismissed_at: new Date() })
      .where('profile_id', '=', viewer.profileId)
      .where('title_id', '=', titleId)
      .where('dismissed_at', 'is', null)
      .execute();
  }

  private async episodeName(titleId: string, season: number | null, episode: number | null) {
    if (season === null || episode === null) return null;
    const row = await this.db
      .selectFrom('episodes as e')
      .innerJoin('seasons as s', 's.id', 'e.season_id')
      .select('e.name')
      .where('s.title_id', '=', titleId)
      .where('s.season_number', '=', season)
      .where('e.episode_number', '=', episode)
      .executeTakeFirst();
    return row?.name ?? null;
  }

  /** Próximo episódio (na mesma temporada ou na seguinte) que já pode ser assistido e não foi concluído. */
  private async nextEpisode(viewer: Viewer, titleId: string, season: number, episode: number) {
    const candidates = await this.db
      .selectFrom('episodes as e')
      .innerJoin('seasons as s', 's.id', 'e.season_id')
      .select(['s.season_number', 'e.episode_number', 'e.name'])
      .where('s.title_id', '=', titleId)
      .where('s.season_number', '>', 0)
      .where((eb) =>
        eb.or([
          eb.and([eb('s.season_number', '=', season), eb('e.episode_number', '>', episode)]),
          eb('s.season_number', '>', season),
        ]),
      )
      .orderBy('s.season_number')
      .orderBy('e.episode_number')
      .limit(1)
      .execute();
    const next = candidates[0];
    if (!next) return null;
    const availability = await this.playback.forSeason(
      titleId,
      next.season_number,
      viewer.profileId,
    );
    const state = availability.get(next.episode_number);
    if (!state?.available || state.completed) return null;
    return { season: next.season_number, episode: next.episode_number, name: next.name };
  }

  // ---------- Buscas recentes ----------

  async searchHistory(viewer: Viewer) {
    return this.db
      .selectFrom('search_history')
      .select(['id', 'query', 'searched_at as searchedAt'])
      .where('profile_id', '=', viewer.profileId)
      .orderBy('searched_at', 'desc')
      .limit(SEARCH_HISTORY_SIZE)
      .execute();
  }

  /** Guarda a busca (sem repetir a mesma) e mantém só as mais recentes. */
  async recordSearch(viewer: Viewer, query: string) {
    const text = cleanSearch(query);
    const normalized = normalizeSearch(text);
    if (!normalized) return;
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto('search_history')
        .values({ profile_id: viewer.profileId, query: text, normalized })
        .onConflict((oc) =>
          oc
            .columns(['profile_id', 'normalized'])
            .doUpdateSet({ query: text, searched_at: new Date() }),
        )
        .execute();
      await trx
        .deleteFrom('search_history')
        .where('profile_id', '=', viewer.profileId)
        .where(
          'id',
          'not in',
          trx
            .selectFrom('search_history')
            .select('id')
            .where('profile_id', '=', viewer.profileId)
            .orderBy('searched_at', 'desc')
            .limit(SEARCH_HISTORY_SIZE),
        )
        .execute();
    });
  }

  async deleteSearch(viewer: Viewer, id: string) {
    await this.db
      .deleteFrom('search_history')
      .where('id', '=', id)
      .where('profile_id', '=', viewer.profileId)
      .execute();
  }

  async clearSearches(viewer: Viewer) {
    await this.db.deleteFrom('search_history').where('profile_id', '=', viewer.profileId).execute();
  }
}
