'use client';

/**
 * Regras do player avançado (Fase 14, ADR 0039): escolha de áudio e legenda pelas preferências do
 * perfil, troca manual que vale para o resto da série, marcações e próximo episódio.
 */
export type SubtitleMode = 'off' | 'auto' | 'always';
export type MarkerKind = 'intro' | 'recap' | 'credits';
export interface Marker {
  kind: MarkerKind;
  startSeconds: number;
  endSeconds: number;
}

/** Idioma base em minúsculas: `pt-BR` → `pt`. */
export const baseLanguage = (tag: string | null | undefined) =>
  (tag ?? '').toLowerCase().split('-')[0] ?? '';

/** Escolha manual feita no player para um título (vale para os próximos episódios). */
export interface TrackOverride {
  audio?: string;
  /** Idioma da legenda, ou `off`. */
  text?: string;
}

const overrideKey = (profileId: string | null, titleId: string) =>
  `openstream.tracks.${profileId ?? 'anon'}.${titleId}`;

export const trackOverride = {
  get(profileId: string | null, titleId: string): TrackOverride {
    try {
      const raw = window.localStorage.getItem(overrideKey(profileId, titleId));
      return raw ? (JSON.parse(raw) as TrackOverride) : {};
    } catch {
      return {};
    }
  },
  save(profileId: string | null, titleId: string, change: TrackOverride) {
    try {
      const next = { ...trackOverride.get(profileId, titleId), ...change };
      window.localStorage.setItem(overrideKey(profileId, titleId), JSON.stringify(next));
    } catch {
      // Armazenamento indisponível (modo privado): a escolha vale só para este episódio.
    }
  },
};

/**
 * Legenda a ligar: a escolha manual vence; senão, `always` liga no idioma da legenda e `auto` liga
 * só quando o áudio está em outro idioma. Devolve o idioma, ou `null` para deixar desligada.
 */
export function chooseTextLanguage(options: {
  mode: SubtitleMode;
  subtitleLanguage: string;
  audioLanguage: string | null;
  override?: string;
}): string | null {
  if (options.override) return options.override === 'off' ? null : options.override;
  if (options.mode === 'off') return null;
  if (options.mode === 'always') return options.subtitleLanguage;
  const audio = baseLanguage(options.audioLanguage);
  return audio && audio !== 'und' && audio === baseLanguage(options.subtitleLanguage)
    ? null
    : options.subtitleLanguage;
}

/** Marcação de abertura ou recapitulação em andamento (a que mostra "Pular"). */
export function skippableAt(markers: Marker[], time: number): Marker | null {
  return (
    markers.find(
      (m) => m.kind !== 'credits' && time >= m.startSeconds && time < m.endSeconds - 0.5,
    ) ?? null
  );
}

/** Segundos finais em que o cartão do próximo episódio aparece quando não há créditos marcados. */
export const NEXT_CARD_SECONDS = 20;
export const COUNTDOWN_SECONDS = 10;
/** Episódios seguidos tocados sozinhos antes de perguntar "Ainda está assistindo?". */
export const MAX_AUTOPLAY_CHAIN = 3;

/** Quando o cartão do próximo episódio aparece: no início dos créditos, ou perto do fim. */
export function nextCardAt(markers: Marker[], duration: number): number {
  const credits = markers.find((m) => m.kind === 'credits');
  if (credits) return credits.startSeconds;
  return Math.max(0, duration - NEXT_CARD_SECONDS);
}

const CHAIN_KEY = 'openstream.autoplayChain';

/** Episódios tocados em sequência sem interação de quem assiste (nesta aba). */
export const autoplayChain = {
  get: () => Number(window.sessionStorage.getItem(CHAIN_KEY) ?? 0) || 0,
  increment: () => window.sessionStorage.setItem(CHAIN_KEY, String(autoplayChain.get() + 1)),
  reset: () => window.sessionStorage.removeItem(CHAIN_KEY),
};
