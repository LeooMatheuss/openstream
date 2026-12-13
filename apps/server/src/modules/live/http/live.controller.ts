import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Put,
  Query,
  Res,
  StreamableFile,
} from '@nestjs/common';
import {
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { RateLimit } from '../../../platform/rate-limit/rate-limit.js';
import { ViewerService } from '../../identity/application/viewer.service.js';
import { CurrentAuth, Public, type AuthContext } from '../../identity/http/auth.decorators.js';
import { ChannelService } from '../application/channel.service.js';
import { LiveCatalog } from '../application/live-catalog.service.js';
import {
  GuideDto,
  GuideQueryDto,
  LiveChannelDetailDto,
  LiveChannelDto,
  LiveListQueryDto,
} from './dto/live.dto.js';

/** Canais ao vivo para o perfil ativo (ADR 0020). */
@ApiTags('live')
@Controller()
export class LiveController {
  constructor(
    private readonly viewers: ViewerService,
    private readonly live: LiveCatalog,
    private readonly channels: ChannelService,
  ) {}

  private viewer(auth: AuthContext) {
    return this.viewers.resolve(auth.userId, auth.sessionId);
  }

  @Get('live/channels')
  @ApiOperation({ summary: 'Canais disponíveis ao perfil, com o que passa agora e a seguir' })
  @ApiOkResponse({ type: [LiveChannelDto] })
  async list(
    @CurrentAuth() auth: AuthContext,
    @Query() query: LiveListQueryDto,
  ): Promise<LiveChannelDto[]> {
    return this.live.list(await this.viewer(auth), query);
  }

  @Get('live/guide')
  @ApiOperation({ summary: 'Grade de programação (janela de até 24 horas)' })
  @ApiOkResponse({ type: GuideDto })
  async guide(@CurrentAuth() auth: AuthContext, @Query() query: GuideQueryDto): Promise<GuideDto> {
    return this.live.guide(await this.viewer(auth), query.from ?? new Date(), query.hours);
  }

  @Get('live/channels/:id')
  @ApiOperation({ summary: 'Canal: programação das próximas 24 horas e licença' })
  @ApiOkResponse({ type: LiveChannelDetailDto })
  async detail(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<LiveChannelDetailDto> {
    return this.live.detail(await this.viewer(auth), id);
  }

  @Get('live/channels/:id/logo')
  @Public()
  @ApiOperation({ summary: 'Logotipo do canal' })
  @ApiProduces('image/png', 'image/jpeg', 'image/webp')
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  async logo(
    @Param('id', ParseUUIDPipe) id: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const object = await this.channels.logo(id);
    // O endereço muda a cada novo logotipo (?v=), então pode ficar no cache.
    res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Content-Security-Policy', "default-src 'none'");
    return new StreamableFile(object.body, {
      type: object.contentType,
      length: object.contentLength,
    });
  }

  @Put('me/favorite-channels/:channelId')
  @HttpCode(204)
  @RateLimit({ name: 'experience.write', limit: 120, windowSeconds: 60 })
  @ApiOperation({ summary: 'Favoritar canal' })
  @ApiNoContentResponse()
  async favorite(
    @CurrentAuth() auth: AuthContext,
    @Param('channelId', ParseUUIDPipe) channelId: string,
  ) {
    await this.live.addFavorite(await this.viewer(auth), channelId);
  }

  @Delete('me/favorite-channels/:channelId')
  @HttpCode(204)
  @RateLimit({ name: 'experience.write', limit: 120, windowSeconds: 60 })
  @ApiOperation({ summary: 'Tirar dos favoritos' })
  @ApiNoContentResponse()
  async unfavorite(
    @CurrentAuth() auth: AuthContext,
    @Param('channelId', ParseUUIDPipe) channelId: string,
  ) {
    await this.live.removeFavorite(await this.viewer(auth), channelId);
  }
}
