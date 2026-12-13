import { timingSafeEqual } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { KYSELY, type Db } from '../../../platform/database/database.js';
import { channelIdFromPath, hashStreamKey } from '../domain/channel-rules.js';
import { MediaMtx } from './mediamtx.client.js';

/** Pedido de autorização que o MediaMTX envia ao gancho (`authMethod: http`). */
export interface MediaMtxAuthRequest {
  user?: string;
  password?: string;
  action?: string;
  path?: string;
  protocol?: string;
  ip?: string;
}

/**
 * Decide cada ação pedida ao MediaMTX:
 * - `publish`: só no caminho de um canal com envio pelo parceiro, não suspenso, com a chave certa;
 * - `read` e `api`: só com a credencial interna (a API lendo o HLS, o worker controlando caminhos);
 * - qualquer outra coisa: negado.
 */
@Injectable()
export class MediaMtxAuth {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    private readonly mtx: MediaMtx,
  ) {}

  async allowed(request: MediaMtxAuthRequest): Promise<boolean> {
    const user = request.user ?? '';
    const password = request.password ?? '';
    switch (request.action) {
      case 'read':
      case 'api':
        return this.mtx.isInternalCredential(user, password);
      case 'publish':
        return this.canPublish(request.path ?? '', password);
      default:
        return false;
    }
  }

  private async canPublish(path: string, key: string): Promise<boolean> {
    const channelId = channelIdFromPath(path);
    if (!channelId || !key) return false;
    const channel = await this.db
      .selectFrom('live_channels')
      .select(['source_kind', 'status', 'stream_key_hash'])
      .where('id', '=', channelId)
      .executeTakeFirst();
    if (!channel || channel.source_kind !== 'push' || channel.status === 'suspended') return false;
    if (!channel.stream_key_hash) return false;
    return timingSafeEqual(hashStreamKey(key), channel.stream_key_hash);
  }
}
