import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { PlaybackModule } from '../playback/playback.module.js';
import { HomeService } from './application/home.service.js';
import { PersonalService } from './application/personal.service.js';
import { RecommendationsAdminService } from './application/recommendations-admin.service.js';
import { ExperienceController } from './http/experience.controller.js';
import { RecommendationsAdminController } from './http/recommendations-admin.controller.js';
import { RecommendationsCoreModule } from './recommendations-core.module.js';

/**
 * Experiência personalizada por perfil (Fase 4; recomendações v2 na Fase 15, ADR 0040). Depende do catálogo (cartões e visibilidade) e da
 * reprodução (disponibilidade); o catálogo não depende dela.
 */
@Module({
  imports: [CatalogModule, IdentityModule, PlaybackModule, RecommendationsCoreModule],
  controllers: [ExperienceController, RecommendationsAdminController],
  providers: [HomeService, PersonalService, RecommendationsAdminService],
})
export class ExperienceModule {}
