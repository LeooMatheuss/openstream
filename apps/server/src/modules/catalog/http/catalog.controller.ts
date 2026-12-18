import { Controller, Get, Param, ParseIntPipe, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RateLimit } from '../../../platform/rate-limit/rate-limit.js';
import { ViewerService } from '../../identity/application/viewer.service.js';
import { CurrentAuth, type AuthContext } from '../../identity/http/auth.decorators.js';
import { PlaybackAvailability } from '../../playback/application/playback-availability.service.js';
import { CatalogQueryService } from '../application/catalog-query.service.js';
import { CatalogSearchService } from '../application/catalog-search.service.js';
import {
  CollectionDto,
  FranchiseDto,
  FranchiseQueryDto,
  GenreDto,
  PersonDto,
  SearchQueryDto,
  SearchResultDto,
  SeasonDetailDto,
  TitleDetailDto,
  WatchProviderDto,
} from './dto/catalog.dto.js';

/**
 * Catálogo para quem assiste. Exige um perfil ativo na sessão (`POST /me/profiles/:id/select`);
 * sem ele, responde 409 `PROFILE_NOT_SELECTED`.
 */
@ApiTags('catalog')
@Controller()
export class CatalogController {
  constructor(
    private readonly viewers: ViewerService,
    private readonly catalog: CatalogQueryService,
    private readonly searchService: CatalogSearchService,
    private readonly playback: PlaybackAvailability,
  ) {}

  @Get('titles/:id')
  @ApiOperation({ summary: 'Detalhes de um título' })
  @ApiOkResponse({ type: TitleDetailDto })
  async title(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<TitleDetailDto> {
    const viewer = await this.viewers.resolve(auth.userId, auth.sessionId);
    const title = await this.catalog.title(viewer, id);
    return { ...title, playback: await this.playback.forTitle(id, viewer.profileId) };
  }

  @Get('collections/:id')
  @ApiOperation({ summary: 'Coleção (saga de filmes do TMDB) com os títulos visíveis ao perfil' })
  @ApiOkResponse({ type: CollectionDto })
  async collection(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<CollectionDto> {
    const viewer = await this.viewers.resolve(auth.userId, auth.sessionId);
    return this.catalog.collection(viewer, id);
  }

  @Get('franchises/:id')
  @ApiOperation({
    summary: 'Franquia em ordem de lançamento, cronológica ou recomendada',
  })
  @ApiOkResponse({ type: FranchiseDto })
  async franchise(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: FranchiseQueryDto,
  ): Promise<FranchiseDto> {
    const viewer = await this.viewers.resolve(auth.userId, auth.sessionId);
    return this.catalog.franchise(viewer, id, query.order);
  }

  @Get('titles/:id/seasons/:number')
  @ApiOperation({ summary: 'Episódios de uma temporada' })
  @ApiOkResponse({ type: SeasonDetailDto })
  async season(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('number', ParseIntPipe) number: number,
  ): Promise<SeasonDetailDto> {
    const viewer = await this.viewers.resolve(auth.userId, auth.sessionId);
    const season = await this.catalog.season(viewer, id, number);
    const playable = await this.playback.forSeason(id, number, viewer.profileId);
    return {
      ...season,
      episodes: season.episodes.map((e) => ({
        ...e,
        playable: playable.get(e.number)?.available ?? false,
        progressSeconds: playable.get(e.number)?.progressSeconds ?? null,
        completed: playable.get(e.number)?.completed ?? false,
      })),
    };
  }

  @Get('people/:id')
  @ApiOperation({ summary: 'Pessoa e seus títulos no catálogo' })
  @ApiOkResponse({ type: PersonDto })
  async person(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<PersonDto> {
    const viewer = await this.viewers.resolve(auth.userId, auth.sessionId);
    return this.catalog.person(viewer, id);
  }

  @Get('search')
  @RateLimit({ name: 'catalog.search', limit: 120, windowSeconds: 60 })
  @ApiOperation({ summary: 'Buscar e filtrar títulos' })
  @ApiOkResponse({ type: SearchResultDto })
  async search(
    @CurrentAuth() auth: AuthContext,
    @Query() query: SearchQueryDto,
  ): Promise<SearchResultDto> {
    const viewer = await this.viewers.resolve(auth.userId, auth.sessionId);
    return this.searchService.query(viewer, query);
  }

  @Get('genres')
  @ApiOperation({ summary: 'Gêneros com títulos disponíveis para o perfil ativo' })
  @ApiOkResponse({ type: [GenreDto] })
  async genres(@CurrentAuth() auth: AuthContext): Promise<GenreDto[]> {
    const viewer = await this.viewers.resolve(auth.userId, auth.sessionId);
    return this.catalog.genres(viewer);
  }

  @Get('watch-providers')
  @ApiOperation({ summary: 'Serviços com títulos disponíveis na região' })
  @ApiOkResponse({ type: [WatchProviderDto] })
  watchProviders(): Promise<WatchProviderDto[]> {
    return this.catalog.watchProviders();
  }
}
