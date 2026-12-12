import { describe, expect, it } from 'vitest';
import { CatalogSearchService } from './catalog-search.service.js';
import { pickLocalization, pickOverview } from './localization.js';

const viewer = (maxAge: number | null) => ({
  userId: 'u',
  profileId: 'p',
  isKids: maxAge !== null,
  maxAge,
  locale: 'pt-BR',
});

describe('filtros de busca', () => {
  it('sempre aplica o limite de classificação do perfil', () => {
    expect(CatalogSearchService.filters(viewer(10), { page: 1, pageSize: 10 })).toEqual([
      'maturityAge <= 10',
    ]);
    expect(CatalogSearchService.filters(viewer(null), { page: 1, pageSize: 10 })).toEqual([]);
  });

  it('combina os filtros e ignora ids inválidos', () => {
    expect(
      CatalogSearchService.filters(viewer(null), {
        page: 1,
        pageSize: 10,
        kind: 'series',
        genreId: 18,
        providerId: 'tmdb-8',
        free: true,
        yearFrom: 1990,
      }),
    ).toEqual([
      'kind = series',
      'genreIds = 18',
      'providerIds = "tmdb-8"',
      'free = true',
      'year >= 1990',
    ]);
    expect(
      CatalogSearchService.filters(viewer(null), {
        page: 1,
        pageSize: 10,
        providerId: 'x" OR 1=1',
      }),
    ).toEqual([]);
  });
});

describe('escolha de tradução', () => {
  const locs = [
    { locale: 'en-US', title: 'Night', overview: 'English overview' },
    { locale: 'pt-BR', title: 'Noite', overview: null },
  ];

  it('prefere o idioma do perfil e usa outra sinopse quando falta', () => {
    expect(pickLocalization(locs, 'pt-BR')?.title).toBe('Noite');
    expect(pickOverview(locs, 'pt-BR')).toBe('English overview');
    expect(pickLocalization(locs, 'en-GB')?.title).toBe('Night');
  });
});
