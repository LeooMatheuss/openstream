import { describe, expect, it } from 'vitest';
import { mapBrRating, strictestRating } from './maturity.js';

describe('classificação indicativa', () => {
  it('converte os códigos brasileiros', () => {
    expect(mapBrRating('L')).toBe('BR-L');
    expect(mapBrRating('AL')).toBe('BR-L');
    expect(mapBrRating(' 14 ')).toBe('BR-14');
    expect(mapBrRating('A18')).toBe('BR-18');
    expect(mapBrRating('R')).toBeNull();
    expect(mapBrRating('')).toBeNull();
  });

  it('usa a mais restritiva quando há várias', () => {
    expect(strictestRating(['12', '', '16', 'L'])).toBe('BR-16');
    expect(strictestRating([undefined, 'NR'])).toBeNull();
  });
});
