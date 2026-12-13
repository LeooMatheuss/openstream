import { describe, expect, it } from 'vitest';
import { redactUrl } from './logging.js';

describe('redactUrl', () => {
  it('mascara segredos na consulta e o token de reprodução no caminho', () => {
    expect(redactUrl('/v1/internal/mediamtx/auth?secret=abc123&x=1')).toBe(
      '/v1/internal/mediamtx/auth?secret=[redacted]&x=1',
    );
    expect(redactUrl('/v1/stream/eyJhbGciOi.x.y/asset/seg-1.m4s')).toBe(
      '/v1/stream/[redacted]/asset/seg-1.m4s',
    );
    expect(redactUrl('/v1/catalog/search?q=noite&Token=zz')).toBe(
      '/v1/catalog/search?q=noite&Token=[redacted]',
    );
    expect(redactUrl('/v1/catalog/home')).toBe('/v1/catalog/home');
    expect(redactUrl(undefined)).toBeUndefined();
  });
});
