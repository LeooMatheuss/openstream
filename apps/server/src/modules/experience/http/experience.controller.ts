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
} from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PageQueryDto } from '../../../platform/http/pagination.dto.js';
import { RateLimit } from '../../../platform/rate-limit/rate-limit.js';
import { ViewerService } from '../../identity/application/viewer.service.js';
import { CurrentAuth, type AuthContext } from '../../identity/http/auth.decorators.js';
import { CatalogQueryService } from '../../catalog/application/catalog-query.service.js';
import { TitleCardDto } from '../../catalog/http/dto/catalog.dto.js';
import { HomeService } from '../application/home.service.js';
import { PersonalService } from '../application/personal.service.js';
import {
  BrowseSignalDto,
  BrowseSignalResultDto,
  HistoryPageDto,
  HomeDto,
  RateDto,
  RecordSearchDto,
  SearchHistoryEntryDto,
  TitleStateDto,
} from './dto/experience.dto.js';

/**
 * Experiência do perfil ativo: página inicial personalizada, lista, avaliações, histórico e buscas
 * recentes. Exige perfil escolhido na sessão (409 `PROFILE_NOT_SELECTED`).
 */
@ApiTags('experience')
@Controller()
export class ExperienceController {
  constructor(
    private readonly viewers: ViewerService,
    private readonly home: HomeService,
    private readonly personal: PersonalService,
    private readonly catalog: CatalogQueryService,
  ) {}

  private viewer(auth: AuthContext) {
    return this.viewers.resolve(auth.userId, auth.sessionId);
  }

  @Get('catalog/home')
  @ApiOperation({ summary: 'Página inicial do perfil: continuar assistindo e fileiras' })
  @ApiOkResponse({ type: HomeDto })
  async homePage(@CurrentAuth() auth: AuthContext): Promise<HomeDto> {
    return this.home.home(await this.viewer(auth));
  }

  // ---------- Minha lista ----------

  @Get('me/list')
  @ApiOperation({ summary: 'Minha lista (mais recentes primeiro)' })
  @ApiOkResponse({ type: [TitleCardDto] })
  async list(@CurrentAuth() auth: AuthContext): Promise<TitleCardDto[]> {
    const viewer = await this.viewer(auth);
    return this.catalog.cardsFor(viewer, await this.personal.listIds(viewer));
  }

  @Put('me/list/:titleId')
  @HttpCode(204)
  @RateLimit({ name: 'experience.write', limit: 120, windowSeconds: 60 })
  @ApiOperation({ summary: 'Adicionar à minha lista (até 500 títulos)' })
  @ApiNoContentResponse()
  async addToList(
    @CurrentAuth() auth: AuthContext,
    @Param('titleId', ParseUUIDPipe) titleId: string,
  ) {
    await this.personal.addToList(await this.viewer(auth), titleId);
  }

