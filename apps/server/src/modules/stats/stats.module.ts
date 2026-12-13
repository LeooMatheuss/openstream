import { Module } from '@nestjs/common';
import { LicensingModule } from '../licensing/licensing.module.js';
import { ModerationModule } from '../moderation/moderation.module.js';
import { StatsRollup } from './application/stats-rollup.service.js';
import { StatsService } from './application/stats.service.js';
import { StatsAdminController } from './http/stats-admin.controller.js';

/** Estatísticas e monitoramento no painel (Fase 6, ADR 0025). */
@Module({
  imports: [LicensingModule, ModerationModule],
  controllers: [StatsAdminController],
  providers: [StatsService],
})
export class StatsModule {}

/** Consolidação diária, no worker. */
@Module({ providers: [StatsRollup], exports: [StatsRollup] })
export class StatsWorkerModule {}
