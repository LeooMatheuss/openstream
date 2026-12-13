import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ReqMeta, type RequestMeta } from '../../../platform/http/request-meta.js';
import { RateLimit } from '../../../platform/rate-limit/rate-limit.js';
import { ViewerService } from '../../identity/application/viewer.service.js';
import { CurrentAuth, Public, type AuthContext } from '../../identity/http/auth.decorators.js';
import { ModerationService } from '../application/moderation.service.js';
import {
  ConfirmTakedownDto,
  CreateReportDto,
  ReportCreatedDto,
  TakedownRequestDto,
} from './dto/moderation.dto.js';

const HOUR = 3600;

/** Denúncias pelo app (perfil escolhido) e pedidos de retirada pela página pública (ADR 0023). */
@ApiTags('moderation')
@Controller()
export class ModerationController {
  constructor(
    private readonly moderation: ModerationService,
    private readonly viewers: ViewerService,
  ) {}

  @Post('reports')
  @HttpCode(200)
  @RateLimit({ name: 'moderation.report', limit: 20, windowSeconds: HOUR })
  @ApiOperation({
    summary: 'Denunciar um título ou canal',
    description: 'Erros: REPORT_SUBJECT_REQUIRED, NOT_FOUND.',
  })
  @ApiOkResponse({ type: ReportCreatedDto })
  async report(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: CreateReportDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<ReportCreatedDto> {
    const viewer = await this.viewers.resolve(auth.userId, auth.sessionId);
    return this.moderation.report(viewer, dto, meta);
  }

  @Post('takedown-requests')
  @Public()
  @HttpCode(202)
  @RateLimit({ name: 'moderation.takedown', limit: 5, windowSeconds: HOUR })
  @ApiOperation({
    summary: 'Pedido de retirada por titular de direitos (sem conta)',
    description:
      'Envia um e-mail de confirmação; o pedido só entra na fila depois de confirmado. ' +
      'Erros: CONTENT_URL_INVALID, CONTENT_NOT_FOUND, GOOD_FAITH_REQUIRED.',
  })
  @ApiAcceptedResponse()
  async takedown(@Body() dto: TakedownRequestDto, @ReqMeta() meta: RequestMeta): Promise<void> {
    await this.moderation.requestTakedown(dto, meta);
  }

  @Post('takedown-requests/confirm')
  @Public()
  @HttpCode(204)
  @RateLimit({ name: 'moderation.takedown-confirm', limit: 20, windowSeconds: HOUR })
  @ApiOperation({
    summary: 'Confirmar o e-mail do pedido de retirada',
    description: 'Erros: INVALID_TOKEN.',
  })
  @ApiNoContentResponse()
  async confirm(@Body() dto: ConfirmTakedownDto, @ReqMeta() meta: RequestMeta): Promise<void> {
    await this.moderation.confirmTakedown(dto.token, meta);
  }
}
