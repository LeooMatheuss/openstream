import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ReqMeta, type RequestMeta } from '../../../platform/http/request-meta.js';
import { RateLimit } from '../../../platform/rate-limit/rate-limit.js';
import {
  CurrentAuth,
  RequirePermissions,
  type AuthContext,
} from '../../identity/http/auth.decorators.js';
import { AvailabilityAdminService } from '../application/availability-admin.service.js';
import {
  AdminProviderDto,
  AdminProvidersDto,
  OfferCheckResultDto,
  TitleAvailabilityDto,
  UpdateProviderDto,
} from './dto/availability-admin.dto.js';

/** Disponibilidade no painel (Fase 13, ADR 0038): serviços da região e ofertas por título. */
@ApiTags('admin')
@Controller('admin/catalog')
@RequirePermissions('admin.access', 'catalog.read')
export class AvailabilityAdminController {
  constructor(private readonly availability: AvailabilityAdminService) {}

  @Get('providers')
  @ApiOperation({ summary: 'Serviços de streaming, com exibição, ordem e títulos disponíveis' })
  @ApiOkResponse({ type: AdminProvidersDto })
  providers(): Promise<AdminProvidersDto> {
    return this.availability.providers();
  }

  @Patch('providers/:id')
  @RequirePermissions('admin.access', 'catalog.manage')
  @ApiOperation({ summary: 'Ligar/desligar a exibição de um serviço ou fixar a ordem' })
  @ApiOkResponse({ type: AdminProviderDto })
  updateProvider(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body() dto: UpdateProviderDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<AdminProviderDto> {
    return this.availability.updateProvider(
      auth.userId,
      id,
      {
        ...(dto.enabled !== undefined ? { enabled: dto.enabled } : {}),
        ...(dto.displayPriority !== undefined ? { displayPriority: dto.displayPriority } : {}),
      },
      meta,
    );
  }

  @Get('titles/:id/availability')
  @ApiOperation({ summary: 'Ofertas do título com estado, verificação e histórico' })
  @ApiOkResponse({ type: TitleAvailabilityDto })
  title(@Param('id', ParseUUIDPipe) id: string): Promise<TitleAvailabilityDto> {
    return this.availability.titleAvailability(id);
  }

  @Post('titles/:id/availability/check')
  @HttpCode(200)
  @RequirePermissions('admin.access', 'catalog.manage')
  @RateLimit({ name: 'catalog.offers-check', limit: 30, windowSeconds: 60 })
  @ApiOperation({ summary: 'Verificar agora no TMDB onde o título está disponível' })
  @ApiOkResponse({ type: OfferCheckResultDto })
  check(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<OfferCheckResultDto> {
    return this.availability.check(auth.userId, id, meta);
  }
}
