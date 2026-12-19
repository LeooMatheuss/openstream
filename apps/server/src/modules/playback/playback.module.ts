import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module.js';
import { LicensingModule } from '../licensing/licensing.module.js';
import { RecommendationsCoreModule } from '../experience/recommendations-core.module.js';
import { PlaybackAvailability } from './application/playback-availability.service.js';
import { PlaybackService } from './application/playback.service.js';
import { StreamDelivery } from './application/stream-delivery.service.js';
import { PlaybackController } from './http/playback.controller.js';
import { StreamController } from './http/stream.controller.js';

/**
 * Reprodução própria: sessões, tokens, entrega dos pacotes e progresso por perfil (ADR 0017).
 */
@Module({
  imports: [IdentityModule, LicensingModule, RecommendationsCoreModule],
  controllers: [PlaybackController, StreamController],
  providers: [PlaybackService, StreamDelivery, PlaybackAvailability],
  exports: [PlaybackAvailability],
})
export class PlaybackModule {}
