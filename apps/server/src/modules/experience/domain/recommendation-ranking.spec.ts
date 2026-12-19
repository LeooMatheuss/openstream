import { describe, expect, it } from 'vitest';
import { chooseReason, diversify } from './recommendation-ranking.js';
import {
  DEFAULT_WEIGHTS,
  recommendationWeightsSchema,
  resolveWeights,
} from './recommendation-weights.js';

const item = (titleId: string, groups: string[], score = 1) => ({ titleId, score, groups });

describe('diversify', () => {
  it('limita títulos do mesmo grupo por bloco, mantendo a ordem dos demais', () => {
    const ranked = [
      item('a1', ['g:16']),
      item('a2', ['g:16']),
      item('a3', ['g:16']),
      item('b1', ['g:27']),
      item('a4', ['g:16']),
    ];
    expect(diversify(ranked, 2, 20).map((r) => r.titleId)).toEqual(['a1', 'a2', 'b1', 'a3', 'a4']);
  });

  it('franquia conta como grupo próprio', () => {
    const ranked = [item('f1', ['g:1', 'f:x']), item('f2', ['g:2', 'f:x']), item('o1', ['g:3'])];
    expect(diversify(ranked, 1, 20).map((r) => r.titleId)).toEqual(['f1', 'o1', 'f2']);
  });

  it('o limite recomeça a cada bloco e a lista nunca encolhe', () => {
    const ranked = Array.from({ length: 6 }, (_, i) => item(`a${i}`, ['g:16']));
    const result = diversify(ranked, 2, 3);
    expect(result).toHaveLength(6);
    expect(result.map((r) => r.titleId)).toEqual(['a0', 'a1', 'a2', 'a3', 'a4', 'a5']);
  });

  it('sem grupos não reordena', () => {
    const ranked = [item('x', []), item('y', []), item('z', [])];
    expect(diversify(ranked, 1).map((r) => r.titleId)).toEqual(['x', 'y', 'z']);
  });
});

describe('chooseReason', () => {
  const seed = { kind: 'liked' as const, titleId: 't1' };
  it('pessoa, estúdio, franquia ou coleção explicam quando pesam 40% ou mais', () => {
    expect(
      chooseReason({ score: 10, feature: { kind: 'person', ref: 'p1', contribution: 4 }, seed }),
    ).toEqual({ kind: 'person', ref: 'p1' });
  });
  it('senão, o título do perfil que mais contribuiu', () => {
    expect(
      chooseReason({ score: 10, feature: { kind: 'studio', ref: 's1', contribution: 3 }, seed }),
    ).toEqual({ kind: 'liked', ref: 't1' });
  });
  it('sem semente positiva, a característica; sem nada, nenhum motivo', () => {
    expect(
      chooseReason({
        score: 10,
        feature: { kind: 'franchise', ref: 'f1', contribution: 1 },
        seed: null,
      }),
    ).toEqual({ kind: 'franchise', ref: 'f1' });
    expect(chooseReason({ score: 10, feature: null, seed: null })).toBeNull();
  });
});

describe('pesos', () => {
  it('o que não foi gravado usa o padrão', () => {
    const w = resolveWeights({ signals: { liked: 4 }, maxPerGroup: 2 });
    expect(w.signals.liked).toBe(4);
    expect(w.signals.loved).toBe(DEFAULT_WEIGHTS.signals.loved);
    expect(w.features).toEqual(DEFAULT_WEIGHTS.features);
    expect(w.maxPerGroup).toBe(2);
  });
  it('recusa valores fora dos limites e chaves desconhecidas', () => {
    expect(recommendationWeightsSchema.safeParse({ features: { genre: 6 } }).success).toBe(false);
    expect(recommendationWeightsSchema.safeParse({ halfLifeDays: 3 }).success).toBe(false);
    expect(recommendationWeightsSchema.safeParse({ outro: 1 }).success).toBe(false);
    expect(recommendationWeightsSchema.safeParse(DEFAULT_WEIGHTS).success).toBe(true);
  });
});
