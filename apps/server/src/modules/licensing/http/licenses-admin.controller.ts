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
  Res,
  StreamableFile,
} from '@nestjs/common';
import {
  ApiBody,
  ApiConsumes,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { readBinaryBody } from '../../../platform/http/read-body.js';
import { ReqMeta, type RequestMeta } from '../../../platform/http/request-meta.js';
import { RateLimit } from '../../../platform/rate-limit/rate-limit.js';
import {
  CurrentAuth,
  RequirePermissions,
  type AuthContext,
} from '../../identity/http/auth.decorators.js';
import { LicenseService, MAX_DOCUMENT_BYTES } from '../application/license.service.js';
import {
  CreateLicenseDto,
  DocumentUploadQueryDto,
  LicenseDetailDto,
  LicenseInputDto,
  LicensePageDto,
  LicenseQueryDto,
  LicenseCalendarDto,
  LicensePendingDto,
  ReinstateLicenseDto,
  ReviewLicenseDto,
  RevokeLicenseDto,
  SuspendLicenseDto,
} from './dto/license.dto.js';

@ApiTags('admin')
@Controller('admin/licenses')
@RequirePermissions('admin.access', 'licenses.read')
export class LicensesAdminController {
  constructor(private readonly licenses: LicenseService) {}

  @Get()
  @ApiOperation({ summary: 'Listar licenças' })
  @ApiOkResponse({ type: LicensePageDto })
  list(@Query() query: LicenseQueryDto): Promise<LicensePageDto> {
    return this.licenses.list(query);
  }

  @Get('calendar')
  @ApiOperation({ summary: 'Hoje e região da instância (base das vigências)' })
  @ApiOkResponse({ type: LicenseCalendarDto })
  calendar(): LicenseCalendarDto {
    return this.licenses.calendar();
  }

  @Get('pending')
  @ApiOperation({
    summary: 'Pendências: vencendo em 30 dias, revisões atrasadas, suspensas e em revisão',
  })
  @ApiOkResponse({ type: LicensePendingDto })
  pending(): Promise<LicensePendingDto> {
    return this.licenses.pending();
  }

  @Post()
  @RequirePermissions('admin.access', 'licenses.manage')
  @ApiOperation({ summary: 'Cadastrar licença (rascunho)' })
  @ApiCreatedResponse({ type: LicenseDetailDto })
  create(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: CreateLicenseDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<LicenseDetailDto> {
    const { titleId, channelId, ...input } = dto;
    return this.licenses.create(auth.userId, { titleId, channelId }, input, meta);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Detalhes da licença, documentos e indícios das fontes' })
  @ApiOkResponse({ type: LicenseDetailDto })
  detail(@Param('id', ParseUUIDPipe) id: string): Promise<LicenseDetailDto> {
    return this.licenses.get(id);
  }

  @Put(':id')
  @RequirePermissions('admin.access', 'licenses.manage')
  @ApiOperation({ summary: 'Editar licença em rascunho ou recusada' })
  @ApiOkResponse({ type: LicenseDetailDto })
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: LicenseInputDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<LicenseDetailDto> {
    return this.licenses.update(auth.userId, id, dto, meta);
  }

  @Post(':id/submit')
  @HttpCode(200)
  @RequirePermissions('admin.access', 'licenses.manage')
  @ApiOperation({ summary: 'Enviar para revisão' })
  @ApiOkResponse({ type: LicenseDetailDto })
  submit(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<LicenseDetailDto> {
    return this.licenses.submit(auth.userId, id, meta);
  }

  @Post(':id/review')
  @HttpCode(200)
  @RequirePermissions('admin.access', 'licenses.approve')
  @ApiOperation({
    summary: 'Aprovar ou recusar (por outra pessoa, se a regra de quatro olhos estiver ligada)',
  })
  @ApiOkResponse({ type: LicenseDetailDto })
  review(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewLicenseDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<LicenseDetailDto> {
    return this.licenses.review(auth.userId, id, dto.decision, dto.note, meta);
  }

  @Post(':id/revoke')
  @HttpCode(200)
  @RequirePermissions('admin.access', 'licenses.approve')
  @ApiOperation({ summary: 'Revogar: encerra na hora as reproduções em andamento' })
  @ApiOkResponse({ type: LicenseDetailDto })
  revoke(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RevokeLicenseDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<LicenseDetailDto> {
    return this.licenses.revoke(auth.userId, id, dto.reason, meta);
  }

  @Post(':id/suspend')
  @HttpCode(200)
  @RequirePermissions('admin.access', 'licenses.approve')
  @ApiOperation({ summary: 'Suspender (temporário): encerra na hora as reproduções em andamento' })
  @ApiOkResponse({ type: LicenseDetailDto })
  suspend(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SuspendLicenseDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<LicenseDetailDto> {
    return this.licenses.suspend(auth.userId, id, dto.reason, meta);
  }

  @Post(':id/reinstate')
  @HttpCode(200)
  @RequirePermissions('admin.access', 'licenses.approve')
  @ApiOperation({ summary: 'Desfazer a suspensão' })
  @ApiOkResponse({ type: LicenseDetailDto })
  reinstate(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReinstateLicenseDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<LicenseDetailDto> {
    return this.licenses.reinstate(auth.userId, id, dto.note, meta);
  }

  @Post(':id/documents')
  @RequirePermissions('admin.access', 'licenses.manage')
  @RateLimit({ name: 'licenses.document', limit: 30, windowSeconds: 60 })
  @ApiOperation({ summary: 'Anexar documento (PDF, PNG, JPEG ou WebP; até 20 MB)' })
  @ApiConsumes('application/octet-stream')
  @ApiBody({ schema: { type: 'string', format: 'binary' } })
  @ApiCreatedResponse({ type: LicenseDetailDto })
  async addDocument(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: DocumentUploadQueryDto,
    @Req() req: Request,
    @ReqMeta() meta: RequestMeta,
  ): Promise<LicenseDetailDto> {
    const data = await readBinaryBody(req, MAX_DOCUMENT_BYTES);
    return this.licenses.addDocument(auth.userId, id, query.fileName, data, meta);
  }

  @Get(':id/documents/:documentId')
  @ApiOperation({ summary: 'Baixar documento' })
  @ApiProduces('application/octet-stream')
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  async document(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const doc = await this.licenses.document(id, documentId);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return new StreamableFile(doc.body, {
      type: doc.contentType,
      length: doc.sizeBytes,
      disposition: `attachment; filename*=UTF-8''${encodeURIComponent(doc.fileName)}`,
    });
  }

  @Delete(':id/documents/:documentId')
  @RequirePermissions('admin.access', 'licenses.manage')
  @ApiOperation({ summary: 'Remover documento de licença em rascunho ou recusada' })
  @ApiOkResponse({ type: LicenseDetailDto })
  removeDocument(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<LicenseDetailDto> {
    return this.licenses.removeDocument(auth.userId, id, documentId, meta);
  }
}
