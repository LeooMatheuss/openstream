import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { KYSELY, type Db } from '../../../platform/database/database.js';
import { Errors } from '../../../platform/http/problem.js';
import type { RequestMeta } from '../../../platform/http/request-meta.js';
import { AuditService } from '../../audit/audit.service.js';
import { normalizeTitle } from '../domain/normalize.js';
import { ExternalApiError } from '../sources/http-client.js';
import { AnimeSyncService, parseAnilistCandidateId } from './anime-sync.service.js';
import { CatalogCurationService } from './catalog-curation.service.js';

export const ANIME_LINK_STATUSES = ['linked', 'review', 'unmatched', 'pending'] as const;
export type AnimeLinkStatus = (typeof ANIME_LINK_STATUSES)[number];

const anilistUrl = (id: number) => `https://anilist.co/anime/${id}`;

interface CandidateData {
  anilistId: number;
  titles: { romaji: string | null; english: string | null; native: string | null };
  format: string;
  year: number | null;
  season?: string | null;
  seasonYear?: number | null;
  episodes?: number | null;
  conflictTitleId?: string | null;
}

/** Painel de animes (Fase 12, ADR 0037): ligação ao AniList, revisão, temporadas e obras que faltam. */
@Injectable()
export class AnimeAdminService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    private readonly anime: AnimeSyncService,
    private readonly curation: CatalogCurationService,
    private readonly audit: AuditService,
  ) {}

  async list(filter: { status?: AnimeLinkStatus; q?: string; page: number; pageSize: number }) {
    const status = sql<AnimeLinkStatus>`case
      when exists (select 1 from anime_media m where m.title_id = t.id) then 'linked'
      when exists (select 1 from match_candidates c where c.source = 'anilist'
        and c.suggested_title_id = t.id and c.status = 'pending') then 'review'
      when t.anilist_checked_at is not null then 'unmatched'
      else 'pending' end`;
    let base = this.db.selectFrom('titles as t').where('t.is_anime', '=', true);
    // Filtros aplicados na própria consulta (a situação é calculada).
    if (filter.status) base = base.where(status, '=', filter.status);
    const text = filter.q?.trim();
    if (text) {
      const like = (value: string) => `%${value.replace(/[\\%_]/g, '\\$&')}%`;
      const q = like(normalizeTitle(text));
      base = base.where((eb) =>
        eb.or([
          eb('t.normalized_title', 'like', q),
          eb.exists(
            eb
              .selectFrom('title_localizations as l')
              .select('l.title_id')
              .whereRef('l.title_id', '=', 't.id')
              .where(sql<string>`lower(l.title)`, 'like', like(text.toLowerCase())),
          ),
        ]),
      );
    }
    const [rows, total] = await Promise.all([
      base
        .select([
          't.id',
          't.kind',
          't.format',
          't.release_year',
          't.anime_season',
          't.anime_season_year',
          't.anilist_checked_at',
          status.as('link_status'),
        ])
        .select((eb) => [
          eb
            .selectFrom('anime_media as m')
            .select((e) => e.fn.countAll<string>().as('n'))
            .whereRef('m.title_id', '=', 't.id')
            .as('media_count'),
          eb
            .selectFrom('anime_media as m')
            .select('m.anilist_id')
            .whereRef('m.title_id', '=', 't.id')
            .where('m.is_main', '=', true)
            .as('main_id'),
        ])
        .orderBy('t.popularity', 'desc')
        .orderBy('t.id')
        .limit(filter.pageSize)
        .offset((filter.page - 1) * filter.pageSize)
        .execute(),
      base.select((eb) => eb.fn.countAll<string>().as('count')).executeTakeFirstOrThrow(),
    ]);
    const names = await this.curation.titleNames(rows.map((r) => r.id));
    return {
      items: rows.map((r) => ({
        title: names.get(r.id)!,
        format: r.format,
        status: r.link_status,
        season: r.anime_season,
        seasonYear: r.anime_season_year,
        mediaCount: Number(r.media_count ?? 0),
        anilistUrl: r.main_id ? anilistUrl(r.main_id) : null,
        checkedAt: r.anilist_checked_at,
      })),
      total: Number(total.count),
      page: filter.page,
      pageSize: filter.pageSize,
      enabled: this.anime.enabled,
    };
  }

  async detail(titleId: string) {
    const title = await this.db
      .selectFrom('titles')
      .select(['id', 'kind', 'is_anime', 'anilist_checked_at', 'anime_season', 'anime_season_year'])
      .where('id', '=', titleId)
      .executeTakeFirst();
    if (!title) throw Errors.notFound('Título não encontrado.');
    const [media, candidates, seasons, missing] = await Promise.all([
      this.db
        .selectFrom('anime_media')
        .selectAll()
        .where('title_id', '=', titleId)
        .orderBy('is_main', 'desc')
        .orderBy('season_number')
        .orderBy('start_date')
        .execute(),
      this.db
        .selectFrom('match_candidates')
        .select(['id', 'external_id', 'source_data', 'score'])
        .where('source', '=', 'anilist')
        .where('suggested_title_id', '=', titleId)
        .where('status', '=', 'pending')
        .orderBy('score', 'desc')
        .execute(),
      this.db
        .selectFrom('seasons')
        .select('season_number')
        .where('title_id', '=', titleId)
        .orderBy('season_number')
        .execute(),
      // Obras relacionadas no AniList que não estão em nenhum título do catálogo.
      this.db
        .selectFrom('anime_media_relations as r')
        .innerJoin('anime_media as m', 'm.anilist_id', 'r.anilist_id')
        .select([
          'r.related_anilist_id',
          'r.relation',
          'r.related_format',
          'r.related_title',
          'r.related_year',
          'r.anilist_id',
        ])
        .where('m.title_id', '=', titleId)
        .where((eb) =>
          eb.not(
            eb.exists(
              eb
                .selectFrom('anime_media as linked')
                .select('linked.anilist_id')
                .whereRef('linked.anilist_id', '=', 'r.related_anilist_id'),
            ),
          ),
        )
        .orderBy('r.related_year')
        .execute(),
    ]);
    const conflictIds = candidates
      .map((c) => (c.source_data as unknown as CandidateData).conflictTitleId)
      .filter((id): id is string => !!id);
    const names = await this.curation.titleNames([titleId, ...conflictIds]);
    const seenMissing = new Set<number>();
    return {
      title: names.get(titleId)!,
      isAnime: title.is_anime,
      enabled: this.anime.enabled,
      checkedAt: title.anilist_checked_at,
      season: title.anime_season,
      seasonYear: title.anime_season_year,
      seasonNumbers: seasons.map((s) => s.season_number),
      media: media.map((m) => ({
        anilistId: m.anilist_id,
        url: anilistUrl(m.anilist_id),
        malId: m.mal_id,
        format: m.format,
        status: m.status,
        season: m.season,
        seasonYear: m.season_year,
        startDate: m.start_date,
        episodes: m.episodes,
        seasonNumber: m.season_number,
        isMain: m.is_main,
        linkMethod: m.link_method,
        score: m.score,
        name: m.title_romaji ?? m.title_native ?? String(m.anilist_id),
        nativeName: m.title_native,
        fetchedAt: m.fetched_at,
      })),
      candidates: candidates.map((c) => {
        const data = c.source_data as unknown as CandidateData;
        return {
          id: c.id,
          anilistId: data.anilistId,
          url: anilistUrl(data.anilistId),
          name: data.titles.romaji ?? data.titles.native ?? String(data.anilistId),
          englishName: data.titles.english,
          nativeName: data.titles.native,
          format: data.format,
          year: data.year,
          episodes: data.episodes ?? null,
          score: c.score,
          conflictTitle: data.conflictTitleId ? (names.get(data.conflictTitleId) ?? null) : null,
        };
      }),
      missing: missing.flatMap((m) => {
        if (seenMissing.has(m.related_anilist_id)) return [];
        seenMissing.add(m.related_anilist_id);
        return [
          {
            anilistId: m.related_anilist_id,
            url: anilistUrl(m.related_anilist_id),
            name: m.related_title,
            format: m.related_format,
            year: m.related_year,
            relation: m.relation,
            fromAnilistId: m.anilist_id,
          },
        ];
      }),
    };
  }

  async link(
    actorId: string,
    titleId: string,
    anilistId: number,
    seasonNumber: number | null | undefined,
    meta: RequestMeta,
  ) {
    this.assertEnabled();
    await this.assertTitle(titleId);
    const result = await this.external(() =>
      this.anime.linkByAdmin(titleId, anilistId, actorId, seasonNumber),
    );
    if (result === 'not_found') throw Errors.notFound('Obra não encontrada no AniList.');
    if (typeof result === 'object') {
      const other = (await this.curation.titleNames([result.conflictTitleId])).get(
        result.conflictTitleId,
      );
      throw Errors.conflict(
        'ANIME_MEDIA_LINKED',
        `Esta obra do AniList já está ligada a "${other?.title ?? result.conflictTitleId}". Desligue lá antes.`,
      );
    }
    await this.audit.record({
      actorUserId: actorId,
      action: 'catalog.anime_linked',
      entityType: 'title',
      entityId: titleId,
      metadata: { anilistId, seasonNumber: seasonNumber ?? null },
      meta,
    });
    return this.detail(titleId);
  }

  async unlink(actorId: string, titleId: string, anilistId: number, meta: RequestMeta) {
    await this.assertTitle(titleId);
    const removed = await this.external(() => this.anime.unlink(titleId, anilistId, actorId));
    if (!removed) throw Errors.notFound('Esta obra não está ligada a este título.');
    await this.audit.record({
      actorUserId: actorId,
      action: 'catalog.anime_unlinked',
      entityType: 'title',
      entityId: titleId,
      metadata: { anilistId },
      meta,
    });
    return this.detail(titleId);
  }

  /** Muda a temporada de uma obra. A escolha passa a ser do painel (a atualização não muda). */
  async setSeason(
    actorId: string,
    titleId: string,
    anilistId: number,
    seasonNumber: number | null,
    meta: RequestMeta,
  ) {
    await this.db.transaction().execute(async (trx) => {
      const title = await trx
        .selectFrom('titles')
        .select('kind')
        .where('id', '=', titleId)
        .executeTakeFirst();
      if (!title) throw Errors.notFound('Título não encontrado.');
      if (title.kind !== 'series' && seasonNumber !== null) {
        throw Errors.badRequest('ANIME_SEASON_INVALID', 'Só séries têm temporadas.');
      }
      if (seasonNumber !== null) {
        const season = await trx
          .selectFrom('seasons')
          .select('season_number')
          .where('title_id', '=', titleId)
          .where('season_number', '=', seasonNumber)
          .executeTakeFirst();
        if (!season)
          throw Errors.badRequest('ANIME_SEASON_INVALID', 'Esta série não tem essa temporada.');
      }
      const updated = await trx
        .updateTable('anime_media')
        .set({ season_number: seasonNumber, link_method: 'admin', linked_by: actorId })
        .where('title_id', '=', titleId)
        .where('anilist_id', '=', anilistId)
        .returning('anilist_id')
        .executeTakeFirst();
      if (!updated) throw Errors.notFound('Esta obra não está ligada a este título.');
      await this.audit.record(
        {
          actorUserId: actorId,
          action: 'catalog.anime_season_changed',
          entityType: 'title',
          entityId: titleId,
          metadata: { anilistId, seasonNumber },
          meta,
        },
        trx,
      );
    });
    return this.detail(titleId);
  }

  /** Aceita (liga) ou recusa uma sugestão da revisão. */
  async resolve(
    actorId: string,
    candidateId: string,
    action: 'accept' | 'reject',
    meta: RequestMeta,
  ) {
    const candidate = await this.db
      .selectFrom('match_candidates')
      .select(['id', 'external_id', 'status', 'suggested_title_id'])
      .where('id', '=', candidateId)
      .where('source', '=', 'anilist')
      .executeTakeFirst();
    const parsed = candidate ? parseAnilistCandidateId(candidate.external_id) : null;
    if (!candidate || !parsed) throw Errors.notFound('Sugestão não encontrada.');
    if (candidate.status !== 'pending') {
      throw Errors.conflict('MATCH_ALREADY_RESOLVED', 'Esta sugestão já foi revisada.');
    }
    if (action === 'accept')
      return this.link(actorId, parsed.titleId, parsed.anilistId, undefined, meta);

    await this.db.transaction().execute(async (trx) => {
      await trx
        .updateTable('match_candidates')
        .set({ status: 'rejected', reviewed_by: actorId, reviewed_at: new Date() })
        .where('id', '=', candidateId)
        .execute();
      await this.audit.record(
        {
          actorUserId: actorId,
          action: 'catalog.anime_match_rejected',
          entityType: 'title',
          entityId: parsed.titleId,
          metadata: { anilistId: parsed.anilistId },
          meta,
        },
        trx,
      );
    });
    return this.detail(parsed.titleId);
  }

  /** Liga ou atualiza agora, sem esperar a tarefa recorrente. */
  async refresh(actorId: string, titleId: string, meta: RequestMeta) {
    this.assertEnabled();
    await this.assertTitle(titleId);
    const outcome = await this.external(() => this.anime.processTitle(titleId));
    await this.audit.record({
      actorUserId: actorId,
      action: 'catalog.anime_refreshed',
      entityType: 'title',
      entityId: titleId,
      metadata: { outcome },
      meta,
    });
    return { outcome, detail: await this.detail(titleId) };
  }

  private assertEnabled() {
    if (!this.anime.enabled) {
      throw Errors.conflict(
        'ANILIST_DISABLED',
        'A fonte AniList está desligada (ANILIST_ENABLED).',
      );
    }
  }

  private async assertTitle(titleId: string) {
    const row = await this.db
      .selectFrom('titles')
      .select('id')
      .where('id', '=', titleId)
      .executeTakeFirst();
    if (!row) throw Errors.notFound('Título não encontrado.');
  }

  private async external<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof ExternalApiError) {
        throw Errors.badRequest('ANILIST_FAILED', `Falha ao consultar o AniList: ${error.message}`);
      }
      throw error;
    }
  }
}
