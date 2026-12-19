import type { MediaMarkerKind } from '../../../platform/database/schema.js';

export interface Marker {
  kind: MediaMarkerKind;
  startSeconds: number;
  endSeconds: number;
}

const NAMES: Record<MediaMarkerKind, string> = {
  intro: 'abertura',
  recap: 'recapitulação',
  credits: 'créditos',
};

/**
 * Valida as marcações de um vídeo (ADR 0039): uma de cada tipo, com pelo menos 1 segundo, dentro da
 * duração, sem sobreposição; os créditos vêm depois da abertura e da recapitulação. Devolve a
 * mensagem do problema, ou `null`.
 */
export function validateMarkers(markers: Marker[], durationSeconds: number): string | null {
  const kinds = new Set(markers.map((m) => m.kind));
  if (kinds.size !== markers.length) return 'Cada tipo de marcação só pode aparecer uma vez.';
  for (const m of markers) {
    const name = NAMES[m.kind];
    if (m.endSeconds - m.startSeconds < 1) return `A ${name} precisa durar pelo menos 1 segundo.`;
    if (m.endSeconds > durationSeconds + 0.5) return `A ${name} passa do fim do vídeo.`;
  }
  const sorted = [...markers].sort((a, b) => a.startSeconds - b.startSeconds);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i]!.startSeconds < sorted[i - 1]!.endSeconds) {
      return `A ${NAMES[sorted[i - 1]!.kind]} e a ${NAMES[sorted[i]!.kind]} se sobrepõem.`;
    }
  }
  const credits = markers.find((m) => m.kind === 'credits');
  if (credits && sorted[sorted.length - 1] !== credits) {
    return 'Os créditos precisam vir depois da abertura e da recapitulação.';
  }
  return null;
}
