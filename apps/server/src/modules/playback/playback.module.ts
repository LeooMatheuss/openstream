import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module.js';
import { LicensingModule } from '../licensing/licensing.module.js';
import { LiveModule } from '../live/live.module.js';
import { PlaybackAvailability } from './application/playback-availability.service.js';
import { PlaybackService } from './application/playback.service.js';
import { StreamDelivery } from './application/stream-delivery.service.js';
import { PlaybackController } from './http/playback.controller.js';
import { LiveStreamController, StreamController } from './http/stream.controller.js';

/**
 * Reprodução própria: sessões, tokens, entrega dos pacotes e progresso por perfil (ADR 0017), e a
 * reprodução de canais ao vivo autorizados (ADR 0020).
 */
@Module({
  imports: [IdentityModule, LicensingModule, LiveModule],
  controllers: [PlaybackController, StreamController, LiveStreamController],
  providers: [PlaybackService, StreamDelivery, PlaybackAvailability],
  exports: [PlaybackAvailability],
})
export class PlaybackModule {}
