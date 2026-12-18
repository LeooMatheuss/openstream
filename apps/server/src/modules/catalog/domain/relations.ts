import type { StoredRelation } from '../../../platform/database/schema.js';

/**
 * Relações entre títulos (ADR 0035). Uma linha gravada (A, B, r) diz "B é r de A". Cada relação
 * gravada tem uma inversa, vista a partir de B: se B é sequência de A, A é prequela de B.
 */
export const RELATIONS = [
  'sequel',
  'prequel',
  'spin_off',
  'parent_story',
  'side_story',
  'summary',
  'full_story',
  'alternative_version',
] as const;
export type Relation = (typeof RELATIONS)[number];

const INVERSE: Record<Relation, Relation> = {
  sequel: 'prequel',
  prequel: 'sequel',
  spin_off: 'parent_story',
  side_story: 'parent_story',
  parent_story: 'spin_off',
  summary: 'full_story',
  full_story: 'summary',
  alternative_version: 'alternative_version',
};

const STORED = new Set<string>([
  'sequel',
  'spin_off',
  'side_story',
  'summary',
  'alternative_version',
]);

export const isStoredRelation = (r: string): r is StoredRelation => STORED.has(r);

/**
 * Converte "B é `relation` de A" para a forma gravada. `parent_story` ("B é a história principal de A")
 * é ambígua (A pode ser derivado ou história paralela): vira derivado, a mais comum.
 */
export function toStored(
  fromTitleId: string,
  toTitleId: string,
  relation: Relation,
): { from: string; to: string; relation: StoredRelation } {
  if (isStoredRelation(relation)) return { from: fromTitleId, to: toTitleId, relation };
  const inverse = INVERSE[relation];
  if (!isStoredRelation(inverse)) throw new Error(`Relação sem forma gravada: ${relation}`);
  return { from: toTitleId, to: fromTitleId, relation: inverse };
}

/** Relação vista a partir de `viewpoint`, que pode ser a origem ou o destino da linha gravada. */
export function relationFrom(
  viewpoint: string,
  row: { from_title_id: string; to_title_id: string; relation: StoredRelation },
): { otherTitleId: string; relation: Relation } {
  return row.from_title_id === viewpoint
    ? { otherTitleId: row.to_title_id, relation: row.relation }
    : { otherTitleId: row.from_title_id, relation: INVERSE[row.relation] };
}

/** Ordem de exibição: o que vem antes, depois o que vem depois, depois o resto. */
export const RELATION_ORDER: Record<Relation, number> = {
  prequel: 0,
  sequel: 1,
  parent_story: 2,
  side_story: 3,
  spin_off: 4,
  full_story: 5,
  summary: 6,
  alternative_version: 7,
};

export const FRANCHISE_ORDERS = ['release', 'chronological', 'recommended'] as const;
export type FranchiseOrder = (typeof FRANCHISE_ORDERS)[number];

export interface FranchiseEntryInput {
  titleId: string;
  releaseOrder: number;
  chronologicalOrder: number;
  recommendedOrder: number | null;
  note: string | null;
}

/**
 * Confere a lista de uma franquia antes de gravar: títulos sem repetição e cada ordem formando a
 * sequência 1..n (a recomendada pode ficar vazia em alguns títulos, mas sem buracos nem repetição).
 * Devolve a lista de erros em português (vazia quando está tudo certo).
 */
export function validateFranchiseEntries(entries: FranchiseEntryInput[]): string[] {
  const errors: string[] = [];
  if (new Set(entries.map((e) => e.titleId)).size !== entries.length) {
    errors.push('Um título aparece mais de uma vez na franquia.');
  }
  const sequence = (values: number[], label: string) => {
    const sorted = [...values].sort((a, b) => a - b);
    if (sorted.some((v, i) => v !== i + 1)) {
      errors.push(`A ordem ${label} deve numerar os títulos de 1 a ${values.length}, sem repetir.`);
    }
  };
  sequence(
    entries.map((e) => e.releaseOrder),
    'de lançamento',
  );
  sequence(
    entries.map((e) => e.chronologicalOrder),
    'cronológica',
  );
  sequence(
    entries.flatMap((e) => (e.recommendedOrder === null ? [] : [e.recommendedOrder])),
    'recomendada',
  );
  return errors;
}

/** Slug a partir de um nome: minúsculas, sem acentos, palavras separadas por hífen. */
export function slugify(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');
}
