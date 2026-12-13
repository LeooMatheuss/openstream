import type { INestApplicationContext, Type } from '@nestjs/common';
import { APP_CONFIG } from '../platform/config/config.js';
import { KYSELY } from '../platform/database/database.js';
import { ObjectStorage } from '../platform/storage/object-storage.js';
import { TitleImporter } from '../modules/catalog/application/title-importer.service.js';
import { PasswordHasher } from '../modules/identity/application/password-hasher.js';
import { ProfileService } from '../modules/identity/application/profile.service.js';
import { LicenseService } from '../modules/licensing/application/license.service.js';
import { ChannelService } from '../modules/live/application/channel.service.js';
import { MediaService } from '../modules/media/application/media.service.js';
import { DemoService } from './demo.service.js';

/** Monta a demonstração com os serviços do app (os mesmos do painel), de qualquer módulo. */
export function demoServiceFrom(app: INestApplicationContext): DemoService {
  const get = <T>(token: Type<T> | symbol): T => app.get<T>(token as Type<T>, { strict: false });
  return new DemoService({
    db: get(KYSELY),
    config: get(APP_CONFIG),
    storage: get(ObjectStorage),
    hasher: get(PasswordHasher),
    profiles: get(ProfileService),
    importer: get(TitleImporter),
    licenses: get(LicenseService),
    media: get(MediaService),
    channels: get(ChannelService),
  });
}
