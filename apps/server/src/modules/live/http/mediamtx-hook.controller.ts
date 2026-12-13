import { timingSafeEqual } from 'node:crypto';
import {
  Body,
  Controller,
  HttpCode,
  Inject,
  Post,
  Query,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { APP_CONFIG, type AppConfig } from '../../../platform/config/config.js';
import { RateLimit } from '../../../platform/rate-limit/rate-limit.js';
import { Public } from '../../identity/http/auth.decorators.js';
import { MediaMtxAuth, type MediaMtxAuthRequest } from '../application/mediamtx-auth.service.js';

/**
 * Gancho de autorização chamado pelo MediaMTX a cada envio de sinal, leitura ou chamada à API de
 * controle (`authMethod: http`). Só o MediaMTX conhece o segredo do endereço. Fora do OpenAPI.
 */
@ApiExcludeController()
@Controller('internal/mediamtx')
export class MediaMtxHookController {
  private readonly secret: Buffer;

  constructor(
    @Inject(APP_CONFIG) config: AppConfig,
    private readonly auth: MediaMtxAuth,
  ) {
    this.secret = Buffer.from(config.MEDIAMTX_SECRET);
  }

  @Post('auth')
  @Public()
  @HttpCode(200)
  @RateLimit({ name: 'mediamtx.auth', limit: 600, windowSeconds: 60 })
  async authorize(
    @Query('secret') secret: string | undefined,
    @Body() body: MediaMtxAuthRequest,
  ): Promise<void> {
    const given = Buffer.from(secret ?? '');
    const validHook = given.length === this.secret.length && timingSafeEqual(given, this.secret);
    if (!validHook || !(await this.auth.allowed(body ?? {}))) throw new UnauthorizedException();
  }
}
