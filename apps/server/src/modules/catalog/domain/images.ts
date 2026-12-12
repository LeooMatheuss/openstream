/**
 * Imagens são guardadas como referência à fonte, nunca copiadas:
 * `tmdb:/caminho.jpg` (servidor de imagens do TMDB) ou `ia:identificador` (miniatura do Internet Archive).
 */
export type ImageSize = 'thumb' | 'poster' | 'backdrop' | 'profile' | 'logo' | 'still';

const TMDB_SIZES: Record<ImageSize, string> = {
  thumb: 'w185',
  poster: 'w500',
  backdrop: 'w1280',
  profile: 'w185',
  logo: 'w92',
  still: 'w300',
};

export interface ImageBases {
  tmdb: string;
  internetArchive: string;
}

export function imageUrl(ref: string | null, size: ImageSize, bases: ImageBases): string | null {
  if (!ref) return null;
  if (ref.startsWith('tmdb:/')) return `${bases.tmdb}/${TMDB_SIZES[size]}${ref.slice(5)}`;
  if (ref.startsWith('ia:')) {
    return `${bases.internetArchive}/services/img/${encodeURIComponent(ref.slice(3))}`;
  }
  return null;
}

export const tmdbRef = (path: string | null | undefined) => (path ? `tmdb:${path}` : null);
