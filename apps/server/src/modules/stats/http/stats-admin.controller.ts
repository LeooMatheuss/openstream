import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '../../identity/http/auth.decorators.js';
import { StatsService } from '../application/stats.service.js';
import { DashboardDto, MonitoringDto } from './dto/stats.dto.js';

@ApiTags('admin')
@Controller('admin/stats')
@RequirePermissions('admin.access', 'reports.read')
export class StatsAdminController {
  constructor(private readonly stats: StatsService) {}

  @Get('dashboard')
  @ApiOperation({
    summary: 'Painel: agora, últimos 30 dias, qualidade, licenças, canais e denúncias',
  })
  @ApiOkResponse({ type: DashboardDto })
  dashboard(): Promise<DashboardDto> {
    return this.stats.dashboard();
  }

  @Get('playback')
  @ApiOperation({ summary: 'Monitoramento: reproduções em andamento e erros das últimas 24 h' })
  @ApiOkResponse({ type: MonitoringDto })
  monitoring(): Promise<MonitoringDto> {
    return this.stats.monitoring();
  }
}
