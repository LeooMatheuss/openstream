import { describe, expect, it } from 'vitest';
import { cleanSearch, normalizeSearch } from './search-text.js';

describe('normalizeSearch', () => {
  it('ignora acentos, maiúsculas e espaços repetidos', () => {
    expect(normalizeSearch('  Ação   e REAÇÃO ')).toBe('acao e reacao');
    expect(normalizeSearch('Crônicas do Vale')).toBe(normalizeSearch('cronicas  do vale'));
  });
});

describe('cleanSearch', () => {
  it('colapsa espaços e limita a 200 caracteres', () => {
    expect(cleanSearch('  noite \n sem   fim ')).toBe('noite sem fim');
    expect(cleanSearch('a'.repeat(250))).toHaveLength(200);
  });
});
