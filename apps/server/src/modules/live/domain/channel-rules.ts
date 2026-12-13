import { createHash, randomBytes } from 'node:crypto';

export const LIVE_CATEGORIES = [
  'news',
  'sports',
  'kids',
  'education',
  'culture',
  'music',
  'entertainment',
  'documentary',
  'religion',
  'government',
  'other',
] as const;
export type LiveCategory = (typeof LIVE_CATEGORIES)[number];

/** Caminho do canal no MediaMTX. */
export const mtxPath = (channelId: string) => `ch-${channelId}`;
export const channelIdFromPath = (path: string) =>
  /^ch-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/.exec(path)?.[1] ?? null;

/** Chave de envio: 32 bytes aleatórios; só o SHA-256 é guardado. */
export function newStreamKey(): { key: string; hash: Buffer } {
  const key = randomBytes(32).toString('base64url');
  return { key, hash: hashStreamKey(key) };
}

export const hashStreamKey = (key: string) => createHash('sha256').update(key, 'utf8').digest();

export type HealthState = 'online' | 'unstable' | 'offline';

export interface PathSample {
  ready: boolean;
  bytesReceived: number;
  framesInError: number;
}

/**
 * Situação do sinal entre duas leituras do MediaMTX:
 * - fora do ar: sem fonte pronta, ou pronta sem receber nada no intervalo;
 * - instável: recebendo, mas com quadros com erro ou taxa muito baixa (< 64 kbit/s);
 * - no ar: o resto.
 */
export function classifyHealth(
  previous: PathSample | undefined,
  current: PathSample | undefined,
  elapsedSeconds: number,
): { health: HealthState; bitrateKbps: number | null } {
  if (!current?.ready) return { health: 'offline', bitrateKbps: null };
  if (!previous || elapsedSeconds <= 0 || current.bytesReceived < previous.bytesReceived) {
    // Primeira leitura (ou contador reiniciado): pronto, sem taxa ainda.
    return { health: 'online', bitrateKbps: null };
  }
  const bitrateKbps = Math.round(
    ((current.bytesReceived - previous.bytesReceived) * 8) / 1000 / elapsedSeconds,
  );
  if (bitrateKbps === 0) return { health: 'offline', bitrateKbps: 0 };
  if (current.framesInError > previous.framesInError || bitrateKbps < 64) {
    return { health: 'unstable', bitrateKbps };
  }
  return { health: 'online', bitrateKbps };
}
