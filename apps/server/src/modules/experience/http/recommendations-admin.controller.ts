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
  StreamableFile,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import { ReqMeta, type RequestMeta } from '../../../platform/http/request-meta.js';
import { RateLimit } from '../../../platform/rate-limit/rate-limit.js';
import {
  CurrentAuth,
  RequirePermissions,
  type AuthContext,
} from '../../identity/http/auth.decorators.js';
import { RecommendationsAdminService } from '../application/recommendations-admin.service.js';
import {
  ExcludeTitleDto,
  RecommendationsOverviewDto,
  RecommendationWeightsDto,
} from './dto/recommendations-admin.dto.js';

@ApiTags('admin')
@Controller('admin/recommendations')
@RequirePermissions('admin.access', 'reports.read')
export class RecommendationsAdminController {
  constructor(private readonly admin: RecommendationsAdminService) {}

  @Get()
  @ApiOperation({
    summary: 'Recomendações: situação do cálculo, origem das reproduções, pesos e exclusões',
  })
  @ApiOkResponse({ type: RecommendationsOverviewDto })
  overview(): Promise<RecommendationsOverviewDto> {
    return this.admin.overview();
  }

  @Put('weights')
  @RequirePermissions('admin.access', 'recommendations.manage')
  @ApiOperation({
    summary: 'Alterar os pesos (o que não vier volta ao padrão) e recalcular todos os perfis',
  })
  @ApiOkResponse({ type: RecommendationWeightsDto })
  setWeights(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: RecommendationWeightsDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<RecommendationWeightsDto> {
    return this.admin.setWeights(dto, auth.userId, meta);
  }

  @Put('exclusions/:titleId')
  @HttpCode(204)
  @RequirePermissions('admin.access', 'recommendations.manage')
  @ApiOperation({ summary: 'Excluir um título das recomendações de todos os perfis' })
  @ApiNoContentResponse()
  async exclude(
    @CurrentAuth() auth: AuthContext,
    @Param('titleId', ParseUUIDPipe) titleId: string,
    @Body() dto: ExcludeTitleDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    await this.admin.exclude(titleId, dto.reason?.trim() || null, auth.userId, meta);
  }

  @Delete('exclusions/:titleId')
  @HttpCode(204)
  @RequirePermissions('admin.access', 'recommendations.manage')
  @ApiOperation({ summary: 'Voltar a recomendar um título excluído' })
  @ApiNoContentResponse()
  async include(
    @CurrentAuth() auth: AuthContext,
    @Param('titleId', ParseUUIDPipe) titleId: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    await this.admin.include(titleId, auth.userId, meta);
  }

  @Post('refresh')
  @HttpCode(202)
  @RequirePermissions('admin.access', 'recommendations.manage')
  @RateLimit({ name: 'recommendations.refresh', limit: 10, windowSeconds: 3600 })
  @ApiOperation({ summary: 'Recalcular agora as recomendações dos perfis ativos (no worker)' })
  @ApiAcceptedResponse()
  async refresh(@CurrentAuth() auth: AuthContext, @ReqMeta() meta: RequestMeta) {
    await this.admin.refreshAll(auth.userId, meta);
  }

  @Get('training-data.jsonl')
  @RequirePermissions('admin.access', 'recommendations.manage')
  @RateLimit({ name: 'recommendations.training', limit: 10, windowSeconds: 3600 })
  @ApiOperation({
    summary: 'Exportação anonimizada de interações para treino (JSON Lines)',
    description:
      'Só perfis que consentiram; perfil pseudonimizado a cada exportação; data na semana; títulos com 5 perfis ou mais. Fica na auditoria.',
  })
  @ApiProduces('application/x-ndjson')
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  async training(
    @CurrentAuth() auth: AuthContext,
    @ReqMeta() meta: RequestMeta,
  ): Promise<StreamableFile> {
    const { body } = await this.admin.trainingData(auth.userId, meta);
    const buffer = Buffer.from(body, 'utf8');
    const day = new Date().toISOString().slice(0, 10);
    return new StreamableFile(buffer, {
      type: 'application/x-ndjson; charset=utf-8',
      disposition: `attachment; filename="recomendacoes-treino-${day}.jsonl"`,
      length: buffer.length,
    });
  }
}
