import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AccessTokenService } from './application/access-token.service.js';
import { AccountService } from './application/account.service.js';
import { AdminUsersService } from './application/admin-users.service.js';
import { AuthService } from './application/auth.service.js';
import { AuthorizationService } from './application/authorization.service.js';
import { LoginThrottleService } from './application/login-throttle.service.js';
import { PasswordHasher } from './application/password-hasher.js';
import { ProfileService } from './application/profile.service.js';
import { SessionService } from './application/session.service.js';
import { ViewerService } from './application/viewer.service.js';
import { AdminUsersController } from './http/admin-users.controller.js';
import { AuthController } from './http/auth.controller.js';
import { AuthGuard, PermissionsGuard } from './http/auth.guard.js';
import { DataExportService } from './application/data-export.service.js';
import { MeController } from './http/me.controller.js';
import { MaturityRatingsController, ProfilesController } from './http/profiles.controller.js';

@Module({
  controllers: [
    AuthController,
    MeController,
    ProfilesController,
    MaturityRatingsController,
    AdminUsersController,
  ],
  providers: [
    AccessTokenService,
    AccountService,
    DataExportService,
    AdminUsersService,
    AuthService,
    AuthorizationService,
    LoginThrottleService,
    PasswordHasher,
    ProfileService,
    SessionService,
    ViewerService,
    // A ordem importa: autenticação antes da verificação de permissões.
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
  ],
  exports: [AuthorizationService, SessionService, ViewerService],
})
export class IdentityModule {}
