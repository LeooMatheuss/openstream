import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { KYSELY, type Db } from '../../../platform/database/database.js';
import { LicenseCheck } from '../../licensing/application/license-check.service.js';

export interface TitlePlayback {
  available: boolean;
  licenseKind: string | null;
  ccVariant: string | null;
  attribution: string | null;
  sourceUrl: string | null;
  /** Onde o perfil parou (filme: posição; série: último episódio assistido). */
  resume: {
    seasonNumber: number | null;
    episodeNumber: number | null;
    positionSeconds: number;
    durationSeconds: number;
    completed: boolean;
  } | null;
}

/**
 * O que o catálogo precisa saber sobre reprodução própria: há vídeo pronto e licença válida?
 * Mantido no módulo de reprodução para o catálogo não conhecer licenças nem mídia.
 */
@Injectable()
export class PlaybackAvailability {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    private readonly licenses: LicenseCheck,
  ) {}

  async forTitle(titleId: string, profileId: string): Promise<TitlePlayback> {
    const license = await this.licenses.playableLicense(titleId);
    const [ready, progress] = await Promise.all([
      license
        ? this.db
            .selectFrom('media_assets')
            .select('id')
            .where('title_id', '=', titleId)
            .where('status', '=', 'ready')
            .limit(1)
            .executeTakeFirst()
        : undefined,
      this.db
        .selectFrom('playback_progress')
        .select([
          'season_number',
          'episode_number',
          'position_seconds',
          'duration_seconds',
          'completed',
        ])
        .where('profile_id', '=', profileId)
        .where('title_id', '=', titleId)
        .orderBy('updated_at', 'desc')
        .limit(1)
        .executeTakeFirst(),
    ]);
    return {
      available: Boolean(license && ready),
      licenseKind: license?.kind ?? null,
      ccVariant: license?.cc_variant ?? null,
      attribution: license?.attribution ?? null,
      sourceUrl: license?.source_url ?? null,
      resume: progress
        ? {
            seasonNumber: progress.season_number,
            episodeNumber: progress.episode_number,
            positionSeconds: Number(progress.position_seconds),
            durationSeconds: Number(progress.duration_seconds),
            completed: progress.completed,
          }
        : null,
    };
  }

  /** Episódios de uma temporada com vídeo pronto (se houver licença) e o progresso do perfil. */
  async forSeason(titleId: string, seasonNumber: number, profileId: string) {
    const license = await this.licenses.playableLicense(titleId);
    const [ready, progress] = await Promise.all([
      license
        ? this.db
            .selectFrom('media_assets')
            .select('episode_number')
            .where('title_id', '=', titleId)
            .where('season_number', '=', seasonNumber)
            .where('status', '=', 'ready')
            .execute()
        : [],
      this.db
        .selectFrom('playback_progress')
        .select(['episode_number', 'position_seconds', 'duration_seconds', 'completed'])
        .where('profile_id', '=', profileId)
        .where('title_id', '=', titleId)
        .where('season_number', '=', seasonNumber)
        .execute(),
    ]);
    const available = new Set(ready.map((r) => r.episode_number));
    return new Map(
      [...new Set([...available, ...progress.map((p) => p.episode_number)])].map((n) => {
        const p = progress.find((x) => x.episode_number === n);
        return [
          n!,
          {
            available: available.has(n),
            progressSeconds: p ? Number(p.position_seconds) : null,
            completed: p?.completed ?? false,
          },
        ];
      }),
    );
  }

  /** Ids (entre os informados) com reprodução própria disponível agora. */
  async availableTitleIds(titleIds: string[]): Promise<Set<string>> {
    if (!titleIds.length) return new Set();
    const licensed = await this.licenses.playableLicenses(titleIds);
    if (!licensed.size) return new Set();
    const rows = await this.db
      .selectFrom('media_assets')
      .select(sql<string>`DISTINCT title_id`.as('title_id'))
      .where('title_id', 'in', [...licensed.keys()])
      .where('status', '=', 'ready')
      .execute();
    return new Set(rows.map((r) => r.title_id));
  }

  /** Todos os títulos com reprodução própria disponível agora (vídeo pronto e licença válida). */
  async allAvailableTitleIds(): Promise<string[]> {
    const ready = await this.db
      .selectFrom('media_assets')
      .select(sql<string>`DISTINCT title_id`.as('title_id'))
      .where('status', '=', 'ready')
      .execute();
    const available = await this.availableTitleIds(ready.map((r) => r.title_id));
    return [...available];
  }
}
