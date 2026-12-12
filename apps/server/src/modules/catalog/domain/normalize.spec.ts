import { describe, expect, it } from 'vitest';
import {
  cleanArchiveTitle,
  matchScore,
  normalizeTitle,
  titleSimilarity,
  yearOf,
} from './normalize.js';

describe('normalizeTitle', () => {
  it('remove acentos, pontuação, artigos iniciais e anos entre parênteses', () => {
    expect(normalizeTitle('A Noite dos Mortos-Vivos')).toBe('noite dos mortos vivos');
    expect(normalizeTitle('The General (1926)')).toBe('general');
    expect(normalizeTitle('Nosferatu, eine Symphonie des Grauens')).toBe(
      'nosferatu eine symphonie des grauens',
    );
    expect(normalizeTitle('Ação & Reação')).toBe('acao and reacao');
  });
});

describe('cleanArchiveTitle', () => {
  it('remove ruídos comuns de acervos', () => {
    expect(cleanArchiveTitle('Nosferatu_DVD_quality')).toBe('Nosferatu');
    expect(cleanArchiveTitle('Night.Of.The.Living.Dead 1080p')).toBe('Night Of The Living Dead');
  });
});

describe('matchScore', () => {
  it('é máximo para o mesmo título e ano', () => {
    expect(
      matchScore(
        { title: 'Night of the Living Dead', year: 1968 },
        { title: 'night of the living dead', year: 1968 },
      ),
    ).toBe(1);
  });

  it('penaliza anos diferentes (refilmagens)', () => {
    const remake = matchScore(
      { title: 'Nosferatu', year: 1922 },
      { title: 'Nosferatu', year: 2024 },
    );
    expect(remake).toBeLessThan(0.5);
  });

  it('sem ano, nunca passa do limite de correspondência automática', () => {
    expect(matchScore({ title: 'Nosferatu', year: null }, { title: 'Nosferatu', year: 1922 })).toBe(
      0.85,
    );
  });

  it('títulos diferentes têm similaridade baixa', () => {
    expect(titleSimilarity('Metropolis', 'Night of the Living Dead')).toBeLessThan(0.3);
  });
});

describe('yearOf', () => {
  it('extrai o ano de datas', () => {
    expect(yearOf('1968-10-01')).toBe(1968);
    expect(yearOf(null)).toBeNull();
    expect(yearOf('')).toBeNull();
  });
});
