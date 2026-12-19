import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { APP_CONFIG, type AppConfig } from '../../../platform/config/config.js';
import { KYSELY, type Db } from '../../../platform/database/database.js';
import type { PlaybackEndReason } from '../../../platform/database/schema.js';
import { AppError, Errors } from '../../../platform/http/problem.js';
import { SettingsService } from '../../../platform/settings/settings.service.js';
import type { Viewer } from '../../identity/application/viewer.service.js';
import { LicenseCheck } from '../../licensing/application/license-check.service.js';
import { RecommendationService } from '../../experience/application/recommendations.service.js';
import { isCompleted, resumePosition, signPlaybackToken } from '../domain/playback-token.js';

export const HEARTBEAT_SECONDS = 15;

export interface PlaybackQuality {
  startupMs?: number;
  rebufferCount?: number;
  rebufferMs?: number;
  bitrateKbps?: number;
  height?: number;
  errorCode?: string;
}
import { STALE_AFTER_SECONDS } from '../domain/sessions.js';

export { STALE_AFTER_SECONDS };

export interface PlaybackTarget {
  titleId: string;
  seasonNumber?: number | null;
  episodeNumber?: number | null;
  /** Fileira da home de onde veio (só para totais agregados; ADR 0040). */
  origin?: string | null;
}

const ended = (reason: PlaybackEndReason | null) =>
  new AppError(
    HttpStatus.GONE,
    reason === 'license_revoked' ? 'PLAYBACK_REVOKED' : 'PLAYBACK_ENDED',
    reason === 'license_revoked'
      ? 'A licença deste título não autoriza mais a reprodução.'
      : 'Esta reprodução foi encerrada.',
  );

/**
 * Sessões de reprodução (ADR 0017). Antes de liberar o vídeo, confere: perfil e classificação
 * indicativa, título publicado, licença válida agora (ADR 0015), vídeo pronto e limite de telas.
 * O player renova o token a cada batimento, que também grava o progresso e reconfere a licença.
 */
