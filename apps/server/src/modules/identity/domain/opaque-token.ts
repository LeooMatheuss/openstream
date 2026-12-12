import { createHash, randomBytes } from 'node:crypto';

/** Token aleatório de 256 bits (base64url). Somente o hash SHA-256 é persistido. */
export function generateOpaqueToken(): { token: string; hash: Buffer } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashOpaqueToken(token) };
}

export function hashOpaqueToken(token: string): Buffer {
  return createHash('sha256').update(token, 'utf8').digest();
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
