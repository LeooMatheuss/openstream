import { createParamDecorator, SetMetadata, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

export interface AuthContext {
  userId: string;
  sessionId: string;
  /** Como o token chegou: cookie (navegador) ou cabeçalho Authorization (apps nativos). */
  via: 'cookie' | 'bearer';
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

export const IS_PUBLIC = 'openstream:public';
export const REQUIRED_PERMISSIONS = 'openstream:permissions';

/** Rota acessível sem autenticação. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Exige todas as permissões listadas (além de autenticação). */
export const RequirePermissions = (...permissions: string[]) =>
  SetMetadata(REQUIRED_PERMISSIONS, permissions);

export const CurrentAuth = createParamDecorator((_: unknown, ctx: ExecutionContext) => {
  const auth = ctx.switchToHttp().getRequest<Request>().auth;
  if (!auth) throw new Error('CurrentAuth usado em rota pública');
  return auth;
});
