import { describe, expect, it } from 'vitest';
import {
  isCompleted,
  resumePosition,
  signPlaybackToken,
  verifyPlaybackToken,
} from './playback-token.js';

const secret = 'segredo-de-teste-com-mais-de-32-caracteres';
const session = '01900000-0000-7000-8000-000000000001';
const asset = '01900000-0000-7000-8000-000000000002';

describe('tokens de reprodução', () => {
  it('aceita token válido para o mesmo vídeo', () => {
    const token = signPlaybackToken(secret, session, asset, 2_000_000_000);
    expect(verifyPlaybackToken(secret, token, asset, 1_900_000_000)).toEqual({
      ok: true,
      sessionId: session,
      expiresAt: 2_000_000_000,
    });
  });

  it('recusa outro vídeo, outro segredo, token alterado ou expirado', () => {
    const token = signPlaybackToken(secret, session, asset, 2_000_000_000);
    const other = '01900000-0000-7000-8000-000000000003';
    expect(verifyPlaybackToken(secret, token, other, 1)).toMatchObject({ reason: 'signature' });
    expect(verifyPlaybackToken(`${secret}x`, token, asset, 1)).toMatchObject({
      reason: 'signature',
    });
    expect(
      verifyPlaybackToken(secret, token.replace('.2000000000.', '.2000000001.'), asset, 1),
    ).toMatchObject({
      reason: 'signature',
    });
    expect(verifyPlaybackToken(secret, token, asset, 2_000_000_000)).toMatchObject({
      reason: 'expired',
    });
    expect(verifyPlaybackToken(secret, '../../etc', asset, 1)).toMatchObject({
      reason: 'malformed',
    });
  });
});

describe('progresso', () => {
  it('considera concluído perto do fim', () => {
    expect(isCompleted(5700, 6000)).toBe(true);
    expect(isCompleted(5000, 6000)).toBe(false);
    expect(isCompleted(57, 60)).toBe(true);
    expect(isCompleted(0, 60)).toBe(false);
    expect(isCompleted(50, 60)).toBe(false);
  });

  it('retoma um pouco antes de onde parou', () => {
    expect(resumePosition({ positionSeconds: 600, durationSeconds: 6000, completed: false })).toBe(
      595,
    );
    expect(resumePosition({ positionSeconds: 10, durationSeconds: 6000, completed: false })).toBe(
      0,
    );
    expect(resumePosition({ positionSeconds: 5990, durationSeconds: 6000, completed: true })).toBe(
      0,
    );
    expect(resumePosition(undefined)).toBe(0);
  });
});
