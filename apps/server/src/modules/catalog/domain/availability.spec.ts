import { describe, expect, it } from 'vitest';
import { currentAnimeSeason, previousAnimeSeason } from './anime.js';
import { offerState } from './availability.js';

describe('estado da oferta', () => {
  const now = new Date('2026-12-18T12:00:00Z');
  const daysAgo = (n: number) => new Date(now.getTime() - n * 24 * 60 * 60 * 1000);

  it('disponível até 14 dias sem verificação; depois, não confirmada', () => {
    expect(offerState('available', daysAgo(1), now)).toBe('available');
    expect(offerState('available', daysAgo(14), now)).toBe('available');
    expect(offerState('available', daysAgo(15), now)).toBe('unconfirmed');
    expect(offerState('unavailable', daysAgo(0), now)).toBe('unavailable');
  });
});

describe('temporada de anime pela data', () => {
  it('inverno, primavera, verão e outono por trimestre', () => {
    expect(currentAnimeSeason(new Date('2026-01-10T00:00:00Z'))).toEqual({
      season: 'winter',
      year: 2026,
    });
    expect(currentAnimeSeason(new Date('2026-04-01T00:00:00Z')).season).toBe('spring');
    expect(currentAnimeSeason(new Date('2026-09-30T00:00:00Z')).season).toBe('summer');
    expect(currentAnimeSeason(new Date('2026-12-18T00:00:00Z')).season).toBe('fall');
  });

  it('a anterior ao inverno é o outono do ano passado', () => {
    expect(previousAnimeSeason({ season: 'winter', year: 2026 })).toEqual({
      season: 'fall',
      year: 2025,
    });
    expect(previousAnimeSeason({ season: 'summer', year: 2026 })).toEqual({
      season: 'spring',
      year: 2026,
    });
  });
});
