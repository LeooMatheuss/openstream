import { Inject, Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { Errors } from './problem.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Proteção contra CSRF para clientes autenticados por cookie.
 * Requisições que alteram estado só são aceitas se a origem for uma das origens autorizadas.
 * Clientes nativos (Authorization: Bearer, sem cookies) não são afetados.
 */
@Injectable()
export class OriginCheckMiddleware implements NestMiddleware {
  private readonly allowed: Set<string>;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.allowed = new Set([...config.CORS_ORIGINS, new URL(config.API_PUBLIC_URL).origin]);
  }

  use(req: Request, _res: Response, next: NextFunction): void {
    if (SAFE_METHODS.has(req.method)) return next();

    const origin = req.get('origin') ?? this.originOf(req.get('referer'));
    const usesCookies = Boolean(req.get('cookie'));

    if (origin && !this.allowed.has(origin)) {
      return next(Errors.forbidden('Origem da requisição não autorizada.'));
    }
    if (!origin && usesCookies && !req.get('authorization')) {
      return next(Errors.forbidden('Origem da requisição ausente.'));
    }
    next();
  }

  private originOf(referer: string | undefined): string | undefined {
    if (!referer) return undefined;
    try {
      return new URL(referer).origin;
    } catch {
      return undefined;
    }
  }
}
