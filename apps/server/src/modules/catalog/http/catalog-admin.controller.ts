import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ReqMeta, type RequestMeta } from '../../../platform/http/request-meta.js';
import { RateLimit } from '../../../platform/rate-limit/rate-limit.js';
import {
  CurrentAuth,
  RequirePermissions,
  type AuthContext,
} from '../../identity/http/auth.decorators.js';
import { CatalogAdminService } from '../application/catalog-admin.service.js';
import {
  AdminTitleDetailDto,
  AdminTitlePageDto,
  AdminTitleQueryDto,
  ImportResultDto,
  ImportTitleDto,
  MatchPageDto,
  MatchQueryDto,
  ResolveMatchDto,
  ResolveMatchResultDto,
  SetTitleStatusDto,
  SyncOverviewDto,
  TmdbSearchQueryDto,
  TmdbSearchResultDto,
  TriggerSyncDto,
  TriggerSyncResultDto,
} from './dto/catalog-admin.dto.js';

@ApiTags('admin')
@Controller('admin/catalog')
@RequirePermissions('admin.access', 'catalog.read')
export class CatalogAdminController {
  constructor(private readonly admin: CatalogAdminService) {}

  @Get('titles')
  @ApiOperation({ summary: 'Listar títulos do catálogo' })
  @ApiOkResponse({ type: AdminTitlePageDto })
  list(@Query() query: AdminTitleQueryDto): Promise<AdminTitlePageDto> {
    return this.admin.listTitles(query);
  }

  @Get('titles/:id')
  @ApiOperation({ summary: 'Detalhes de um título (ids externos, ofertas, indícios de direitos)' })
  @ApiOkResponse({ type: AdminTitleDetailDto })
  detail(@Param('id', ParseUUIDPipe) id: string): Promise<AdminTitleDetailDto> {
    return this.admin.getTitle(id);
  }

  @Post('titles/:id/status')
  @HttpCode(200)
  @RequirePermissions('admin.access', 'catalog.manage')
  @ApiOperation({ summary: 'Publicar ou ocultar um título (ocultar exige motivo)' })
  @ApiOkResponse({ type: AdminTitleDetailDto })
  setStatus(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetTitleStatusDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<AdminTitleDetailDto> {
    return this.admin.setStatus(auth.userId, id, dto.status, dto.reason, meta);
  }

  @Get('tmdb/search')
  @RequirePermissions('admin.access', 'catalog.manage')
  @RateLimit({ name: 'catalog.tmdb-search', limit: 60, windowSeconds: 60 })
  @ApiOperation({ summary: 'Buscar títulos no TMDB para importar' })
  @ApiOkResponse({ type: [TmdbSearchResultDto] })
  searchTmdb(@Query() query: TmdbSearchQueryDto): Promise<TmdbSearchResultDto[]> {
    return this.admin.searchTmdb(query.kind, query.q);
  }

  @Post('import')
  @HttpCode(200)
  @RequirePermissions('admin.access', 'catalog.manage')
  @RateLimit({ name: 'catalog.import', limit: 30, windowSeconds: 60 })
  @ApiOperation({ summary: 'Importar (ou atualizar) um título do TMDB' })
  @ApiOkResponse({ type: ImportResultDto })
  importTitle(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: ImportTitleDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<ImportResultDto> {
    return this.admin.importFromTmdb(auth.userId, dto.tmdbId, meta);
  }

  @Get('sync')
  @ApiOperation({ summary: 'Execuções de sincronização e situação da fila' })
  @ApiOkResponse({ type: SyncOverviewDto })
  syncOverview(): Promise<SyncOverviewDto> {
    return this.admin.syncOverview();
  }

  @Post('sync')
  @HttpCode(202)
  @RequirePermissions('admin.access', 'catalog.manage')
  @ApiOperation({ summary: 'Enfileirar uma sincronização' })
  @ApiOkResponse({ type: TriggerSyncResultDto })
  triggerSync(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: TriggerSyncDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<TriggerSyncResultDto> {
    return this.admin.triggerSync(auth.userId, dto.kind, meta);
  }

  @Get('matches')
  @ApiOperation({ summary: 'Correspondências do Internet Archive para revisão' })
  @ApiOkResponse({ type: MatchPageDto })
  matches(@Query() query: MatchQueryDto): Promise<MatchPageDto> {
    return this.admin.listMatches(query.status, query.page, query.pageSize);
  }

  @Post('matches/:id/resolve')
  @HttpCode(200)
  @RequirePermissions('admin.access', 'catalog.manage')
  @ApiOperation({ summary: 'Resolver uma correspondência (ligar, criar título ou descartar)' })
  @ApiOkResponse({ type: ResolveMatchResultDto })
  resolve(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResolveMatchDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<ResolveMatchResultDto> {
    return this.admin.resolveMatch(
      auth.userId,
      id,
      dto.action,
      {
        ...(dto.titleId ? { titleId: dto.titleId } : {}),
        ...(dto.tmdbId ? { tmdbId: dto.tmdbId } : {}),
      },
      meta,
    );
  }
}
