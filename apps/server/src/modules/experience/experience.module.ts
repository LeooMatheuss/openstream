import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { LiveModule } from '../live/live.module.js';
import { PlaybackModule } from '../playback/playback.module.js';
import { HomeService } from './application/home.service.js';
import { PersonalService } from './application/personal.service.js';
import { RecommendationService } from './application/recommendations.service.js';
import { ExperienceController } from './http/experience.controller.js';

/**
 * Experiência personalizada por perfil (Fase 4). Depende do catálogo (cartões e visibilidade) e da
 * reprodução (disponibilidade); o catálogo não depende dela.
 */
@Module({
  imports: [CatalogModule, IdentityModule, LiveModule, PlaybackModule],
  controllers: [ExperienceController],
  providers: [HomeService, PersonalService, RecommendationService],
})
export class ExperienceModule {}
