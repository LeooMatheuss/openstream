import { Readable } from 'node:stream';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { APP_CONFIG, type AppConfig } from '../../../platform/config/config.js';
import { KYSELY, type Db } from '../../../platform/database/database.js';
import { AppError, Errors } from '../../../platform/http/problem.js';
import { ObjectNotFoundError, ObjectStorage } from '../../../platform/storage/object-storage.js';
import { MediaMtx } from '../../live/application/mediamtx.client.js';
import { mtxPath } from '../../live/domain/channel-rules.js';
import { contentTypeOf, PACKAGE_FILE } from '../../media/domain/packaging.js';
import { verifyPlaybackToken } from '../domain/playback-token.js';
import { liveResource, STALE_AFTER_SECONDS } from './playback.service.js';

const CACHE_MS = 10_000;
/** Arquivos do HLS do MediaMTX: playlists, inicialização e segmentos fMP4. */
const LIVE_FILE = /^[A-Za-z0-9_-]{1,120}\.(m3u8|mp4|m4s)$/;
const CACHE_MAX = 10_000;
const liveUnavailable = () =>
  new AppError(
    HttpStatus.SERVICE_UNAVAILABLE,
    'LIVE_UNAVAILABLE',
    'O canal está sem sinal no momento.',
  );
const denied = () =>
  new AppError(HttpStatus.FORBIDDEN, 'PLAYBACK_DENIED', 'Reprodução não autorizada.');

/**
 * Entrega manifestos, segmentos, legendas e pôster de um pacote, só com token válido de uma sessão
 * de reprodução ativa. A validade da sessão é lembrada por 10 s: um vídeo pede vários segmentos por
 * segundo, e uma revogação de licença leva no máximo esse tempo para cortar a entrega.
 */
@Injectable()
export class StreamDelivery {
  private readonly secret: string;
  private readonly sessions = new Map<
    string,
    { valid: boolean; resource: string; until: number }
  >();
  /** Sessão de leitura do HLS no MediaMTX, por sessão de reprodução. */
  private readonly liveReaders = new Map<string, string>();

  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(APP_CONFIG) config: AppConfig,
    private readonly storage: ObjectStorage,
    private readonly mtx: MediaMtx,
  ) {
    this.secret = config.PLAYBACK_SIGNING_SECRET;
  }

  async open(token: string, assetId: string, file: string, range: string | undefined) {
    if (!PACKAGE_FILE.test(file)) throw Errors.notFound('Arquivo não encontrado.');
    const check = verifyPlaybackToken(this.secret, token, assetId);
    if (!check.ok) throw denied();
    if (!(await this.sessionActive(check.sessionId, assetId))) throw denied();
    try {
      const object = await this.storage.get(`packages/${assetId}/${file}`, range);
      return { ...object, contentType: contentTypeOf(file), immutable: file.endsWith('.m4s') };
    } catch (error) {
      if (error instanceof ObjectNotFoundError) throw Errors.notFound('Arquivo não encontrado.');
      throw error;
    }
  }

  /**
   * Canal ao vivo: repassa o HLS do MediaMTX (rede interna) ao player, com a mesma autorização dos
   * vídeos. Cada sessão de reprodução tem a sua sessão de leitura no MediaMTX.
   */
  async openLive(token: string, channelId: string, file: string) {
    if (!LIVE_FILE.test(file)) throw Errors.notFound('Arquivo não encontrado.');
    const resource = liveResource(channelId);
    const check = verifyPlaybackToken(this.secret, token, resource);
    if (!check.ok) throw denied();
    if (!(await this.sessionActive(check.sessionId, resource))) throw denied();

    const path = mtxPath(channelId);
    const playlist = file.endsWith('.m3u8');
    for (let attempt = 0; attempt < 2; attempt++) {
      let reader = this.liveReaders.get(check.sessionId);
      if (!reader) {
        reader = (await this.mtx.openHlsSession(path)) ?? undefined;
        if (!reader) throw liveUnavailable();
        if (this.liveReaders.size >= CACHE_MAX) this.liveReaders.clear();
        this.liveReaders.set(check.sessionId, reader);
      }
      const res = await this.mtx.hlsFile(path, file, reader);
      if (res.ok && res.body && playlist) {
        // O MediaMTX põe a sessão de leitura dele nos links; o player só precisa do token.
        const text = (await res.text()).replace(/\?session=[0-9a-f-]{36}/g, '');
        return { body: Buffer.from(text), contentType: 'application/vnd.apple.mpegurl', playlist };
      }
      if (res.ok && res.body) {
        return {
          body: Readable.fromWeb(res.body as WebReadableStream),
          contentType: res.headers.get('content-type') ?? 'video/mp4',
          contentLength: Number(res.headers.get('content-length')) || undefined,
          playlist,
        };
      }
      await res.arrayBuffer().catch(() => undefined);
      // Sessão de leitura expirada no MediaMTX (ou sinal reiniciado): abre outra e tenta de novo.
      this.liveReaders.delete(check.sessionId);
      if (res.status !== 404 && res.status !== 302) break;
    }
    throw liveUnavailable();
  }

  private async sessionActive(sessionId: string, resource: string): Promise<boolean> {
    const now = Date.now();
    const cached = this.sessions.get(sessionId);
    if (cached && cached.until > now) return cached.valid && cached.resource === resource;

    const row = await this.db
      .selectFrom('playback_sessions')
      .select(['media_asset_id', 'channel_id'])
      .where('id', '=', sessionId)
      .where('ended_at', 'is', null)
      .where(
        'last_heartbeat_at',
        '>',
        sql<Date>`now() - make_interval(secs => ${STALE_AFTER_SECONDS})`,
      )
      .executeTakeFirst();
    const actual = row
      ? row.channel_id
        ? liveResource(row.channel_id)
        : row.media_asset_id!
      : resource;
    if (this.sessions.size >= CACHE_MAX) this.sessions.clear();
    this.sessions.set(sessionId, { valid: Boolean(row), resource: actual, until: now + CACHE_MS });
    if (!row) this.liveReaders.delete(sessionId);
    return Boolean(row) && actual === resource;
  }
}
