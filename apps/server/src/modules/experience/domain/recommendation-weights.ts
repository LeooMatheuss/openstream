import { z } from 'zod';

/**
 * Pesos das recomendações v2 (ADR 0040). Ficam na configuração `recommendations.weights`, editável
 * pelo painel dentro dos limites abaixo; o que não estiver gravado usa o valor padrão.
 */
const signal = z.number().min(-10).max(10);
const feature = z.number().min(0).max(5);

export const recommendationWeightsSchema = z
  .object({
    /** Sinais do perfil: avaliações, lista e reprodução. */
    signals: z
      .object({
        loved: signal,
        liked: signal,
        disliked: signal,
        listed: signal,
        completed: signal,
        started: signal,
        /** Navegação: só com o consentimento do perfil. */
        viewed: signal,
        trailer: signal,
        searchClick: signal,
      })
      .partial(),
    /** Características em comum entre os títulos. */
    features: z
      .object({
        genre: feature,
        person: feature,
        studio: feature,
        tag: feature,
        franchise: feature,
        collection: feature,
        language: feature,
        anime: feature,
      })
      .partial(),
    /** Meia-vida dos sinais: um sinal dessa idade vale metade. */
    halfLifeDays: z.number().int().min(7).max(730),
    /** Bônus multiplicativo para lançamentos recentes (0 desliga). */
    noveltyBoost: z.number().min(0).max(1),
    /** Quantos dias depois do lançamento um título ainda é "novidade". */
    noveltyDays: z.number().int().min(7).max(365),
    /** Máximo de títulos do mesmo grupo (gêneros iguais, franquia ou coleção) a cada 20. */
    maxPerGroup: z.number().int().min(1).max(20),
  })
  .partial()
  .strict();

export type RecommendationWeightsInput = z.infer<typeof recommendationWeightsSchema>;

export const DEFAULT_WEIGHTS = {
  signals: {
    loved: 5,
    liked: 3,
    disliked: -3,
    listed: 2,
    completed: 2,
    started: 1,
    viewed: 0.5,
    trailer: 1,
    searchClick: 1,
  },
  features: {
    genre: 1,
    person: 2,
    studio: 2,
    tag: 1,
    franchise: 3,
    collection: 3,
    language: 0.5,
    anime: 1,
  },
  halfLifeDays: 90,
  noveltyBoost: 0.3,
  noveltyDays: 120,
  maxPerGroup: 4,
} as const;

export type RecommendationWeights = {
  signals: Record<keyof typeof DEFAULT_WEIGHTS.signals, number>;
  features: Record<keyof typeof DEFAULT_WEIGHTS.features, number>;
  halfLifeDays: number;
  noveltyBoost: number;
  noveltyDays: number;
  maxPerGroup: number;
};

/** Completa o que foi gravado com os valores padrão. */
export function resolveWeights(stored: RecommendationWeightsInput): RecommendationWeights {
  return {
    signals: { ...DEFAULT_WEIGHTS.signals, ...stored.signals },
    features: { ...DEFAULT_WEIGHTS.features, ...stored.features },
    halfLifeDays: stored.halfLifeDays ?? DEFAULT_WEIGHTS.halfLifeDays,
    noveltyBoost: stored.noveltyBoost ?? DEFAULT_WEIGHTS.noveltyBoost,
    noveltyDays: stored.noveltyDays ?? DEFAULT_WEIGHTS.noveltyDays,
    maxPerGroup: stored.maxPerGroup ?? DEFAULT_WEIGHTS.maxPerGroup,
  };
}
