import { describe, expect, it } from 'vitest';
import { generateOpaqueToken, hashOpaqueToken, normalizeEmail } from './opaque-token.js';

describe('opaque tokens', () => {
  it('gera tokens únicos de 256 bits e o hash correspondente', () => {
    const a = generateOpaqueToken();
    const b = generateOpaqueToken();
    expect(a.token).not.toEqual(b.token);
    expect(Buffer.from(a.token, 'base64url')).toHaveLength(32);
    expect(a.hash.equals(hashOpaqueToken(a.token))).toBe(true);
    expect(a.hash).toHaveLength(32);
  });

  it('normaliza e-mails', () => {
    expect(normalizeEmail('  Ana@Exemplo.ORG ')).toBe('ana@exemplo.org');
  });
});
