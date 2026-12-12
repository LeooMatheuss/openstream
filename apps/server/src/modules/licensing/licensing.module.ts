import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { LicenseCheck } from './application/license-check.service.js';
import { LicenseService } from './application/license.service.js';
import { LicensesAdminController } from './http/licenses-admin.controller.js';

/** Licenças: regra central da Fase 3 — sem licença válida, nada é reproduzido (ADR 0015). */
@Module({
  imports: [AuditModule],
  controllers: [LicensesAdminController],
  providers: [LicenseService, LicenseCheck],
  exports: [LicenseCheck],
})
export class LicensingModule {}

/** Só a checagem de licença, para o worker (sem controllers). */
@Module({ providers: [LicenseCheck], exports: [LicenseCheck] })
export class LicenseCheckModule {}
