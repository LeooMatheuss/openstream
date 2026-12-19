import type { RecommendationReason } from '../../../platform/database/schema.js';

/** Tamanho de uma fileira da home: a diversidade vale dentro de cada bloco desse tamanho. */
export const DIVERSITY_BLOCK = 20;
/** Parcela mínima da pontuação para uma característica (pessoa, estúdio…) virar o motivo. */
export const FEATURE_REASON_SHARE = 0.4;

export interface RankedCandidate {
  titleId: string;
  score: number;
  /** Grupos do título: combinação de gêneros, franquia, coleção. */
  groups: string[];
}

/**
 * Reordena mantendo a pontuação, mas com no máximo `maxPerGroup` títulos de um mesmo grupo a cada
 * bloco de `block` (uma fileira). Quando nada mais cabe, o próximo mais bem pontuado entra assim
 * mesmo: a lista nunca encolhe por causa da diversidade.
 */
export function diversify<T extends RankedCandidate>(
  ranked: readonly T[],
  maxPerGroup: number,
  block = DIVERSITY_BLOCK,
): T[] {
  const remaining = [...ranked];
  const result: T[] = [];
  let counts = new Map<string, number>();
  while (remaining.length) {
    if (result.length % block === 0) counts = new Map();
    let index = remaining.findIndex((c) =>
      c.groups.every((g) => (counts.get(g) ?? 0) < maxPerGroup),
    );
    if (index < 0) index = 0;
    const [picked] = remaining.splice(index, 1);
    for (const g of picked!.groups) counts.set(g, (counts.get(g) ?? 0) + 1);
    result.push(picked!);
  }
  return result;
}

export type FeatureReasonKind = Extract<
  RecommendationReason,
  'person' | 'studio' | 'franchise' | 'collection'
>;
export type SeedReasonKind = Extract<
  RecommendationReason,
  'loved' | 'liked' | 'watched' | 'listed' | 'viewed'
>;

export interface ReasonInput {
  score: number;
  /** Característica forte (pessoa, estúdio, franquia, coleção) que mais contribuiu. */
  feature: { kind: FeatureReasonKind; ref: string; contribution: number } | null;
  /** Título do perfil (semente positiva) que mais contribuiu e o sinal mais forte dele. */
  seed: { kind: SeedReasonKind; titleId: string } | null;
}

export interface Reason {
  kind: RecommendationReason;
  ref: string;
}

/**
 * Motivo mostrado no cartão. Uma pessoa, um estúdio, uma franquia ou uma coleção explicam melhor
 * quando respondem por boa parte da pontuação; senão, o título do perfil que mais pesou.
 */
export function chooseReason(input: ReasonInput): Reason | null {
  if (
    input.feature &&
    input.score > 0 &&
    input.feature.contribution / input.score >= FEATURE_REASON_SHARE
  ) {
    return { kind: input.feature.kind, ref: input.feature.ref };
  }
  if (input.seed) return { kind: input.seed.kind, ref: input.seed.titleId };
  if (input.feature) return { kind: input.feature.kind, ref: input.feature.ref };
  return null;
}
