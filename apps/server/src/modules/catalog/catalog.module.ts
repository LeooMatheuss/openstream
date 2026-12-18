import { Module, type DynamicModule } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { PlaybackModule } from '../playback/playback.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { AnimeAdminService } from './application/anime-admin.service.js';
import { AvailabilityAdminService } from './application/availability-admin.service.js';
import { AnimeSyncService } from './application/anime-sync.service.js';
import { CatalogAdminService } from './application/catalog-admin.service.js';
import { CatalogCurationService } from './application/catalog-curation.service.js';
import { CatalogQueryService } from './application/catalog-query.service.js';
import { CatalogSearchService } from './application/catalog-search.service.js';
import { CATALOG_FETCH, CatalogSources } from './application/catalog-sources.js';
import { CatalogSyncService } from './application/catalog-sync.service.js';
import { OfferCheckService } from './application/offer-check.service.js';
import { SearchIndexer, SearchIndexOutboxHandler } from './application/search-indexer.service.js';
import { TitleImporter } from './application/title-importer.service.js';
import { AnimeAdminController } from './http/anime-admin.controller.js';
import { AvailabilityAdminController } from './http/availability-admin.controller.js';
import { CatalogAdminController } from './http/catalog-admin.controller.js';
import { CatalogCurationController } from './http/catalog-curation.controller.js';
import { CatalogController } from './http/catalog.controller.js';

const services = [
  CatalogSources,
  TitleImporter,
  SearchIndexer,
  CatalogSyncService,
  AnimeSyncService,
  OfferCheckService,
  SearchIndexOutboxHandler,
];

/** Serviços do catálogo usados pela API, pelo worker e pela CLI (sincronização e indexação). */
@Module({})
export class CatalogCoreModule {
  /** `fetch` substitui o acesso às APIs externas (fixtures em testes e no seed de desenvolvimento). */
  static register(options: { fetch?: typeof fetch } = {}): DynamicModule {
    return {
      module: CatalogCoreModule,
      imports: [AuditModule],
      providers: [{ provide: CATALOG_FETCH, useValue: options.fetch ?? null }, ...services],
      exports: [CATALOG_FETCH, ...services],
    };
  }
}

/** Catálogo na API: leitura para quem assiste e gestão no painel. */
@Module({
  imports: [CatalogCoreModule.register(), IdentityModule, AuditModule, PlaybackModule],
  controllers: [
    CatalogController,
    CatalogAdminController,
    CatalogCurationController,
    AnimeAdminController,
    AvailabilityAdminController,
  ],
  providers: [
    CatalogQueryService,
    CatalogSearchService,
    CatalogAdminService,
    CatalogCurationService,
    AnimeAdminService,
    AvailabilityAdminService,
  ],
  exports: [CatalogQueryService, CatalogAdminService],
})
export class CatalogModule {}
