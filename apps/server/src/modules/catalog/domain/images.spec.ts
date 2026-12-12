import { describe, expect, it } from 'vitest';
import { imageUrl } from './images.js';

const bases = { tmdb: 'https://image.tmdb.org/t/p', internetArchive: 'https://archive.org' };

describe('imageUrl', () => {
  it('monta endereços do TMDB e do Internet Archive', () => {
    expect(imageUrl('tmdb:/abc.jpg', 'poster', bases)).toBe(
      'https://image.tmdb.org/t/p/w500/abc.jpg',
    );
    expect(imageUrl('ia:Night.Of_The', 'thumb', bases)).toBe(
      'https://archive.org/services/img/Night.Of_The',
    );
  });

  it('ignora referências desconhecidas', () => {
    expect(imageUrl(null, 'poster', bases)).toBeNull();
    expect(imageUrl('http://evil.example/x.jpg', 'poster', bases)).toBeNull();
  });
});
