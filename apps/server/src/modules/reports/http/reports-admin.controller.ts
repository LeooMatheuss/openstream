import { Controller, Get, Query, StreamableFile } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import { csvFile } from '../../../platform/http/csv.js';
import { Errors } from '../../../platform/http/problem.js';
import { RequirePermissions } from '../../identity/http/auth.decorators.js';
import { IntegrationsService } from '../application/integrations.service.js';
import { ReportsService } from '../application/reports.service.js';
import { IntegrationDto, PeriodQueryDto, PlaysReportQueryDto } from './dto/reports.dto.js';

const CSV = { schema: { type: 'string', format: 'binary' } } as const;

@ApiTags('admin')
@Controller('admin')
@RequirePermissions('admin.access', 'reports.read')
export class ReportsAdminController {
  constructor(
    private readonly reports: ReportsService,
    private readonly integrations: IntegrationsService,
  ) {}

  @Get('reports/plays.csv')
  @ApiOperation({ summary: 'CSV: reproduções por título ou canal no mês' })
  @ApiProduces('text/csv')
  @ApiOkResponse(CSV)
  async plays(@Query() q: PlaysReportQueryDto): Promise<StreamableFile> {
    const { header, rows } = await this.reports.plays(q.month, q.kind);
    return csvFile(`reproducoes-${q.kind}-${q.month}.csv`, header, rows);
  }

  @Get('reports/license-pending.csv')
  @ApiOperation({ summary: 'CSV: licenças vencendo, com revisão atrasada, suspensas e em revisão' })
  @ApiProduces('text/csv')
  @ApiOkResponse(CSV)
  async licenses(): Promise<StreamableFile> {
    const { header, rows } = await this.reports.licensePending();
    return csvFile('licencas-pendencias.csv', header, rows);
  }

  @Get('reports/moderation.csv')
  @ApiOperation({
    summary: 'CSV: denúncias e pedidos de retirada do período, com prazo cumprido ou não',
  })
  @ApiProduces('text/csv')
  @ApiOkResponse(CSV)
  async moderation(@Query() q: PeriodQueryDto): Promise<StreamableFile> {
    if (q.from > q.to)
      throw Errors.badRequest('INVALID_PERIOD', 'A data inicial é depois da final.');
    const { header, rows } = await this.reports.moderation(q.from, q.to);
    return csvFile(`moderacao-${q.from}-a-${q.to}.csv`, header, rows);
  }

  @Get('integrations')
  @ApiOperation({
    summary: 'Saúde das integrações (somente leitura; credenciais ficam no ambiente)',
  })
  @ApiOkResponse({ type: [IntegrationDto] })
  list(): Promise<IntegrationDto[]> {
    return this.integrations.list();
  }
}
