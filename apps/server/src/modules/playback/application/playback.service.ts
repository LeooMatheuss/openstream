import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { APP_CONFIG, type AppConfig } from '../../../platform/config/config.js';
import { KYSELY, type Db } from '../../../platform/database/database.js';
import type { PlaybackEndReason } from '../../../platform/database/schema.js';
import { AppError, Errors } from '../../../platform/http/problem.js';
import { SettingsService } from '../../../platform/settings/settings.service.js';
import type { Viewer } from '../../identity/application/viewer.service.js';
import { LicenseCheck } from '../../licensing/application/license-check.service.js';
import { LiveCatalog } from '../../live/application/live-catalog.service.js';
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
/** Sem batimento por este tempo, a sessão deixa de contar no limite de telas e de servir segmentos. */
export const STALE_AFTER_SECONDS = 180;

export interface PlaybackTarget {
  titleId: string;
  seasonNumber?: number | null;
  episodeNumber?: number | null;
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
  private readonly liveBase: string;
  private readonly locale: string;

  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(APP_CONFIG) config: AppConfig,
    private readonly licenses: LicenseCheck,
    private readonly settings: SettingsService,
    private readonly live: LiveCatalog,
  ) {
    this.secret = config.PLAYBACK_SIGNING_SECRET;
    this.ttl = config.PLAYBACK_TOKEN_TTL_SECONDS;
    this.streamBase = `${config.API_PUBLIC_URL.replace(/\/$/, '')}/v1/stream`;
    this.liveBase = `${config.API_PUBLIC_URL.replace(/\/$/, '')}/v1/live-stream`;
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
    });

    const [progress, tracks, episodeRow] = await Promise.all([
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

  /** Reprodução de um canal ao vivo autorizado (ADR 0020): sem progresso, com o mesmo limite de telas. */
  async startLive(viewer: Viewer, authSessionId: string, channelId: string) {
    const channel = await this.live.forPlayback(viewer, channelId);
    const sessionId = await this.openSession(viewer, authSessionId, {
      channel_id: channel.id,
      license_id: channel.license.id,
    });
    const { token, expiresAt } = this.token(sessionId, liveResource(channel.id));
    return {
      sessionId,
      token,
      expiresAt,
      heartbeatIntervalSeconds: HEARTBEAT_SECONDS,
      manifests: { hls: `${this.liveBase}/${token}/${channel.id}/index.m3u8` },
      channel: { id: channel.id, name: channel.name, logoUrl: channel.logoUrl },
      license: {
        kind: channel.license.kind,
        ccVariant: channel.license.cc_variant,
        attribution: channel.license.attribution,
        sourceUrl: channel.license.source_url,
      },
    };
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
    if (session.channel_id && !(await this.live.stillOnAir(session.channel_id))) {
      await this.end(sessionId, 'stopped');
      throw ended('stopped');
    }
    await this.db
      .updateTable('playback_sessions')
      .set({ last_heartbeat_at: new Date() })
      .where('id', '=', sessionId)
      .execute();
    if (session.channel_id) return this.token(sessionId, liveResource(session.channel_id));
    await this.saveProgress(session, positionSeconds);
    return this.token(sessionId, session.media_asset_id!);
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
    if (positionSeconds !== undefined && !session.channel_id) {
      await this.saveProgress(session, positionSeconds);
    }
    await this.end(sessionId, 'stopped');
  }

  /**
   * Abre a sessão sob o limite de telas da conta: inícios da mesma conta são serializados, e o
   * mesmo login assiste uma coisa por vez (vídeo ou canal).
   */
  private async openSession(
    viewer: Viewer,
    authSessionId: string,
    target:
      | {
          media_asset_id: string;
          license_id: string;
          title_id: string;
          season_number: number | null;
          episode_number: number | null;
        }
      | { channel_id: string; license_id: string },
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
    await this.db
      .insertInto('playback_progress')
      .values({
        profile_id: session.profile_id,
        title_id: session.title_id!,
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
      .execute();
  }
}

/** O token de um canal assina `channel:<id>` (nunca coincide com o id de um vídeo). */
export const liveResource = (channelId: string) => `channel:${channelId}`;
