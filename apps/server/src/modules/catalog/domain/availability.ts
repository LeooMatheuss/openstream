import type { OfferStatus } from '../../../platform/database/schema.js';

/** Oferta sem verificação há mais que isso aparece como "não confirmada" (ADR 0038). */
export const OFFER_UNCONFIRMED_DAYS = 14;
/** "Saiu recentemente" na página do título. */
export const RECENTLY_REMOVED_DAYS = 30;
/** Histórico de disponibilidade (política de retenção). */
export const OFFER_HISTORY_DAYS = 730;

export type OfferState = 'available' | 'unconfirmed' | 'unavailable';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Estado mostrado: disponível, não confirmada (verificação antiga) ou indisponível. */
export function offerState(status: OfferStatus, checkedAt: Date, now = new Date()): OfferState {
  if (status === 'unavailable') return 'unavailable';
  return now.getTime() - checkedAt.getTime() > OFFER_UNCONFIRMED_DAYS * DAY_MS
    ? 'unconfirmed'
    : 'available';
}

/** Intervalo mínimo entre verificações: títulos procurados, 1 dia; os demais, 7 dias. */
export const RECHECK_HOT_DAYS = 1;
export const RECHECK_DAYS = 7;
/** Os N mais populares do TMDB contam como procurados. */
export const HOT_POPULARITY_RANK = 500;
