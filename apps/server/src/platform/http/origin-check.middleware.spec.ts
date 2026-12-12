import type { Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../config/config.js';
import { OriginCheckMiddleware } from './origin-check.middleware.js';

const middleware = new OriginCheckMiddleware({
  CORS_ORIGINS: ['http://localhost:3000'],
  API_PUBLIC_URL: 'http://localhost:4000',
} as AppConfig);

function run(method: string, headers: Record<string, string>) {
  const next = vi.fn();
  const req = { method, get: (name: string) => headers[name.toLowerCase()] } as Request;
  middleware.use(req, {} as Response, next);
  return next.mock.calls[0]?.[0] as Error | undefined;
}

describe('OriginCheckMiddleware', () => {
  it('permite métodos seguros', () => {
    expect(run('GET', { origin: 'https://malicioso.example', cookie: 'os_at=x' })).toBeUndefined();
  });

  it('permite origem autorizada', () => {
    expect(run('POST', { origin: 'http://localhost:3000', cookie: 'os_at=x' })).toBeUndefined();
  });

  it('recusa origem desconhecida', () => {
    expect(run('POST', { origin: 'https://malicioso.example' })).toBeInstanceOf(Error);
  });

  it('recusa requisição com cookie e sem origem', () => {
    expect(run('POST', { cookie: 'os_at=x' })).toBeInstanceOf(Error);
  });

  it('usa o Referer quando não há Origin', () => {
    expect(run('POST', { referer: 'http://localhost:3000/conta', cookie: 'a=1' })).toBeUndefined();
  });

  it('permite clientes nativos (Bearer, sem cookies e sem origem)', () => {
    expect(run('POST', { authorization: 'Bearer x' })).toBeUndefined();
  });
});
