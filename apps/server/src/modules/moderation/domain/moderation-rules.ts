import type {
  ModerationAction,
  ModerationKind,
  ModerationReason,
  ModerationStatus,
} from '../../../platform/database/schema.js';

export const MODERATION_REASONS = [
  'copyright',
  'inappropriate',
  'wrong_rating',
  'broken',
  'other',
] as const satisfies readonly ModerationReason[];

export const MODERATION_STATUSES = [
  'unconfirmed',
  'open',
  'in_review',
  'upheld',
  'dismissed',
] as const satisfies readonly ModerationStatus[];

export const MODERATION_ACTIONS = [
  'title_hidden',
  'channel_suspended',
  'license_suspended',
] as const satisfies readonly ModerationAction[];

/** Prazo de análise: pedidos de retirada confirmados, 48 h; denúncias, 7 dias (ADR 0023). */
export const TAKEDOWN_DUE_HOURS = 48;
export const REPORT_DUE_DAYS = 7;
/** Pedido de retirada não confirmado por e-mail expira (e é apagado) em 7 dias. */
export const TAKEDOWN_CONFIRM_DAYS = 7;
/** Denúncias e pedidos resolvidos ficam 5 anos (política de retenção). */
export const REPORT_RETENTION_YEARS = 5;

export function dueAt(kind: ModerationKind, from = new Date()): Date {
  const hours = kind === 'takedown' ? TAKEDOWN_DUE_HOURS : REPORT_DUE_DAYS * 24;
  return new Date(from.getTime() + hours * 3_600_000);
}

export const isOpen = (status: ModerationStatus) => status === 'open' || status === 'in_review';

/**
 * Identifica o conteúdo pelo endereço que o titular copiou do app: `/titulo/<id>` ou
 * `/ao-vivo/<id>`. Só o caminho importa (o domínio pode ser o desta ou de outra instalação).
 */
export function contentFromUrl(raw: string): { titleId: string } | { channelId: string } | null {
  let path: string;
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    path = url.pathname;
  } catch {
    return null;
  }
  const match =
    /^\/(titulo|ao-vivo|assistir)\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i.exec(
      path,
    );
  if (!match) return null;
  const id = match[2]!.toLowerCase();
  return match[1] === 'ao-vivo' ? { channelId: id } : { titleId: id };
}
