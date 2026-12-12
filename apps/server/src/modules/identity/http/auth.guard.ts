import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { Errors } from '../../../platform/http/problem.js';
import { AccessTokenService } from '../application/access-token.service.js';
import { AuthorizationService } from '../application/authorization.service.js';
import { SessionService } from '../application/session.service.js';
import { COOKIE_ACCESS } from '../identity.constants.js';
import { IS_PUBLIC, REQUIRED_PERMISSIONS } from './auth.decorators.js';

/** Guard global: toda rota exige autenticação, salvo as marcadas com @Public(). */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: AccessTokenService,
    private readonly sessions: SessionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [
      context.getHandler(),
      context.getClass(),
    ]);

    const header = req.get('authorization');
    const bearer = header?.startsWith('Bearer ') ? header.slice(7).trim() : undefined;
    const cookie = (req.cookies as Record<string, string> | undefined)?.[COOKIE_ACCESS];
    const token = bearer ?? cookie;

    if (token) {
      const claims = await this.tokens.verify(token);
      if (claims && !(await this.sessions.isRevoked(claims.sessionId))) {
        req.auth = { ...claims, via: bearer ? 'bearer' : 'cookie' };
      }
    }
    if (isPublic) return true;
    if (!req.auth) throw Errors.unauthorized();
    return true;
  }
}

/** Guard global: verifica @RequirePermissions() depois da autenticação. */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly authz: AuthorizationService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const required = this.reflector.getAllAndOverride<string[] | undefined>(REQUIRED_PERMISSIONS, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required?.length) return true;
    const auth = context.switchToHttp().getRequest<Request>().auth;
    if (!auth) throw Errors.unauthorized();
    if (!(await this.authz.hasPermissions(auth.userId, required))) throw Errors.forbidden();
    return true;
  }
}
