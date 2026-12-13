import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { LicenseCheck } from './application/license-check.service.js';
import { LicenseRetention } from './application/license-retention.service.js';
import { LicenseService } from './application/license.service.js';
import { LicensesAdminController } from './http/licenses-admin.controller.js';

/** Licenças: regra central da Fase 3 — sem licença válida, nada é reproduzido (ADR 0015). */
@Module({
  imports: [AuditModule],
  controllers: [LicensesAdminController],
  providers: [LicenseService, LicenseCheck],
  exports: [LicenseCheck, LicenseService],
})
export class LicensingModule {}

/** Checagem de licença e retenção de documentos, para o worker (sem controllers). */
@Module({
  imports: [AuditModule],
  providers: [LicenseCheck, LicenseRetention],
  exports: [LicenseCheck, LicenseRetention],
})
export class LicenseCheckModule {}
