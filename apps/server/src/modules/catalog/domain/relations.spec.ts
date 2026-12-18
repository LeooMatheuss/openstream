import { describe, expect, it } from 'vitest';
import { relationFrom, slugify, toStored, validateFranchiseEntries } from './relations.js';

describe('relações entre títulos', () => {
  it('grava só as direções canônicas', () => {
    expect(toStored('A', 'B', 'sequel')).toEqual({ from: 'A', to: 'B', relation: 'sequel' });
    // "B é prequela de A" = "A é sequência de B".
    expect(toStored('A', 'B', 'prequel')).toEqual({ from: 'B', to: 'A', relation: 'sequel' });
    expect(toStored('A', 'B', 'parent_story')).toEqual({
      from: 'B',
      to: 'A',
      relation: 'spin_off',
    });
    expect(toStored('A', 'B', 'full_story')).toEqual({ from: 'B', to: 'A', relation: 'summary' });
  });

  it('mostra a relação inversa a partir do destino', () => {
    const row = { from_title_id: 'A', to_title_id: 'B', relation: 'sequel' as const };
    expect(relationFrom('A', row)).toEqual({ otherTitleId: 'B', relation: 'sequel' });
    expect(relationFrom('B', row)).toEqual({ otherTitleId: 'A', relation: 'prequel' });
    const side = { from_title_id: 'A', to_title_id: 'B', relation: 'side_story' as const };
    expect(relationFrom('B', side)).toEqual({ otherTitleId: 'A', relation: 'parent_story' });
    const alt = { from_title_id: 'A', to_title_id: 'B', relation: 'alternative_version' as const };
    expect(relationFrom('B', alt).relation).toBe('alternative_version');
  });
});

describe('franquias', () => {
  const entry = (titleId: string, r: number, c: number, rec: number | null = null) => ({
    titleId,
    releaseOrder: r,
    chronologicalOrder: c,
    recommendedOrder: rec,
    note: null,
  });

  it('aceita ordens completas e recomendada parcial', () => {
    expect(validateFranchiseEntries([entry('a', 1, 2, 1), entry('b', 2, 1)])).toEqual([]);
    expect(validateFranchiseEntries([])).toEqual([]);
  });

  it('recusa repetição, buracos e título duplicado', () => {
    expect(validateFranchiseEntries([entry('a', 1, 1), entry('b', 1, 2)])).toEqual([
      'A ordem de lançamento deve numerar os títulos de 1 a 2, sem repetir.',
    ]);
    expect(validateFranchiseEntries([entry('a', 1, 1), entry('b', 2, 3)])).toEqual([
      'A ordem cronológica deve numerar os títulos de 1 a 2, sem repetir.',
    ]);
    expect(validateFranchiseEntries([entry('a', 1, 1, 2), entry('b', 2, 2)])).toEqual([
      'A ordem recomendada deve numerar os títulos de 1 a 1, sem repetir.',
    ]);
    expect(validateFranchiseEntries([entry('a', 1, 1), entry('a', 2, 2)])).toEqual([
      'Um título aparece mais de uma vez na franquia.',
    ]);
  });

  it('gera identificadores legíveis', () => {
    expect(slugify('Crônicas do Vale: Edição Especial!')).toBe('cronicas-do-vale-edicao-especial');
    expect(slugify('  ')).toBe('');
  });
});
