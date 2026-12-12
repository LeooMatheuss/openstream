import type { CreditKind, OfferType, TitleKind } from '../../../platform/database/schema.js';

/** Representação de um título vindo de uma fonte externa, já normalizada para o importador. */
export interface ImportedTitle {
  kind: TitleKind;
  /** Identificador principal na fonte (ex.: TMDB `movie/653`). */
  tmdbId: string;
  imdbId: string | null;
  originalTitle: string;
  originalLanguage: string | null;
  releaseDate: string | null;
  endDate: string | null;
  runtimeMinutes: number | null;
  maturityRatingId: string | null;
  seriesStatus: string | null;
  seasonCount: number | null;
  episodeCount: number | null;
  popularity: number;
  voteAverage: number | null;
  voteCount: number | null;
  posterRef: string | null;
  backdropRef: string | null;
  localizations: {
    locale: string;
    title: string;
    overview: string | null;
    tagline: string | null;
  }[];
  genres: { id: number; name: string }[];
  credits: {
    person: { tmdbId: number; name: string; department: string | null; profileRef: string | null };
    kind: CreditKind;
    character: string | null;
    job: string | null;
    order: number;
  }[];
  offers: {
    provider: { id: string; name: string; logoRef: string | null; displayPriority: number };
    type: OfferType;
    link: string;
  }[];
  seasons: {
    number: number;
    name: string | null;
    overview: string | null;
    airDate: string | null;
    episodeCount: number | null;
    posterRef: string | null;
    episodes: {
      number: number;
      name: string | null;
      overview: string | null;
      airDate: string | null;
      runtimeMinutes: number | null;
      stillRef: string | null;
    }[];
  }[];
}