  @Delete('me/list/:titleId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Tirar da minha lista' })
  @ApiNoContentResponse()
  async removeFromList(
    @CurrentAuth() auth: AuthContext,
    @Param('titleId', ParseUUIDPipe) titleId: string,
  ) {
    await this.personal.removeFromList(await this.viewer(auth), titleId);
  }

  // ---------- Avaliações e estado do título ----------

  @Get('me/titles/:titleId')
  @ApiOperation({ summary: 'Estado do título para o perfil (na lista, avaliação)' })
  @ApiOkResponse({ type: TitleStateDto })
  async titleState(
    @CurrentAuth() auth: AuthContext,
    @Param('titleId', ParseUUIDPipe) titleId: string,
  ): Promise<TitleStateDto> {
    return this.personal.titleState(await this.viewer(auth), titleId);
  }

  @Put('me/ratings/:titleId')
  @HttpCode(204)
  @RateLimit({ name: 'experience.write', limit: 120, windowSeconds: 60 })
  @ApiOperation({
    summary: 'Avaliar: amei, gostei ou não gostei (privado, usado nas recomendações)',
  })
  @ApiNoContentResponse()
  async rate(
    @CurrentAuth() auth: AuthContext,
    @Param('titleId', ParseUUIDPipe) titleId: string,
    @Body() dto: RateDto,
  ) {
    await this.personal.rate(await this.viewer(auth), titleId, dto.rating);
  }

  @Delete('me/ratings/:titleId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Remover avaliação' })
  @ApiNoContentResponse()
  async clearRating(
    @CurrentAuth() auth: AuthContext,
    @Param('titleId', ParseUUIDPipe) titleId: string,
  ) {
    await this.personal.clearRating(await this.viewer(auth), titleId);
  }

  @Put('me/not-interested/:titleId')
  @HttpCode(204)
  @RateLimit({ name: 'experience.write', limit: 120, windowSeconds: 60 })
  @ApiOperation({ summary: '"Não me interessa": tira o título das recomendações do perfil' })
  @ApiNoContentResponse()
  async notInterested(
    @CurrentAuth() auth: AuthContext,
    @Param('titleId', ParseUUIDPipe) titleId: string,
  ) {
    await this.personal.markNotInterested(await this.viewer(auth), titleId);
  }

  @Delete('me/not-interested/:titleId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Desfazer "não me interessa"' })
  @ApiNoContentResponse()
  async clearNotInterested(
    @CurrentAuth() auth: AuthContext,
    @Param('titleId', ParseUUIDPipe) titleId: string,
  ) {
    await this.personal.clearNotInterested(await this.viewer(auth), titleId);
  }

  // ---------- Sinais de navegação ----------

  @Post('me/signals')
  @HttpCode(200)
  @RateLimit({ name: 'experience.signals', limit: 240, windowSeconds: 60 })
  @ApiOperation({
    summary: 'Sinal de navegação (página, trailer, resultado de busca)',
    description:
      'Só é guardado se o perfil consentiu (ADR 0040); perfis infantis nunca guardam. Fica 90 dias.',
  })
  @ApiOkResponse({ type: BrowseSignalResultDto })
  async signal(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: BrowseSignalDto,
  ): Promise<BrowseSignalResultDto> {
    return this.personal.recordBrowseSignal(await this.viewer(auth), dto.titleId, dto.kind);
  }

  // ---------- Continuar assistindo e histórico ----------

  @Delete('me/continue-watching/:titleId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Tirar de "Continuar assistindo" (o histórico continua)' })
  @ApiNoContentResponse()
  async dismiss(
    @CurrentAuth() auth: AuthContext,
    @Param('titleId', ParseUUIDPipe) titleId: string,
  ) {
    await this.personal.dismissContinue(await this.viewer(auth), titleId);
  }

  @Get('me/history')
  @ApiOperation({ summary: 'Histórico de reprodução do perfil' })
  @ApiOkResponse({ type: HistoryPageDto })
  async history(
    @CurrentAuth() auth: AuthContext,
    @Query() query: PageQueryDto,
  ): Promise<HistoryPageDto> {
    return this.personal.history(await this.viewer(auth), query.page, query.pageSize);
  }

  @Delete('me/history/:entryId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Apagar um item do histórico (e o progresso dele)' })
  @ApiNoContentResponse()
  async deleteHistoryEntry(
    @CurrentAuth() auth: AuthContext,
    @Param('entryId', ParseUUIDPipe) entryId: string,
  ) {
    await this.personal.deleteHistoryEntry(await this.viewer(auth), entryId);
  }

  @Delete('me/history')
  @HttpCode(204)
  @ApiOperation({ summary: 'Apagar todo o histórico do perfil' })
  @ApiNoContentResponse()
  async clearHistory(@CurrentAuth() auth: AuthContext) {
    await this.personal.clearHistory(await this.viewer(auth));
  }

  // ---------- Buscas recentes ----------

  @Get('me/search-history')
  @ApiOperation({ summary: 'Buscas recentes do perfil (até 20)' })
  @ApiOkResponse({ type: [SearchHistoryEntryDto] })
  async searches(@CurrentAuth() auth: AuthContext): Promise<SearchHistoryEntryDto[]> {
    return this.personal.searchHistory(await this.viewer(auth));
  }

  @Post('me/search-history')
  @HttpCode(204)
  @RateLimit({ name: 'experience.write', limit: 120, windowSeconds: 60 })
  @ApiOperation({ summary: 'Guardar uma busca feita (ao enviar, não a cada tecla)' })
  @ApiNoContentResponse()
  async recordSearch(@CurrentAuth() auth: AuthContext, @Body() dto: RecordSearchDto) {
    await this.personal.recordSearch(await this.viewer(auth), dto.query);
  }

  @Delete('me/search-history/:id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Apagar uma busca recente' })
  @ApiNoContentResponse()
  async deleteSearch(@CurrentAuth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    await this.personal.deleteSearch(await this.viewer(auth), id);
  }

  @Delete('me/search-history')
  @HttpCode(204)
  @ApiOperation({ summary: 'Apagar todas as buscas recentes' })
  @ApiNoContentResponse()
  async clearSearches(@CurrentAuth() auth: AuthContext) {
    await this.personal.clearSearches(await this.viewer(auth));
  }
}
