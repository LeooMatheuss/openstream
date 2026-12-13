import { Body, Controller, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RateLimit } from '../../../platform/rate-limit/rate-limit.js';
import { ViewerService } from '../../identity/application/viewer.service.js';
import { CurrentAuth, type AuthContext } from '../../identity/http/auth.decorators.js';
import { PlaybackService } from '../application/playback.service.js';
import {
  HeartbeatDto,
  LivePlaybackSessionDto,
  PlaybackSessionDto,
  StartLivePlaybackDto,
  PlaybackTokenDto,
  StartPlaybackDto,
  StopPlaybackDto,
} from './dto/playback.dto.js';

@ApiTags('playback')
@Controller('playback/sessions')
export class PlaybackController {
  constructor(
    private readonly playback: PlaybackService,
    private readonly viewers: ViewerService,
  ) {}

  @Post()
  @HttpCode(200)
  @RateLimit({ name: 'playback.start', limit: 30, windowSeconds: 60 })
  @ApiOperation({
    summary: 'Iniciar reprodução',
    description:
      'Confere perfil, classificação, licença válida, vídeo pronto e limite de telas. ' +
      'Erros: NOT_LICENSED (403), STREAM_LIMIT_REACHED (409), PROFILE_NOT_SELECTED (409).',
  })
  @ApiOkResponse({ type: PlaybackSessionDto })
  async start(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: StartPlaybackDto,
  ): Promise<PlaybackSessionDto> {
    const viewer = await this.viewers.resolve(auth.userId, auth.sessionId);
    return this.playback.start(viewer, auth.sessionId, dto);
  }

  @Post('live')
  @HttpCode(200)
  @RateLimit({ name: 'playback.start', limit: 30, windowSeconds: 60 })
  @ApiOperation({
    summary: 'Assistir um canal ao vivo',
    description:
      'Confere perfil, classificação, canal publicado com licença válida e limite de telas. ' +
      'Batimento e encerramento são os mesmos das demais reproduções. ' +
      'Erros: NOT_FOUND, STREAM_LIMIT_REACHED (409), PROFILE_NOT_SELECTED (409).',
  })
  @ApiOkResponse({ type: LivePlaybackSessionDto })
  async startLive(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: StartLivePlaybackDto,
  ): Promise<LivePlaybackSessionDto> {
    const viewer = await this.viewers.resolve(auth.userId, auth.sessionId);
    return this.playback.startLive(viewer, auth.sessionId, dto.channelId);
  }

  @Post(':id/heartbeat')
  @HttpCode(200)
  @RateLimit({ name: 'playback.heartbeat', limit: 30, windowSeconds: 60 })
  @ApiOperation({
    summary: 'Batimento: grava o progresso, reconfere a licença e renova o token',
    description:
      'Responde 410 (PLAYBACK_REVOKED ou PLAYBACK_ENDED) quando a reprodução deve parar.',
  })
  @ApiOkResponse({ type: PlaybackTokenDto })
  async heartbeat(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: HeartbeatDto,
  ): Promise<PlaybackTokenDto> {
    const viewer = await this.viewers.resolve(auth.userId, auth.sessionId);
    return this.playback.heartbeat(viewer, id, dto.positionSeconds, dto.quality);
  }

  @Post(':id/stop')
  @HttpCode(204)
  @ApiOperation({ summary: 'Encerrar reprodução (libera a tela) e gravar a posição final' })
  @ApiNoContentResponse()
  async stop(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: StopPlaybackDto,
  ): Promise<void> {
    const viewer = await this.viewers.resolve(auth.userId, auth.sessionId);
    await this.playback.stop(viewer, id, dto.positionSeconds, dto.quality);
  }
}
