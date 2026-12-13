import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { CatalogModule } from '../catalog/catalog.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { LicensingModule } from '../licensing/licensing.module.js';
import { LiveModule } from '../live/live.module.js';
import { ModerationService } from './application/moderation.service.js';
import { ModerationAdminController } from './http/moderation-admin.controller.js';
import { ModerationController } from './http/moderation.controller.js';

/** Denúncias, pedidos de retirada e a fila de moderação (Fase 6, ADR 0023). */
@Module({
  imports: [AuditModule, IdentityModule, CatalogModule, LiveModule, LicensingModule],
  controllers: [ModerationController, ModerationAdminController],
  providers: [ModerationService],
  exports: [ModerationService],
})
export class ModerationModule {}
