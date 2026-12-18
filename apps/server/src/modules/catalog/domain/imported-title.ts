import type {
  CountryRole,
  CreditKind,
  OfferType,
  TitleFormat,
  TitleKind,
  VideoSite,
  VideoType,
} from '../../../platform/database/schema.js';

/** Coleção do TMDB (saga de filmes), com nome e sinopse por idioma. */
export interface ImportedCollection {
  tmdbId: number;
  posterRef: string | null;
  backdropRef: string | null;
  localizations: { locale: string; name: string; overview: string | null }[];
  /** Filmes da coleção no TMDB (ids numéricos), para importar os que faltam. */
  partIds: number[];
}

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
  /**
   * Sugestão da fonte para anime e formato. Só vale na criação do título: depois, quem decide é o
   * painel (ADR 0035).
   */
  isAnime: boolean;
  format: TitleFormat;
  collection: ImportedCollection | null;
  companies: {
    tmdbId: number;
    name: string;
    logoRef: string | null;
    originCountry: string | null;
  }[];
  countries: { country: string; role: CountryRole }[];
  /** Idiomas falados (ISO 639-1). */
  languages: string[];
  /** Palavras-chave do TMDB: só entram na busca. */
  keywords: string[];
  videos: {
    site: VideoSite;
    key: string;
    type: VideoType;
    name: string | null;
    language: string | null;
    publishedAt: string | null;
  }[];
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
