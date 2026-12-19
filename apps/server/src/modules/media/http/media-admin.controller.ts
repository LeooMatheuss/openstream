import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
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
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Errors } from '../../../platform/http/problem.js';
import { readBinaryBody } from '../../../platform/http/read-body.js';
import { ReqMeta, type RequestMeta } from '../../../platform/http/request-meta.js';
import { RateLimit } from '../../../platform/rate-limit/rate-limit.js';
import {
  CurrentAuth,
  RequirePermissions,
  type AuthContext,
} from '../../identity/http/auth.decorators.js';
import { PART_SIZE } from '../application/media-fetch.js';
import { MediaTracksService } from '../application/media-tracks.service.js';
import { MediaService } from '../application/media.service.js';
import { MAX_SUBTITLE_BYTES } from '../domain/subtitles.js';
import {
  ArchiveImportDto,
  CreateUploadDto,
  MediaAssetDto,
  MediaListQueryDto,
  TextTrackQueryDto,
  UpdateAudioTracksDto,
  UpdateMarkersDto,
  UploadPartResultDto,
  UploadSessionDto,
} from './dto/media.dto.js';

const binaryBody = () => ApiBody({ schema: { type: 'string', format: 'binary' } });

@ApiTags('admin')
@Controller('admin/media')
@RequirePermissions('admin.access', 'catalog.read')
export class MediaAdminController {
  constructor(
    private readonly media: MediaService,
    private readonly tracks: MediaTracksService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Vídeos de um título (todas as versões e episódios)' })
  @ApiOkResponse({ type: [MediaAssetDto] })
  list(@Query() query: MediaListQueryDto): Promise<MediaAssetDto[]> {
    return this.media.list(query.titleId);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Situação de um vídeo (envio, processamento, qualidades, legendas)' })
  @ApiOkResponse({ type: MediaAssetDto })
  detail(@Param('id', ParseUUIDPipe) id: string): Promise<MediaAssetDto> {
    return this.media.get(id);
  }

  @Get(':id/poster')
  @ApiOperation({ summary: 'Pôster gerado do vídeo' })
  @ApiProduces('image/jpeg')
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  async poster(
    @Param('id', ParseUUIDPipe) id: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const object = await this.media.poster(id);
    res.setHeader('Cache-Control', 'private, max-age=300');
    return new StreamableFile(object.body, { type: 'image/jpeg', length: object.contentLength });
  }

  @Post('uploads')
  @RequirePermissions('admin.access', 'media.manage')
  @ApiOperation({ summary: 'Iniciar envio em partes de um vídeo' })
  @ApiCreatedResponse({ type: UploadSessionDto })
  createUpload(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: CreateUploadDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<UploadSessionDto> {
    const { fileName, sizeBytes, ...target } = dto;
    return this.media.createUpload(auth.userId, target, { name: fileName, sizeBytes }, meta);
  }

  @Put(':id/parts/:partNumber')
  @RequirePermissions('admin.access', 'media.manage')
  @RateLimit({ name: 'media.part', limit: 600, windowSeconds: 60 })
  @ApiOperation({ summary: 'Enviar uma parte (16 MiB, exceto a última); reenviar substitui' })
  @ApiConsumes('application/octet-stream')
  @binaryBody()
  @ApiOkResponse({ type: UploadPartResultDto })
  async uploadPart(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('partNumber', ParseIntPipe) partNumber: number,
    @Req() req: Request,
  ): Promise<UploadPartResultDto> {
    if (partNumber < 1 || partNumber > 10_000) {
      throw Errors.badRequest('PART_OUT_OF_RANGE', 'Número de parte inválido.');
    }
    const data = await readBinaryBody(req, PART_SIZE);
    return this.media.uploadPart(id, partNumber, data);
  }

  @Post(':id/complete')
  @HttpCode(200)
  @RequirePermissions('admin.access', 'media.manage')
  @ApiOperation({ summary: 'Concluir o envio e enfileirar o processamento' })
  @ApiOkResponse({ type: MediaAssetDto })
  complete(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<MediaAssetDto> {
    return this.media.completeUpload(auth.userId, id, meta);
  }

  @Post('archive-imports')
  @RequirePermissions('admin.access', 'media.manage')
  @RateLimit({ name: 'media.archive-import', limit: 20, windowSeconds: 60 })
  @ApiOperation({ summary: 'Importar o vídeo de um item do Internet Archive ligado ao título' })
  @ApiCreatedResponse({ type: MediaAssetDto })
  importArchive(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: ArchiveImportDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<MediaAssetDto> {
    const { identifier, ...target } = dto;
    return this.media.importFromArchive(auth.userId, target, identifier, meta);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('admin.access', 'media.manage')
  @ApiOperation({ summary: 'Remover o vídeo (arquivos e pacote)' })
  @ApiNoContentResponse()
  async remove(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    await this.media.remove(auth.userId, id, meta);
  }

  @Post(':id/text-tracks')
  @RequirePermissions('admin.access', 'media.manage')
  @ApiOperation({ summary: 'Adicionar ou substituir legenda (WebVTT ou SRT, até 2 MB)' })
  @ApiConsumes('application/octet-stream')
  @binaryBody()
  @ApiCreatedResponse({ type: MediaAssetDto })
  async addTextTrack(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: TextTrackQueryDto,
    @Req() req: Request,
    @ReqMeta() meta: RequestMeta,
  ): Promise<MediaAssetDto> {
    const data = await readBinaryBody(req, MAX_SUBTITLE_BYTES);
    return this.media.addTextTrack(auth.userId, id, query, data, meta);
  }

  @Delete(':id/text-tracks/:trackId')
  @RequirePermissions('admin.access', 'media.manage')
  @ApiOperation({ summary: 'Remover legenda' })
  @ApiOkResponse({ type: MediaAssetDto })
  removeTextTrack(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('trackId', ParseUUIDPipe) trackId: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<MediaAssetDto> {
    return this.media.removeTextTrack(auth.userId, id, trackId, meta);
  }

  @Put(':id/audio-tracks')
  @RequirePermissions('admin.access', 'media.manage')
  @ApiOperation({
    summary: 'Corrigir idioma, rótulo e faixa principal dos áudios (reescreve os manifestos)',
  })
  @ApiOkResponse({ type: MediaAssetDto })
  updateAudioTracks(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateAudioTracksDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<MediaAssetDto> {
    return this.tracks.updateAudioTracks(auth.userId, id, body.tracks, meta);
  }

  @Put(':id/markers')
  @RequirePermissions('admin.access', 'media.manage')
  @ApiOperation({ summary: 'Definir abertura, recapitulação e créditos (lista completa)' })
  @ApiOkResponse({ type: MediaAssetDto })
  setMarkers(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateMarkersDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<MediaAssetDto> {
    return this.tracks.setMarkers(auth.userId, id, body.markers, meta);
  }

  @Post(':id/reprocess')
  @RequirePermissions('admin.access', 'media.manage')
  @RateLimit({ name: 'media.reprocess', limit: 10, windowSeconds: 60 })
  @ApiOperation({ summary: 'Processar de novo a partir do original (gera uma versão nova)' })
  @ApiCreatedResponse({ type: MediaAssetDto })
  reprocess(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<MediaAssetDto> {
    return this.tracks.reprocess(auth.userId, id, meta);
  }
}
