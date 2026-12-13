import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ReqMeta, type RequestMeta } from '../../../platform/http/request-meta.js';
import {
  CurrentAuth,
  RequirePermissions,
  type AuthContext,
} from '../../identity/http/auth.decorators.js';
import { ModerationService } from '../application/moderation.service.js';
import {
  ApplyActionDto,
  LiftActionDto,
  ModerationDetailDto,
  ModerationPageDto,
  ModerationQueryDto,
  NoteDto,
  ResolveDto,
} from './dto/moderation.dto.js';

@ApiTags('admin')
@Controller('admin/moderation/reports')
@RequirePermissions('admin.access', 'moderation.read')
export class ModerationAdminController {
  constructor(private readonly moderation: ModerationService) {}

  @Get()
  @ApiOperation({ summary: 'Fila de denúncias e pedidos de retirada (pendentes por prazo)' })
  @ApiOkResponse({ type: ModerationPageDto })
  list(@Query() query: ModerationQueryDto): Promise<ModerationPageDto> {
    return this.moderation.list(query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Denúncia: conteúdo, quem denunciou, histórico e retirada' })
  @ApiOkResponse({ type: ModerationDetailDto })
  detail(@Param('id', ParseUUIDPipe) id: string): Promise<ModerationDetailDto> {
    return this.moderation.get(id);
  }

  @Post(':id/claim')
  @HttpCode(200)
  @RequirePermissions('admin.access', 'moderation.manage')
  @ApiOperation({ summary: 'Assumir a análise' })
  @ApiOkResponse({ type: ModerationDetailDto })
  claim(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<ModerationDetailDto> {
    return this.moderation.claim(auth.userId, id, meta);
  }

  @Post(':id/notes')
  @HttpCode(200)
  @RequirePermissions('admin.access', 'moderation.manage')
  @ApiOperation({ summary: 'Anotação interna' })
  @ApiOkResponse({ type: ModerationDetailDto })
  note(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: NoteDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<ModerationDetailDto> {
    return this.moderation.note(auth.userId, id, dto.body, meta);
  }

  @Post(':id/action')
  @HttpCode(200)
  @RequirePermissions('admin.access', 'moderation.manage')
  @ApiOperation({
    summary: 'Retirar do ar: ocultar título, suspender canal ou suspender a licença',
    description:
      'Erros: MODERATION_ACTION_ACTIVE, ACTION_NOT_APPLICABLE, NO_PLAYABLE_LICENSE, MODERATION_CLOSED.',
  })
  @ApiOkResponse({ type: ModerationDetailDto })
  apply(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApplyActionDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<ModerationDetailDto> {
    return this.moderation.applyAction(
      auth.userId,
      id,
      dto.action,
      dto.reason,
      dto.interim ?? false,
      meta,
    );
  }

  @Post(':id/lift')
  @HttpCode(200)
  @RequirePermissions('admin.access', 'moderation.manage')
  @ApiOperation({ summary: 'Desfazer a retirada' })
  @ApiOkResponse({ type: ModerationDetailDto })
  lift(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: LiftActionDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<ModerationDetailDto> {
    return this.moderation.liftAction(auth.userId, id, dto.note, meta);
  }

  @Post(':id/resolve')
  @HttpCode(200)
  @RequirePermissions('admin.access', 'moderation.manage')
  @ApiOperation({ summary: 'Concluir: procedente ou improcedente (avisa quem denunciou)' })
  @ApiOkResponse({ type: ModerationDetailDto })
  resolve(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResolveDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<ModerationDetailDto> {
    return this.moderation.resolve(auth.userId, id, dto.decision, dto.note, meta);
  }
}
