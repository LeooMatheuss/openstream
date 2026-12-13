import { Module } from '@nestjs/common';
import { LicensingModule } from '../licensing/licensing.module.js';
import { LiveModule } from '../live/live.module.js';
import { IntegrationsService } from './application/integrations.service.js';
import { ReportsService } from './application/reports.service.js';
import { ReportsAdminController } from './http/reports-admin.controller.js';

/** Relatórios CSV e saúde das integrações (Fase 6). */
@Module({
  imports: [LicensingModule, LiveModule],
  controllers: [ReportsAdminController],
  providers: [ReportsService, IntegrationsService],
})
export class ReportsModule {}