@Injectable()
export class PlaybackService {
  private readonly secret: string;
  private readonly ttl: number;
  private readonly streamBase: string;
  private readonly locale: string;

  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(APP_CONFIG) config: AppConfig,
    private readonly licenses: LicenseCheck,
    private readonly settings: SettingsService,
    private readonly recommendations: RecommendationService,
  ) {
    this.secret = config.PLAYBACK_SIGNING_SECRET;
    this.ttl = config.PLAYBACK_TOKEN_TTL_SECONDS;
    this.streamBase = `${config.API_PUBLIC_URL.replace(/\/$/, '')}/v1/stream`;
    this.locale = config.CATALOG_LANGUAGE;
  }

  async start(viewer: Viewer, authSessionId: string, target: PlaybackTarget) {
    const title = await this.db
      .selectFrom('titles as t')
      .leftJoin('maturity_ratings as m', 'm.id', 't.maturity_rating_id')
      .select([
        't.id',
        't.kind',
        't.status',
        't.original_language',
        'm.min_age',
        sql<string>`coalesce((
          SELECT l.title FROM title_localizations l WHERE l.title_id = t.id AND l.locale = ${this.locale}
        ), t.original_title)`.as('name'),
      ])
      .where('t.id', '=', target.titleId)
      .executeTakeFirst();
    const hiddenFromProfile =
      viewer.maxAge !== null && (title?.min_age == null || title.min_age > viewer.maxAge);
    if (!title || title.status !== 'published' || hiddenFromProfile) {
      throw Errors.notFound('Título não encontrado.');
    }

    const season = target.seasonNumber ?? null;
    const episode = target.episodeNumber ?? null;
    if (title.kind === 'series' && (season === null || episode === null)) {
      throw Errors.badRequest('EPISODE_REQUIRED', 'Escolha a temporada e o episódio.');
    }
    if (title.kind === 'movie' && (season !== null || episode !== null)) {
      throw Errors.badRequest('EPISODE_NOT_ALLOWED', 'Filmes não têm temporada nem episódio.');
    }

    const license = await this.licenses.playableLicense(title.id);
    if (!license) {
      throw new AppError(
        HttpStatus.FORBIDDEN,
        'NOT_LICENSED',
        'Este título não está disponível para assistir no Open Stream.',
      );
    }
    const asset = await this.db
      .selectFrom('media_assets')
      .select(['id', 'duration_seconds', 'poster_key'])
      .where('title_id', '=', title.id)
      .where(sql<boolean>`season_number IS NOT DISTINCT FROM ${season}`)
      .where(sql<boolean>`episode_number IS NOT DISTINCT FROM ${episode}`)
      .where('status', '=', 'ready')
      .executeTakeFirst();
    if (!asset) {
      throw Errors.notFound('O vídeo deste título ainda não está disponível.');
    }

    const sessionId = await this.openSession(viewer, authSessionId, {
      media_asset_id: asset.id,
      license_id: license.id,
      title_id: title.id,
      season_number: season,
      episode_number: episode,
      origin: target.origin ?? null,
    });

    const [progress, tracks, episodeRow, audioTracks, markers, prefs, next] = await Promise.all([
      this.db
        .selectFrom('playback_progress')
        .select(['position_seconds', 'duration_seconds', 'completed'])
        .where('profile_id', '=', viewer.profileId)
        .where('title_id', '=', title.id)
        .where(sql<boolean>`season_number IS NOT DISTINCT FROM ${season}`)
        .where(sql<boolean>`episode_number IS NOT DISTINCT FROM ${episode}`)
        .executeTakeFirst(),
      this.db
        .selectFrom('text_tracks')
        .select(['language', 'label', 'storage_key'])
        .where('media_asset_id', '=', asset.id)
        .orderBy('language')
        .execute(),
      season === null
        ? undefined
        : this.db
            .selectFrom('episodes as e')
            .innerJoin('seasons as s', 's.id', 'e.season_id')
            .select('e.name')
            .where('s.title_id', '=', title.id)
            .where('s.season_number', '=', season)
            .where('e.episode_number', '=', episode!)
            .executeTakeFirst(),
      this.db
        .selectFrom('media_audio_tracks')
        .select(['language', 'label', 'is_default'])
        .where('media_asset_id', '=', asset.id)
        .orderBy('position')
        .execute(),
      this.db
        .selectFrom('media_markers')
        .select(['kind', 'start_seconds', 'end_seconds'])
        .where('media_asset_id', '=', asset.id)
        .orderBy('start_seconds')
        .execute(),
      this.db
        .selectFrom('profiles')
        .select(['audio_language', 'subtitle_mode', 'subtitle_language', 'autoplay_next'])
        .where('id', '=', viewer.profileId)
        .executeTakeFirstOrThrow(),
      season === null ? null : this.nextEpisode(title.id, season, episode!),
    ]);

    const { token, expiresAt } = this.token(sessionId, asset.id);
    const base = `${this.streamBase}/${token}/${asset.id}`;
    return {
      sessionId,
      token,
      expiresAt,
      heartbeatIntervalSeconds: HEARTBEAT_SECONDS,
      manifests: { dash: `${base}/manifest.mpd`, hls: `${base}/master.m3u8` },
      posterUrl: asset.poster_key ? `${base}/poster.jpg` : null,
      durationSeconds: Number(asset.duration_seconds),
      startPositionSeconds: resumePosition(
        progress
          ? {
              positionSeconds: Number(progress.position_seconds),
              durationSeconds: Number(progress.duration_seconds),
              completed: progress.completed,
            }
          : undefined,
      ),
      textTracks: tracks.map((t) => ({
        language: t.language,
        label: t.label,
        url: `${base}/${t.storage_key.split('/').pop()}`,
      })),
      audioTracks: audioTracks.map((t) => ({
        language: t.language,
        label: t.label,
        isDefault: t.is_default,
      })),
      markers: markers.map((m) => ({
        kind: m.kind,
        startSeconds: Number(m.start_seconds),
        endSeconds: Number(m.end_seconds),
      })),
      // Preferências já resolvidas: o player só aplica (ADR 0039).
      preferences: {
        audioLanguage: prefs.audio_language ?? title.original_language ?? null,
        subtitleMode: prefs.subtitle_mode,
        subtitleLanguage: prefs.subtitle_language ?? viewer.locale.split('-')[0]!,
        autoplayNext: prefs.autoplay_next,
      },
      nextEpisode: next,
      title: {
        id: title.id,
        name: title.name,
        seasonNumber: season,
        episodeNumber: episode,
        episodeName: episodeRow?.name ?? null,
      },
      license: {
        kind: license.kind,
        ccVariant: license.cc_variant,
        attribution: license.attribution,
        sourceUrl: license.source_url,
      },
    };
  }

  /**
   * Próximo episódio com vídeo pronto, na ordem de temporada e episódio (pula episódios sem vídeo e
   * vira a temporada). Especiais (temporada 0) só seguem outros especiais.
   */
  private async nextEpisode(titleId: string, season: number, episode: number) {
    const row = await this.db
      .selectFrom('media_assets as a')
      .leftJoin('seasons as s', (j) =>
        j.onRef('s.title_id', '=', 'a.title_id').onRef('s.season_number', '=', 'a.season_number'),
      )
      .leftJoin('episodes as e', (j) =>
        j.onRef('e.season_id', '=', 's.id').onRef('e.episode_number', '=', 'a.episode_number'),
      )
      .select(['a.season_number', 'a.episode_number', 'e.name'])
      .where('a.title_id', '=', titleId)
      .where('a.status', '=', 'ready')
      .where(sql<boolean>`(a.season_number, a.episode_number) > (${season}, ${episode})`)
      .where((eb) => (season === 0 ? eb('a.season_number', '=', 0) : eb('a.season_number', '>', 0)))
      .orderBy('a.season_number')
      .orderBy('a.episode_number')
      .limit(1)
      .executeTakeFirst();
    return row
      ? { seasonNumber: row.season_number!, episodeNumber: row.episode_number!, name: row.name }
      : null;
  }

  async heartbeat(
    viewer: Viewer,
    sessionId: string,
    positionSeconds: number,
    quality?: PlaybackQuality,
  ) {
    const session = await this.owned(viewer, sessionId);
    await this.saveQuality(sessionId, quality);
    if (session.ended_at) throw ended(session.end_reason);
    if (!(await this.licenses.stillPlayable(session.license_id))) {
      await this.end(sessionId, 'license_revoked');
      throw ended('license_revoked');
    }
    await this.db
      .updateTable('playback_sessions')
      .set({ last_heartbeat_at: new Date() })
      .where('id', '=', sessionId)
      .execute();
    await this.saveProgress(session, positionSeconds);
    return this.token(sessionId, session.media_asset_id);
  }

  async stop(
    viewer: Viewer,
    sessionId: string,
    positionSeconds: number | undefined,
    quality?: PlaybackQuality,
  ) {
    const session = await this.owned(viewer, sessionId);
    // A qualidade vale mesmo para sessão já encerrada (ex.: o player falhou e avisou ao sair).
    await this.saveQuality(sessionId, quality);
    if (session.ended_at) return;
    if (positionSeconds !== undefined) {
      await this.saveProgress(session, positionSeconds);
    }
    await this.end(sessionId, 'stopped');
  }

  /**
   * Abre a sessão sob o limite de telas da conta: inícios da mesma conta são serializados, e o
   * mesmo login assiste uma coisa por vez.
   */
  private async openSession(
    viewer: Viewer,
    authSessionId: string,
    target: {
      media_asset_id: string;
      license_id: string;
      title_id: string;
      season_number: number | null;
      episode_number: number | null;
      origin: string | null;
    },
  ): Promise<string> {
    const maxStreams = await this.settings.get('playback.max_concurrent_streams');
    return this.db.transaction().execute(async (trx) => {
      // Serializa inícios da mesma conta para o limite de telas não ser furado em paralelo.
      await sql`SELECT pg_advisory_xact_lock(hashtextextended(${`playback:${viewer.userId}`}, 0))`.execute(
        trx,
      );
      // O mesmo dispositivo (sessão de login) assiste uma coisa por vez.
      await trx
        .updateTable('playback_sessions')
        .set({ ended_at: new Date(), end_reason: 'replaced' })
        .where('auth_session_id', '=', authSessionId)
        .where('ended_at', 'is', null)
        .execute();
      const { active } = await trx
        .selectFrom('playback_sessions')
        .select(({ fn }) => fn.countAll<string>().as('active'))
        .where('user_id', '=', viewer.userId)
        .where('ended_at', 'is', null)
        .where(
          'last_heartbeat_at',
          '>',
          sql<Date>`now() - make_interval(secs => ${STALE_AFTER_SECONDS})`,
        )
        .executeTakeFirstOrThrow();
      if (Number(active) >= maxStreams) {
        throw new AppError(
          HttpStatus.CONFLICT,
          'STREAM_LIMIT_REACHED',
          `Sua conta já está assistindo em ${maxStreams} ${maxStreams === 1 ? 'tela' : 'telas'}. Encerre uma delas para continuar.`,
        );
      }
      const row = await trx
        .insertInto('playback_sessions')
        .values({
          user_id: viewer.userId,
          profile_id: viewer.profileId,
          auth_session_id: authSessionId,
          ...target,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      return row.id;
    });
  }

  /**
   * Guarda as medidas do player. Contadores só crescem (o player manda o acumulado; um valor menor
   * vindo de um player reiniciado não apaga o que já houve); o tempo até começar é o primeiro.
   */
  private async saveQuality(sessionId: string, q: PlaybackQuality | undefined) {
    if (!q || Object.keys(q).length === 0) return;
    await this.db
      .updateTable('playback_sessions')
      .set((eb) => ({
        ...(q.startupMs !== undefined && {
          startup_ms: eb.fn.coalesce('startup_ms', eb.val(q.startupMs)),
        }),
        ...(q.rebufferCount !== undefined && {
          rebuffer_count: sql<number>`greatest(rebuffer_count, ${q.rebufferCount})`,
        }),
        ...(q.rebufferMs !== undefined && {
          rebuffer_ms: sql<number>`greatest(rebuffer_ms, ${q.rebufferMs})`,
        }),
        ...(q.bitrateKbps !== undefined && { bitrate_kbps: q.bitrateKbps }),
        ...(q.height !== undefined && { height: q.height }),
        ...(q.errorCode !== undefined && { error_code: q.errorCode }),
      }))
      .where('id', '=', sessionId)
      .execute();
  }

  private token(sessionId: string, assetId: string) {
    const expiresAt = Math.floor(Date.now() / 1000) + this.ttl;
    return {
      token: signPlaybackToken(this.secret, sessionId, assetId, expiresAt),
      expiresAt: new Date(expiresAt * 1000),
    };
  }

  private async owned(viewer: Viewer, sessionId: string) {
    const session = await this.db
      .selectFrom('playback_sessions as p')
      .leftJoin('media_assets as a', 'a.id', 'p.media_asset_id')
      .selectAll('p')
      .select('a.duration_seconds')
      .where('p.id', '=', sessionId)
      .where('p.user_id', '=', viewer.userId)
      .where('p.profile_id', '=', viewer.profileId)
      .executeTakeFirst();
    if (!session) throw Errors.notFound('Reprodução não encontrada.');
    return session;
  }

  private async end(sessionId: string, reason: PlaybackEndReason) {
    await this.db
      .updateTable('playback_sessions')
      .set({ ended_at: new Date(), end_reason: reason })
      .where('id', '=', sessionId)
      .where('ended_at', 'is', null)
      .execute();
  }

  private async saveProgress(
    session: {
      profile_id: string;
      title_id: string | null;
      season_number: number | null;
      episode_number: number | null;
      duration_seconds: string | null;
    },
    positionSeconds: number,
  ) {
    if (!session.title_id) return;
    const duration = Number(session.duration_seconds);
    const position = Math.min(Math.max(0, positionSeconds), duration);
    const completed = isCompleted(position, duration);
    const row = await this.db
      .insertInto('playback_progress')
      .values({
        profile_id: session.profile_id,
        title_id: session.title_id,
        season_number: session.season_number,
        episode_number: session.episode_number,
        position_seconds: position,
        duration_seconds: duration,
        completed,
      })
      .onConflict((oc) =>
        oc.columns(['profile_id', 'title_id', 'season_number', 'episode_number']).doUpdateSet({
          position_seconds: position,
          duration_seconds: duration,
          completed,
          updated_at: new Date(),
          // Assistir de novo devolve o título a "Continuar assistindo".
          dismissed_at: null,
        }),
      )
      .returning(sql<boolean>`xmax = 0`.as('inserted'))
      .executeTakeFirstOrThrow();
    // Começar um título (ou episódio) e terminar mudam as recomendações; os batimentos no meio, não.
    if (row.inserted || completed) await this.recommendations.markStale(session.profile_id);
  }
}
