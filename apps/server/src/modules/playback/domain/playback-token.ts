import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Token de reprodução (ADR 0017): `sessão.expiração.assinatura`, com HMAC-SHA256 sobre a sessão,
 * o vídeo e a expiração. Vai no caminho da URL para que os segmentos, referenciados de forma
 * relativa pelos manifestos, herdem o token sem reescrever os manifestos.
 */
export function signPlaybackToken(
  secret: string,
  sessionId: string,
  assetId: string,
  expiresAt: number,
): string {
  return `${sessionId}.${expiresAt}.${mac(secret, sessionId, assetId, expiresAt)}`;
}

export type TokenCheck =
  | { ok: true; sessionId: string; expiresAt: number }
  | { ok: false; reason: 'malformed' | 'signature' | 'expired' };

export function verifyPlaybackToken(
  secret: string,
  token: string,
  assetId: string,
  now = Math.floor(Date.now() / 1000),
): TokenCheck {
  const match = /^([0-9a-f-]{36})\.(\d{10})\.([A-Za-z0-9_-]{43})$/.exec(token);
  if (!match) return { ok: false, reason: 'malformed' };
  const [, sessionId, exp, signature] = match as unknown as [string, string, string, string];
  const expiresAt = Number(exp);
  const expected = Buffer.from(mac(secret, sessionId, assetId, expiresAt));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    return { ok: false, reason: 'signature' };
  }
  if (expiresAt <= now) return { ok: false, reason: 'expired' };
  return { ok: true, sessionId, expiresAt };
}

function mac(secret: string, sessionId: string, assetId: string, expiresAt: number) {
  return createHmac('sha256', secret)
    .update(`playback.v1|${sessionId}|${assetId}|${expiresAt}`)
    .digest('base64url');
}

/**
 * Assistido até o fim: 95% da duração ou a menos de 2 minutos do final (créditos), mas nunca antes
 * de 90% — em vídeos curtos, "2 minutos do final" seria o começo.
 */
export function isCompleted(positionSeconds: number, durationSeconds: number): boolean {
  const threshold = Math.min(
    durationSeconds * 0.95,
    Math.max(durationSeconds - 120, durationSeconds * 0.9),
  );
  return positionSeconds >= threshold;
}

/** De onde continuar: nada se mal começou (< 30 s) ou se já terminou. */
export function resumePosition(
  progress: { positionSeconds: number; durationSeconds: number; completed: boolean } | undefined,
): number {
  if (!progress || progress.completed || progress.positionSeconds < 30) return 0;
  return Math.max(0, progress.positionSeconds - 5);
}
