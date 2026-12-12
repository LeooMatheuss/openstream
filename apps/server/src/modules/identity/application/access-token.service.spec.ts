import { SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import type { AppConfig } from '../../../platform/config/config.js';
import { AccessTokenService } from './access-token.service.js';

const SECRET = 'x'.repeat(48);
const service = new AccessTokenService({ JWT_SECRET: SECRET } as AppConfig);

describe('AccessTokenService', () => {
  it('assina e valida um token', async () => {
    const token = await service.sign({ userId: 'u1', sessionId: 's1' });
    expect(await service.verify(token)).toEqual({ userId: 'u1', sessionId: 's1' });
  });

  it('rejeita token adulterado ou assinado com outra chave', async () => {
    const token = await service.sign({ userId: 'u1', sessionId: 's1' });
    expect(await service.verify(token.slice(0, -2) + 'aa')).toBeNull();
    const other = new AccessTokenService({ JWT_SECRET: 'y'.repeat(48) } as AppConfig);
    expect(await other.verify(token)).toBeNull();
  });

  it('rejeita token de outro tipo ou sem sessão', async () => {
    const key = new TextEncoder().encode(SECRET);
    const wrongType = await new SignJWT({ sid: 's1', typ: 'refresh' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('u1')
      .setIssuer('openstream')
      .setAudience('openstream-api')
      .setExpirationTime('1m')
      .sign(key);
    expect(await service.verify(wrongType)).toBeNull();
  });

  it('rejeita alg none', async () => {
    const header = Buffer.from(JSON.stringify({ alg: 'none' })).toString('base64url');
    const body = Buffer.from(
      JSON.stringify({
        sub: 'u1',
        sid: 's1',
        typ: 'access',
        iss: 'openstream',
        aud: 'openstream-api',
      }),
    ).toString('base64url');
    expect(await service.verify(`${header}.${body}.`)).toBeNull();
  });
});
