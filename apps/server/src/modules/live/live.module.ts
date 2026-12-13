import { Module, type DynamicModule } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { LicensingModule } from '../licensing/licensing.module.js';
import { ChannelService } from './application/channel.service.js';
import { EpgService } from './application/epg.service.js';
import { LiveCatalog } from './application/live-catalog.service.js';
import { LiveSync } from './application/live-sync.service.js';
import { MediaMtxAuth } from './application/mediamtx-auth.service.js';
import { MEDIAMTX_FETCH, MediaMtx, type FetchLike } from './application/mediamtx.client.js';
import { LiveAdminController } from './http/live-admin.controller.js';
import { LiveController } from './http/live.controller.js';
import { MediaMtxHookController } from './http/mediamtx-hook.controller.js';

const fetchProvider = (fetchImpl?: FetchLike) => ({
  provide: MEDIAMTX_FETCH,
  useValue: fetchImpl ?? (((input, init) => globalThis.fetch(input, init)) satisfies FetchLike),
});

/**
 * Canais ao vivo autorizados (Fase 5, ADR 0020): cadastro e fontes no painel, catálogo para o app,
 * guia de programação e o gancho de autorização do MediaMTX. A reprodução fica no módulo playback.
 */
@Module({
  imports: [AuditModule, IdentityModule, LicensingModule],
  controllers: [LiveAdminController, LiveController, MediaMtxHookController],
  providers: [fetchProvider(), MediaMtx, MediaMtxAuth, ChannelService, EpgService, LiveCatalog],
  exports: [LiveCatalog, MediaMtx, ChannelService],
})
export class LiveModule {}

/** Worker: reconciliação com o MediaMTX, saúde das fontes e atualização dos guias. */
@Module({})
export class LiveWorkerModule {
  static register(options: { fetch?: FetchLike } = {}): DynamicModule {
    return {
      module: LiveWorkerModule,
      providers: [fetchProvider(options.fetch), MediaMtx, EpgService, LiveSync],
      exports: [LiveSync],
    };
  }
}
