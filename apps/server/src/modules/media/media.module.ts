import { Module, type DynamicModule } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { MEDIA_FETCH, type FetchLike } from './application/media-fetch.js';
import { MediaProcessor } from './application/media-processor.js';
import { MediaTracksService } from './application/media-tracks.service.js';
import { MediaService } from './application/media.service.js';
import { MediaAdminController } from './http/media-admin.controller.js';

const fetchProvider = (fetchImpl?: FetchLike) => ({
  provide: MEDIA_FETCH,
  useValue: fetchImpl ?? (((input, init) => globalThis.fetch(input, init)) satisfies FetchLike),
});

/** Vídeos no painel (envio, importação, legendas). */
@Module({
  imports: [AuditModule],
  controllers: [MediaAdminController],
  providers: [MediaService, MediaTracksService],
})
export class MediaModule {}

/** Processamento no worker. */
@Module({})
export class MediaWorkerModule {
  static register(options: { fetch?: FetchLike } = {}): DynamicModule {
    return {
      module: MediaWorkerModule,
      providers: [fetchProvider(options.fetch), MediaProcessor],
      exports: [MEDIA_FETCH, MediaProcessor],
    };
  }
}
