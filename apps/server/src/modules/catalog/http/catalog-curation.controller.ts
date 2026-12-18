import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ReqMeta, type RequestMeta } from '../../../platform/http/request-meta.js';
import { RateLimit } from '../../../platform/rate-limit/rate-limit.js';
import {
  CurrentAuth,
  RequirePermissions,
  type AuthContext,
} from '../../identity/http/auth.decorators.js';
import { CatalogCurationService } from '../application/catalog-curation.service.js';
import {
  AddRelationDto,
  AdminFranchiseDto,
  CollectionSummaryDto,
  FranchiseInputDto,
  FranchiseSummaryDto,
  ImportCollectionResultDto,
  SetFranchiseTitlesDto,
  SetTitleAttributesDto,
  SetTitleTagsDto,
  TagDto,
  TagInputDto,
  TitleCurationDto,
} from './dto/catalog-curation.dto.js';

/** Curadoria do catálogo no painel: anime e formato, tags, relações, franquias e coleções. */
@ApiTags('admin')
@Controller('admin/catalog')
@RequirePermissions('admin.access', 'catalog.read')
export class CatalogCurationController {
  constructor(private readonly curation: CatalogCurationService) {}

  // ---------- Títulos ----------

  @Get('titles/:id/curation')
  @ApiOperation({ summary: 'Anime, formato, coleção, tags, relações e franquias de um título' })
  @ApiOkResponse({ type: TitleCurationDto })
  titleCuration(@Param('id', ParseUUIDPipe) id: string): Promise<TitleCurationDto> {
    return this.curation.titleCuration(id);
  }

