import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { APP_CONFIG, type AppConfig } from '../../../platform/config/config.js';
import { KYSELY, type Db } from '../../../platform/database/database.js';
import { AppError, Errors } from '../../../platform/http/problem.js';
import { ObjectNotFoundError, ObjectStorage } from '../../../platform/storage/object-storage.js';
import { contentTypeOf, PACKAGE_FILE } from '../../media/domain/packaging.js';
import { verifyPlaybackToken } from '../domain/playback-token.js';
import { STALE_AFTER_SECONDS } from '../domain/sessions.js';

const CACHE_MS = 10_000;
const CACHE_MAX = 10_000;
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

  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(APP_CONFIG) config: AppConfig,
    private readonly storage: ObjectStorage,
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

  private async sessionActive(sessionId: string, resource: string): Promise<boolean> {
    const now = Date.now();
    const cached = this.sessions.get(sessionId);
    if (cached && cached.until > now) return cached.valid && cached.resource === resource;

    const row = await this.db
      .selectFrom('playback_sessions')
      .select('media_asset_id')
      .where('id', '=', sessionId)
      .where('ended_at', 'is', null)
      .where(
        'last_heartbeat_at',
        '>',
        sql<Date>`now() - make_interval(secs => ${STALE_AFTER_SECONDS})`,
      )
      .executeTakeFirst();
    const actual = row ? row.media_asset_id : resource;
    if (this.sessions.size >= CACHE_MAX) this.sessions.clear();
    this.sessions.set(sessionId, { valid: Boolean(row), resource: actual, until: now + CACHE_MS });
    return Boolean(row) && actual === resource;
  }
}
