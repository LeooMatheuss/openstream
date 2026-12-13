import {
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Res,
  StreamableFile,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Response } from 'express';
import { Public } from '../../identity/http/auth.decorators.js';
import { StreamDelivery } from '../application/stream-delivery.service.js';

/**
 * Entrega do vídeo ao player. Pública no sentido de não exigir cookie (players e CDNs não os enviam
 * em cada segmento): a autorização é o token assinado no caminho. Fora do OpenAPI, por não ser API.
 */
@ApiExcludeController()
@Controller('stream')
export class StreamController {
  constructor(private readonly delivery: StreamDelivery) {}

  @Get(':token/:assetId/:file')
  @Public()
  async file(
    @Param('token') token: string,
    @Param('assetId', ParseUUIDPipe) assetId: string,
    @Param('file') file: string,
    @Headers('range') range: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const validRange = range && /^bytes=\d*-\d*$/.test(range) ? range : undefined;
    const object = await this.delivery.open(token, assetId, file, validRange);
    res.setHeader(
      'Cache-Control',
      object.immutable ? 'private, max-age=86400, immutable' : 'private, no-cache',
    );
    res.setHeader('Accept-Ranges', 'bytes');
    // O player está em outra origem (app web): permite que ele leia as respostas.
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    if (object.contentRange) {
      res.status(206);
      res.setHeader('Content-Range', object.contentRange);
    }
    if (object.etag) res.setHeader('ETag', object.etag);
    return new StreamableFile(object.body, {
      type: object.contentType,
      length: object.contentLength,
    });
  }
}

/** Canais ao vivo: o HLS do MediaMTX repassado ao player, com o token de reprodução no caminho. */
@ApiExcludeController()
@Controller('live-stream')
export class LiveStreamController {
  constructor(private readonly delivery: StreamDelivery) {}

  @Get(':token/:channelId/:file')
  @Public()
  async file(
    @Param('token') token: string,
    @Param('channelId', ParseUUIDPipe) channelId: string,
    @Param('file') file: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const object = await this.delivery.openLive(token, channelId, file);
    // Playlists mudam a cada segmento; segmentos podem ficar um pouco no cache do navegador.
    res.setHeader('Cache-Control', object.playlist ? 'private, no-cache' : 'private, max-age=60');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    if (Buffer.isBuffer(object.body))
      return new StreamableFile(object.body, { type: object.contentType });
    return new StreamableFile(object.body, {
      type: object.contentType,
      length: object.contentLength,
    });
  }
}
