import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import {
  ApiBody,
  ApiConsumes,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { readBinaryBody } from '../../../platform/http/read-body.js';
import { ReqMeta, type RequestMeta } from '../../../platform/http/request-meta.js';
import {
  CurrentAuth,
  RequirePermissions,
  type AuthContext,
} from '../../identity/http/auth.decorators.js';
import { ChannelService, MAX_LOGO_BYTES } from '../application/channel.service.js';
import { MAX_GUIDE_BYTES } from '../application/epg.service.js';
import {
  ChannelAdminDto,
  ChannelInputDto,
  ChannelPageDto,
  ChannelQueryDto,
  GuideImportDto,
  StreamKeyDto,
  SuspendChannelDto,
} from './dto/live.dto.js';

const binaryBody = () => ApiBody({ schema: { type: 'string', format: 'binary' } });

@ApiTags('admin')
@Controller('admin/live/channels')
@RequirePermissions('admin.access', 'live.read')
export class LiveAdminController {
  constructor(private readonly channels: ChannelService) {}

  @Get()
  @ApiOperation({ summary: 'Listar canais ao vivo' })
  @ApiOkResponse({ type: ChannelPageDto })
  list(@Query() query: ChannelQueryDto): Promise<ChannelPageDto> {
    return this.channels.list(query);
  }

  @Post()
  @RequirePermissions('admin.access', 'live.manage')
  @ApiOperation({ summary: 'Cadastrar canal (rascunho)' })
  @ApiCreatedResponse({ type: ChannelAdminDto })
  create(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: ChannelInputDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<ChannelAdminDto> {
    return this.channels.create(auth.userId, dto, meta);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Canal: fonte, saúde, licenças e guia' })
  @ApiOkResponse({ type: ChannelAdminDto })
  detail(@Param('id', ParseUUIDPipe) id: string): Promise<ChannelAdminDto> {
    return this.channels.get(id);
  }

  @Put(':id')
  @RequirePermissions('admin.access', 'live.manage')
  @ApiOperation({ summary: 'Editar canal (trocar a fonte derruba o sinal atual)' })
  @ApiOkResponse({ type: ChannelAdminDto })
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ChannelInputDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<ChannelAdminDto> {
    return this.channels.update(auth.userId, id, dto, meta);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('admin.access', 'live.manage')
  @ApiOperation({ summary: 'Excluir canal em rascunho e sem licenças' })
  @ApiNoContentResponse()
  async remove(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    await this.channels.remove(auth.userId, id, meta);
  }

  @Post(':id/stream-key')
  @HttpCode(200)
  @RequirePermissions('admin.access', 'live.manage')
  @ApiOperation({ summary: 'Gerar ou trocar a chave de envio (mostrada uma única vez)' })
  @ApiOkResponse({ type: StreamKeyDto })
  rotateKey(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<StreamKeyDto> {
    return this.channels.rotateStreamKey(auth.userId, id, meta);
  }

  @Post(':id/publish')
  @HttpCode(200)
  @RequirePermissions('admin.access', 'live.manage')
  @ApiOperation({ summary: 'Publicar (exige licença aprovada e válida)' })
  @ApiOkResponse({ type: ChannelAdminDto })
  publish(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<ChannelAdminDto> {
    return this.channels.publish(auth.userId, id, meta);
  }

  @Post(':id/suspend')
  @HttpCode(200)
  @RequirePermissions('admin.access', 'live.manage')
  @ApiOperation({ summary: 'Suspender: tira do app, derruba o sinal e encerra as reproduções' })
  @ApiOkResponse({ type: ChannelAdminDto })
  suspend(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SuspendChannelDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<ChannelAdminDto> {
    return this.channels.suspend(auth.userId, id, dto.reason, meta);
  }

  @Put(':id/logo')
  @RequirePermissions('admin.access', 'live.manage')
  @ApiOperation({ summary: 'Enviar logotipo (PNG, JPEG ou WebP, até 1 MB)' })
  @ApiConsumes('application/octet-stream')
  @binaryBody()
  @ApiOkResponse({ type: ChannelAdminDto })
  async logo(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
    @ReqMeta() meta: RequestMeta,
  ): Promise<ChannelAdminDto> {
    return this.channels.setLogo(auth.userId, id, await readBinaryBody(req, MAX_LOGO_BYTES), meta);
  }

  @Put(':id/guide')
  @RequirePermissions('admin.access', 'live.manage')
  @ApiOperation({ summary: 'Importar guia de um arquivo XMLTV (até 20 MB)' })
  @ApiConsumes('application/octet-stream')
  @binaryBody()
  @ApiOkResponse({ type: GuideImportDto })
  async importGuide(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
    @ReqMeta() meta: RequestMeta,
  ): Promise<GuideImportDto> {
    return this.channels.importGuide(
      auth.userId,
      id,
      await readBinaryBody(req, MAX_GUIDE_BYTES),
      meta,
    );
  }

  @Post(':id/guide/sync')
  @HttpCode(200)
  @RequirePermissions('admin.access', 'live.manage')
  @ApiOperation({ summary: 'Atualizar o guia agora, pelo endereço configurado' })
  @ApiOkResponse({ type: GuideImportDto })
  syncGuide(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<GuideImportDto> {
    return this.channels.syncGuide(auth.userId, id, meta);
  }
}