  @Patch('titles/:id/attributes')
  @RequirePermissions('admin.access', 'catalog.manage')
  @ApiOperation({ summary: 'Marcar como anime e definir o formato' })
  @ApiOkResponse({ type: TitleCurationDto })
  setAttributes(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetTitleAttributesDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<TitleCurationDto> {
    return this.curation.setAttributes(
      auth.userId,
      id,
      { isAnime: dto.isAnime, format: dto.format ?? null },
      meta,
    );
  }

  @Put('titles/:id/tags')
  @RequirePermissions('admin.access', 'catalog.manage')
  @ApiOperation({
    summary: 'Definir a lista completa de tags do título (o AniList deixa de mudá-las)',
  })
  @ApiOkResponse({ type: TitleCurationDto })
  setTags(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetTitleTagsDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<TitleCurationDto> {
    return this.curation.setTitleTags(auth.userId, id, dto.tagIds, meta);
  }

  @Post('titles/:id/relations')
  @HttpCode(200)
  @RequirePermissions('admin.access', 'catalog.manage')
  @ApiOperation({ summary: 'Relacionar o título a outro (sequência, prequela, derivado…)' })
  @ApiOkResponse({ type: TitleCurationDto })
  addRelation(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddRelationDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<TitleCurationDto> {
    return this.curation.addRelation(auth.userId, id, dto.otherTitleId, dto.relation, meta);
  }

  @Delete('titles/:id/relations/:otherId')
  @RequirePermissions('admin.access', 'catalog.manage')
  @ApiOperation({ summary: 'Remover a relação entre dois títulos' })
  @ApiOkResponse({ type: TitleCurationDto })
  removeRelation(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('otherId', ParseUUIDPipe) otherId: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<TitleCurationDto> {
    return this.curation.removeRelation(auth.userId, id, otherId, meta);
  }

  // ---------- Tags ----------

  @Get('tags')
  @ApiOperation({ summary: 'Listar tags' })
  @ApiOkResponse({ type: [TagDto] })
  tags(): Promise<TagDto[]> {
    return this.curation.listTags();
  }

  @Post('tags')
  @RequirePermissions('admin.access', 'catalog.manage')
  @ApiOperation({ summary: 'Criar uma tag' })
  @ApiOkResponse({ type: TagDto })
  createTag(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: TagInputDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<TagDto> {
    return this.curation.createTag(auth.userId, dto, meta);
  }

  @Patch('tags/:id')
  @RequirePermissions('admin.access', 'catalog.manage')
  @ApiOperation({ summary: 'Editar o tipo e os nomes de uma tag' })
  @ApiOkResponse({ type: TagDto })
  updateTag(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TagInputDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<TagDto> {
    return this.curation.updateTag(auth.userId, id, dto, meta);
  }

  @Delete('tags/:id')
  @HttpCode(204)
  @RequirePermissions('admin.access', 'catalog.manage')
  @ApiOperation({ summary: 'Excluir uma tag (sai de todos os títulos)' })
  @ApiNoContentResponse()
  deleteTag(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    return this.curation.deleteTag(auth.userId, id, meta);
  }

  // ---------- Franquias ----------

  @Get('franchises')
  @ApiOperation({ summary: 'Listar franquias' })
  @ApiOkResponse({ type: [FranchiseSummaryDto] })
  franchises(): Promise<FranchiseSummaryDto[]> {
    return this.curation.listFranchises();
  }

  @Get('franchises/:id')
  @ApiOperation({ summary: 'Franquia com os títulos e as três ordens' })
  @ApiOkResponse({ type: AdminFranchiseDto })
  franchise(@Param('id', ParseUUIDPipe) id: string): Promise<AdminFranchiseDto> {
    return this.curation.getFranchise(id);
  }

  @Post('franchises')
  @RequirePermissions('admin.access', 'catalog.manage')
  @ApiOperation({ summary: 'Criar uma franquia' })
  @ApiOkResponse({ type: AdminFranchiseDto })
  createFranchise(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: FranchiseInputDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<AdminFranchiseDto> {
    return this.curation.createFranchise(auth.userId, dto, meta);
  }

  @Patch('franchises/:id')
  @RequirePermissions('admin.access', 'catalog.manage')
  @ApiOperation({ summary: 'Editar nome e descrição da franquia' })
  @ApiOkResponse({ type: AdminFranchiseDto })
  updateFranchise(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: FranchiseInputDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<AdminFranchiseDto> {
    return this.curation.updateFranchise(auth.userId, id, dto, meta);
  }

  @Put('franchises/:id/titles')
  @RequirePermissions('admin.access', 'catalog.manage')
  @ApiOperation({
    summary:
      'Regravar os títulos da franquia com as ordens de lançamento, cronológica e recomendada',
  })
  @ApiOkResponse({ type: AdminFranchiseDto })
  setFranchiseTitles(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetFranchiseTitlesDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<AdminFranchiseDto> {
    return this.curation.setFranchiseTitles(auth.userId, id, dto.entries, meta);
  }

  @Delete('franchises/:id')
  @HttpCode(204)
  @RequirePermissions('admin.access', 'catalog.manage')
  @ApiOperation({ summary: 'Excluir uma franquia (os títulos continuam no catálogo)' })
  @ApiNoContentResponse()
  deleteFranchise(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    return this.curation.deleteFranchise(auth.userId, id, meta);
  }

  // ---------- Coleções ----------

  @Get('collections')
  @ApiOperation({ summary: 'Coleções do TMDB no catálogo' })
  @ApiOkResponse({ type: [CollectionSummaryDto] })
  collections(): Promise<CollectionSummaryDto[]> {
    return this.curation.listCollections();
  }

  @Post('collections/:id/import-missing')
  @HttpCode(200)
  @RequirePermissions('admin.access', 'catalog.manage')
  @RateLimit({ name: 'catalog.import', limit: 30, windowSeconds: 60 })
  @ApiOperation({ summary: 'Importar do TMDB os filmes da coleção que faltam no catálogo' })
  @ApiOkResponse({ type: ImportCollectionResultDto })
  importMissing(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<ImportCollectionResultDto> {
    return this.curation.importCollectionParts(auth.userId, id, meta);
  }
}
