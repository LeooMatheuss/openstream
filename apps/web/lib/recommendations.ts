'use client';

import { api } from './api';

const CONSENT_KEY = 'openstream.browseSignals';
const ORIGIN_PREFIX = 'openstream.origin.';
/** A origem vale para a reprodução começada até 30 min depois do clique na fileira. */
const ORIGIN_TTL_MS = 30 * 60 * 1000;
const ORIGIN = /^[a-z0-9_-]{1,40}$/;

/**
 * Consentimento do perfil em uso para sinais de navegação (ADR 0040). Guardado ao escolher ou
 * editar o perfil: sem ele, o navegador nem envia os sinais. A API confere de novo e, sem
 * consentimento, não guarda nada.
 */
export const browseConsent = {
  get: () => typeof window !== 'undefined' && window.localStorage.getItem(CONSENT_KEY) === '1',
  set: (enabled: boolean) =>
    enabled
      ? window.localStorage.setItem(CONSENT_KEY, '1')
      : window.localStorage.removeItem(CONSENT_KEY),
};

export type BrowseSignal = 'view' | 'trailer' | 'search_click';

/** Envia um sinal de navegação, só com consentimento. Falhas não atrapalham a navegação. */
export function sendSignal(titleId: string, kind: BrowseSignal) {
  if (!browseConsent.get()) return;
  void api.POST('/v1/me/signals', { body: { titleId, kind } }).catch(() => undefined);
}

/** Lembra de qual fileira da home o título foi aberto (só para totais agregados no painel). */
export function rememberOrigin(titleId: string, rowKey: string) {
  const origin = rowKey
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-')
    .slice(0, 40);
  if (!ORIGIN.test(origin)) return;
  window.sessionStorage.setItem(
    ORIGIN_PREFIX + titleId,
    JSON.stringify({ origin, at: Date.now() }),
  );
}

/** Usa (uma vez) a origem lembrada para o título, se ainda vale. */
export function takeOrigin(titleId: string): string | undefined {
  const key = ORIGIN_PREFIX + titleId;
  const raw = window.sessionStorage.getItem(key);
  window.sessionStorage.removeItem(key);
  if (!raw) return undefined;
  try {
    const { origin, at } = JSON.parse(raw) as { origin: string; at: number };
    return Date.now() - at < ORIGIN_TTL_MS && ORIGIN.test(origin) ? origin : undefined;
  } catch {
    return undefined;
  }
}
