import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { MailService } from './mail/mail.service.js';
import { OutboxService } from './outbox/outbox.service.js';
import { RateLimiter, RateLimitGuard } from './rate-limit/rate-limit.js';
import { SettingsService } from './settings/settings.service.js';

/** Serviços transversais usados pelos módulos de domínio. */
@Global()
@Module({
  providers: [SettingsService, OutboxService, MailService, RateLimiter],
  exports: [SettingsService, OutboxService, MailService, RateLimiter],
})
export class PlatformModule {}

/** Guard de limite de taxa; registrado antes da autenticação para barrar abuso cedo. */
@Module({ providers: [{ provide: APP_GUARD, useClass: RateLimitGuard }] })
export class RateLimitModule {}
