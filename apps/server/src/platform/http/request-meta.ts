import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
  requestId: string | null;
}

export function requestMetaOf(req: Request): RequestMeta {
  const ua = req.get('user-agent');
  return {
    ip: req.ip ?? null,
    userAgent: ua ? ua.slice(0, 512) : null,
    requestId: req.id ? String(req.id) : null,
  };
}

/** IP, user agent e id da requisição, usados por auditoria e sessões. */
export const ReqMeta = createParamDecorator((_: unknown, ctx: ExecutionContext) =>
  requestMetaOf(ctx.switchToHttp().getRequest<Request>()),
);
