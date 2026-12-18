import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ReqMeta, type RequestMeta } from '../../../platform/http/request-meta.js';
import { RateLimit } from '../../../platform/rate-limit/rate-limit.js';
import {
  CurrentAuth,
  RequirePermissions,
  type AuthContext,
} from '../../identity/http/auth.decorators.js';
import { AnimeAdminService } from '../application/anime-admin.service.js';
import {
  AnimeDetailDto,
  AnimeListDto,
  AnimeListQueryDto,
  AnimeRefreshDto,
  LinkAnimeDto,
  ResolveAnimeCandidateDto,
  SetAnimeSeasonDto,
} from './dto/anime-admin.dto.js';

/**
 * Animes no painel (Fase 12, ADR 0037): ligação ao AniList, revisão de sugestões e duplicatas,
 * temporadas e obras relacionadas que ainda não estão no catálogo. Consultas ao AniList são
 * limitadas (a API aceita 30 por minuto para a instância inteira).
 */
@ApiTags('admin')
@Controller('admin/catalog/anime')
@RequirePermissions('admin.access', 'catalog.read')
export class AnimeAdminController {
  constructor(private readonly anime: AnimeAdminService) {}

  @Get()
  @ApiOperation({ summary: 'Animes do catálogo e a situação da ligação ao AniList' })
  @ApiOkResponse({ type: AnimeListDto })
  list(@Query() query: AnimeListQueryDto): Promise<AnimeListDto> {
    return this.anime.list({
      ...(query.status ? { status: query.status } : {}),
      ...(query.q ? { q: query.q } : {}),
      page: query.page,
      pageSize: query.pageSize,
    });
  }

  @Get(':titleId')
  @ApiOperation({ summary: 'Obras do AniList ligadas ao título, sugestões e obras que faltam' })
  @ApiOkResponse({ type: AnimeDetailDto })
  detail(@Param('titleId', ParseUUIDPipe) titleId: string): Promise<AnimeDetailDto> {
    return this.anime.detail(titleId);
  }

  @Post(':titleId/links')
  @HttpCode(200)
  @RequirePermissions('admin.access', 'catalog.manage')
  @RateLimit({ name: 'catalog.anilist', limit: 10, windowSeconds: 60 })
  @ApiOperation({ summary: 'Ligar uma obra do AniList ao título' })
  @ApiOkResponse({ type: AnimeDetailDto })
  link(
    @CurrentAuth() auth: AuthContext,
    @Param('titleId', ParseUUIDPipe) titleId: string,
    @Body() dto: LinkAnimeDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<AnimeDetailDto> {
    return this.anime.link(auth.userId, titleId, dto.anilistId, dto.seasonNumber, meta);
  }

  @Delete(':titleId/links/:anilistId')
  @RequirePermissions('admin.access', 'catalog.manage')
  @RateLimit({ name: 'catalog.anilist', limit: 10, windowSeconds: 60 })
  @ApiOperation({ summary: 'Desligar uma obra (ela não volta na ligação automática)' })
  @ApiOkResponse({ type: AnimeDetailDto })
  unlink(
    @CurrentAuth() auth: AuthContext,
    @Param('titleId', ParseUUIDPipe) titleId: string,
    @Param('anilistId', ParseIntPipe) anilistId: number,
    @ReqMeta() meta: RequestMeta,
  ): Promise<AnimeDetailDto> {
    return this.anime.unlink(auth.userId, titleId, anilistId, meta);
  }

  @Patch(':titleId/links/:anilistId')
  @RequirePermissions('admin.access', 'catalog.manage')
  @ApiOperation({ summary: 'Escolher a temporada de uma obra' })
  @ApiOkResponse({ type: AnimeDetailDto })
  setSeason(
    @CurrentAuth() auth: AuthContext,
    @Param('titleId', ParseUUIDPipe) titleId: string,
    @Param('anilistId', ParseIntPipe) anilistId: number,
    @Body() dto: SetAnimeSeasonDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<AnimeDetailDto> {
    return this.anime.setSeason(auth.userId, titleId, anilistId, dto.seasonNumber, meta);
  }

  @Post('candidates/:id/resolve')
  @HttpCode(200)
  @RequirePermissions('admin.access', 'catalog.manage')
  @RateLimit({ name: 'catalog.anilist', limit: 10, windowSeconds: 60 })
  @ApiOperation({ summary: 'Aceitar (ligar) ou recusar uma sugestão do AniList' })
  @ApiOkResponse({ type: AnimeDetailDto })
  resolve(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResolveAnimeCandidateDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<AnimeDetailDto> {
    return this.anime.resolve(auth.userId, id, dto.action, meta);
  }

  @Post(':titleId/refresh')
  @HttpCode(200)
  @RequirePermissions('admin.access', 'catalog.manage')
  @RateLimit({ name: 'catalog.anilist', limit: 10, windowSeconds: 60 })
  @ApiOperation({ summary: 'Ligar ou atualizar agora pelo AniList' })
  @ApiOkResponse({ type: AnimeRefreshDto })
  refresh(
    @CurrentAuth() auth: AuthContext,
    @Param('titleId', ParseUUIDPipe) titleId: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<AnimeRefreshDto> {
    return this.anime.refresh(auth.userId, titleId, meta);
  }
}
