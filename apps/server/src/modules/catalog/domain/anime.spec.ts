import { describe, expect, it } from 'vitest';
import {
  alternativeTitles,
  animeMatchScore,
  bestMatch,
  catalogFormat,
  catalogRelation,
  seasonFor,
} from './anime.js';
import { toStored } from './relations.js';

describe('correspondência com o AniList', () => {
  const series = {
    kind: 'series' as const,
    names: ['竹林の守護者', 'Guardiões do Bambuzal'],
    year: 2023,
  };

  it('usa o melhor par de nomes e o ano', () => {
    const score = animeMatchScore(series, {
      id: 1,
      format: 'TV',
      names: ['Chikurin no Shugosha', '竹林の守護者'],
      year: 2023,
    });
    expect(score).toBe(1);
  });

  it('corta a nota de formato incompatível e de formato secundário', () => {
    const names = ['竹林の守護者'];
    expect(animeMatchScore(series, { id: 1, format: 'MOVIE', names, year: 2023 })).toBe(0.5);
    expect(animeMatchScore(series, { id: 1, format: 'SPECIAL', names, year: 2023 })).toBeCloseTo(
      0.9,
    );
  });

  it('manda para a revisão duas obras quase empatadas', () => {
    expect(
      bestMatch([
        { id: 1, score: 0.97 },
        { id: 2, score: 0.95 },
      ])!.score,
    ).toBeLessThan(0.9);
    expect(
      bestMatch([
        { id: 1, score: 0.97 },
        { id: 2, score: 0.6 },
      ]),
    ).toEqual({ id: 1, score: 0.97 });
    expect(bestMatch([])).toBeNull();
  });
});

describe('temporada pela data de estreia', () => {
  const seasons = [
    { number: 0, airDate: '2023-01-01' },
    { number: 1, airDate: '2023-04-05' },
    { number: 2, airDate: '2024-10-02' },
  ];

  it('escolhe a última temporada que estreou até 15 dias depois', () => {
    expect(seasonFor({ date: '2023-04-05', year: 2023 }, seasons)).toBe(1);
    expect(seasonFor({ date: '2024-09-25', year: 2024 }, seasons)).toBe(2);
    expect(seasonFor({ date: '2024-01-10', year: 2024 }, seasons)).toBe(1);
  });

  it('usa o meio do ano sem data e a 1 antes da primeira', () => {
    expect(seasonFor({ date: null, year: 2025 }, seasons)).toBe(2);
    expect(seasonFor({ date: '2020-01-01', year: 2020 }, seasons)).toBe(1);
    expect(seasonFor({ date: null, year: null }, seasons)).toBeNull();
    expect(seasonFor({ date: '2023-04-05', year: 2023 }, [])).toBeNull();
  });
});

describe('conversões', () => {
  it('relações do AniList mantêm o sentido "B é r de A"', () => {
    // A obra B é a continuação de A: no catálogo, B é sequência de A.
    expect(toStored('A', 'B', catalogRelation('SEQUEL'))).toEqual({
      from: 'A',
      to: 'B',
      relation: 'sequel',
    });
    // B é a prequela de A: gravado como "A é sequência de B".
    expect(toStored('A', 'B', catalogRelation('PREQUEL'))).toEqual({
      from: 'B',
      to: 'A',
      relation: 'sequel',
    });
    expect(catalogRelation('COMPILATION')).toBe('summary');
    expect(catalogRelation('ALTERNATIVE')).toBe('alternative_version');
  });

  it('formato do catálogo respeita o tipo do título', () => {
    expect(catalogFormat('series', 'TV_SHORT', 3)).toBe('tv_short');
    expect(catalogFormat('series', 'MOVIE', 100)).toBeNull();
    expect(catalogFormat('movie', 'MOVIE', 30)).toBe('short');
    expect(catalogFormat('movie', 'MOVIE', null)).toBe('movie');
    expect(catalogFormat('movie', 'TV', 24)).toBeNull();
  });

  it('nomes alternativos sem repetir os já conhecidos', () => {
    expect(
      alternativeTitles(
        ['竹林の守護者', 'Guardiões do Bambuzal'],
        [
          'Chikurin no Shugosha',
          '竹林の守護者',
          'Guardioes do bambuzal',
          'Chikurin no shugosha',
          '',
        ],
      ),
    ).toEqual(['Chikurin no Shugosha']);
  });
});
