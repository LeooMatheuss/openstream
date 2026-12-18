import type { TitleKind } from '../../../platform/database/schema.js';
import { tmdbRef } from '../domain/images.js';
import type { ImportedCollection, ImportedTitle } from '../domain/imported-title.js';
import { strictestRating } from '../domain/maturity.js';
import { ExternalApiError, HttpJsonClient } from './http-client.js';

// ---------- Formato das respostas usadas (subconjunto da API v3) ----------

interface TmdbCredit {
  id: number;
  name: string;
  known_for_department?: string | null;
  profile_path?: string | null;
  character?: string | null;
  job?: string | null;
  order?: number;
}

interface TmdbProviderOffer {
  provider_id: number;
  provider_name: string;
  logo_path: string | null;
  display_priority: number;
}

type TmdbRegionProviders = {
  link?: string;
} & Partial<Record<'flatrate' | 'free' | 'ads' | 'rent' | 'buy', TmdbProviderOffer[]>>;

interface TmdbTranslation {
  iso_3166_1: string;
  iso_639_1: string;
  data: { title?: string; name?: string; overview?: string; tagline?: string };
}

interface TmdbCommon {
  id: number;
  adult?: boolean;
  original_language?: string | null;
  overview?: string | null;
  tagline?: string | null;
  popularity?: number;
  vote_average?: number;
  vote_count?: number;
  poster_path?: string | null;
  backdrop_path?: string | null;
  genres?: { id: number; name: string }[];
  credits?: { cast?: TmdbCredit[]; crew?: TmdbCredit[] };
  external_ids?: { imdb_id?: string | null };
  'watch/providers'?: { results?: Record<string, TmdbRegionProviders> };
  translations?: { translations?: TmdbTranslation[] };
  production_companies?: {
    id: number;
    name: string;
    logo_path?: string | null;
    origin_country?: string | null;
  }[];
  production_countries?: { iso_3166_1: string }[];
  origin_country?: string[];
  spoken_languages?: { iso_639_1: string }[];
  videos?: { results?: TmdbVideo[] };
  /** Filmes: `keywords.keywords`; séries: `keywords.results`. */
  keywords?: {
    keywords?: { id: number; name: string }[];
    results?: { id: number; name: string }[];
  };
}

export interface TmdbVideo {
  iso_639_1?: string | null;
  key: string;
  name?: string | null;
  site: string;
  type: string;
  official?: boolean;
  published_at?: string | null;
}

export interface TmdbCollection {
  id: number;
  name: string;
  overview?: string | null;
  poster_path?: string | null;
  backdrop_path?: string | null;
  parts?: { id: number; release_date?: string | null; adult?: boolean }[];
}

export interface TmdbMovie extends TmdbCommon {
  title: string;
  original_title: string;
  release_date?: string | null;
  runtime?: number | null;
  release_dates?: {
    results?: { iso_3166_1: string; release_dates: { certification?: string }[] }[];
  };
  belongs_to_collection?: {
    id: number;
    name: string;
    poster_path?: string | null;
    backdrop_path?: string | null;
  } | null;
}

export interface TmdbSeries extends TmdbCommon {
  name: string;
  original_name: string;
  first_air_date?: string | null;
  last_air_date?: string | null;
  status?: string | null;
  number_of_seasons?: number | null;
  number_of_episodes?: number | null;
  episode_run_time?: number[];
  created_by?: { id: number; name: string; profile_path?: string | null }[];
  content_ratings?: { results?: { iso_3166_1: string; rating?: string }[] };
  seasons?: {
    season_number: number;
    name?: string | null;
    overview?: string | null;
    air_date?: string | null;
    episode_count?: number | null;
    poster_path?: string | null;
  }[];
}

export interface TmdbSeason {
  season_number: number;
  episodes?: {
    episode_number: number;
    name?: string | null;
    overview?: string | null;
    air_date?: string | null;
    runtime?: number | null;
    still_path?: string | null;
  }[];
}

export interface TmdbPage<T> {
  page: number;
  total_pages: number;
  results: T[];
}

export interface TmdbSearchResult {
  id: number;
  title?: string;
  name?: string;
  original_title?: string;
  original_name?: string;
  release_date?: string;
  first_air_date?: string;
  overview?: string;
  poster_path?: string | null;
  popularity?: number;
  adult?: boolean;
}

export interface TmdbWatchProvider {
  provider_id: number;
  provider_name: string;
  logo_path: string | null;
  display_priority?: number;
  display_priorities?: Record<string, number>;
}

export type TmdbList = 'popular' | 'top_rated';

const CREW_JOBS = new Set(['Director', 'Screenplay', 'Writer', 'Novel', 'Original Music Composer']);
const MAX_CAST = 20;
const MAX_SEASONS = 40;
const MAX_VIDEOS = 5;
const MAX_KEYWORDS = 50;
const ANIMATION_GENRE = 16;
const VIDEO_SITES = { YouTube: 'youtube', Vimeo: 'vimeo' } as const;
const VIDEO_TYPES = { Trailer: 'trailer', Teaser: 'teaser' } as const;
/** Curta-metragem: até 40 minutos (critério da Academia). */
const SHORT_FILM_MAX_MINUTES = 40;

const isCountry = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Z]{2}$/.test(value);
const isLanguage = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-z]{2,3}$/.test(value);

/**
 * Anime pela fonte: animação com idioma original japonês ou produzida no Japão. É só a sugestão
 * inicial; o painel pode corrigir (ADR 0035).
 */
export function looksLikeAnime(item: {
  genres?: { id: number }[];
  original_language?: string | null;
  origin_country?: string[];
  production_countries?: { iso_3166_1: string }[];
}): boolean {
  const animation = (item.genres ?? []).some((g) => g.id === ANIMATION_GENRE);
  if (!animation) return false;
  return (
    item.original_language === 'ja' ||
    (item.origin_country ?? []).includes('JP') ||
    (item.production_countries ?? []).some((c) => c.iso_3166_1 === 'JP')
  );
}

/**
 * Trailers e teasers oficiais do YouTube e do Vimeo, do idioma principal primeiro, depois inglês;
 * trailer antes de teaser; o mais recente antes (ADR 0036).
 */
export function pickVideos(videos: TmdbVideo[], language: string): ImportedTitle['videos'] {
  const main = language.split('-')[0];
  const rank = (v: TmdbVideo) => (v.iso_639_1 === main ? 0 : v.iso_639_1 === 'en' ? 1 : 2);
  return videos
    .filter(
      (v) =>
        v.official !== false &&
        v.site in VIDEO_SITES &&
        v.type in VIDEO_TYPES &&
        /^[A-Za-z0-9_-]{1,64}$/.test(v.key),
    )
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        (a.type === b.type ? 0 : a.type === 'Trailer' ? -1 : 1) ||
        (b.published_at ?? '').localeCompare(a.published_at ?? ''),
    )
    .slice(0, MAX_VIDEOS)
    .map((v) => ({
      site: VIDEO_SITES[v.site as keyof typeof VIDEO_SITES],
      key: v.key,
      type: VIDEO_TYPES[v.type as keyof typeof VIDEO_TYPES],
      name: v.name?.slice(0, 300) || null,
      language: isLanguage(v.iso_639_1) ? v.iso_639_1 : null,
      publishedAt: v.published_at || null,
    }));
}

export const tmdbPath = (kind: TitleKind) => (kind === 'movie' ? 'movie' : 'tv');
/** Os ids do TMDB se repetem entre filmes e séries: o id externo inclui o tipo. */
export const tmdbExternalId = (kind: TitleKind, id: number) => `${tmdbPath(kind)}/${id}`;

export function parseTmdbExternalId(value: string): { kind: TitleKind; id: number } | null {
  const match = value.match(/^(movie|tv)\/(\d+)$/);
  if (!match) return null;
  return { kind: match[1] === 'movie' ? 'movie' : 'series', id: Number(match[2]) };
}

export interface TmdbClientOptions {
  token: string | undefined;
  baseUrl: string;
  language: string;
  region: string;
  userAgent: string;
  fetch?: typeof fetch;
}

/** Cliente da API do TMDB. Requer o token de leitura (v4) — sem ele, `configured` é falso. */
export class TmdbClient {
  private readonly http: HttpJsonClient;

  constructor(private readonly options: TmdbClientOptions) {
    this.http = new HttpJsonClient({
      service: 'TMDB',
      userAgent: options.userAgent,
      // O TMDB aceita cerca de 50 req/s; ficamos bem abaixo.
      minIntervalMs: 50,
      headers: options.token ? { authorization: `Bearer ${options.token}` } : {},
      ...(options.fetch ? { fetch: options.fetch } : {}),
    });
  }

  get configured(): boolean {
    return Boolean(this.options.token);
  }

  get region(): string {
    return this.options.region;
  }

  private url(path: string, params: Record<string, string | number | undefined> = {}): URL {
    const url = new URL(`${this.options.baseUrl}${path}`);
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
    return url;
  }

  async fetchTitle(kind: TitleKind, id: number): Promise<ImportedTitle | null> {
    const language = this.options.language;
    if (kind === 'movie') {
      const movie = await this.http.get<TmdbMovie>(
        this.url(`/movie/${id}`, {
          language,
          append_to_response:
            'credits,release_dates,external_ids,watch/providers,translations,videos,keywords',
          include_video_language: this.videoLanguages(),
        }),
      );
      if (movie.adult) return null;
      const collection = movie.belongs_to_collection
        ? await this.fetchCollection(movie.belongs_to_collection.id).catch(() => null)
        : null;
      return this.mapMovie(movie, collection);
    }
    const series = await this.http.get<TmdbSeries>(
      this.url(`/tv/${id}`, {
        language,
        append_to_response:
          'credits,content_ratings,external_ids,watch/providers,translations,videos,keywords',
        include_video_language: this.videoLanguages(),
      }),
    );
    if (series.adult) return null;
    const seasons: TmdbSeason[] = [];
    for (const season of (series.seasons ?? []).slice(0, MAX_SEASONS)) {
      seasons.push(
        await this.http.get<TmdbSeason>(
          this.url(`/tv/${id}/season/${season.season_number}`, { language }),
        ),
      );
    }
    return this.mapSeries(series, seasons);
  }

  /** Idioma principal, inglês e vídeos sem idioma. */
  private videoLanguages(): string {
    const main = this.options.language.split('-')[0];
    return [...new Set([main, 'en'])].join(',') + ',null';
  }

  /** Coleção (saga) no idioma principal e em inglês. */
  async fetchCollection(id: number): Promise<ImportedCollection> {
    const main = await this.http.get<TmdbCollection>(
      this.url(`/collection/${id}`, { language: this.options.language }),
    );
    const english =
      this.options.language === 'en-US'
        ? null
        : await this.http
            .get<TmdbCollection>(this.url(`/collection/${id}`, { language: 'en-US' }))
            .catch(() => null);
    return this.mapCollection(main, english);
  }

  mapCollection(main: TmdbCollection, english: TmdbCollection | null): ImportedCollection {
    const localizations: ImportedCollection['localizations'] = [
      {
        locale: this.options.language,
        name: main.name.slice(0, 300),
        overview: main.overview?.slice(0, 5000) || null,
      },
    ];
    if (english?.name) {
      localizations.push({
        locale: 'en-US',
        name: english.name.slice(0, 300),
        overview: english.overview?.slice(0, 5000) || null,
      });
    }
    return {
      tmdbId: main.id,
      posterRef: tmdbRef(main.poster_path),
      backdropRef: tmdbRef(main.backdrop_path),
      localizations,
      partIds: (main.parts ?? []).filter((p) => !p.adult).map((p) => p.id),
    };
  }

  list(kind: TitleKind, list: TmdbList, page: number) {
    return this.http.get<TmdbPage<{ id: number; adult?: boolean }>>(
      this.url(`/${tmdbPath(kind)}/${list}`, {
        language: this.options.language,
        region: this.options.region,
        page,
      }),
    );
  }

  /** Ids alterados no TMDB no intervalo (no máximo 14 dias). Datas no formato AAAA-MM-DD. */
  changes(kind: TitleKind, startDate: string, endDate: string, page: number) {
    return this.http.get<TmdbPage<{ id: number; adult?: boolean | null }>>(
      this.url(`/${tmdbPath(kind)}/changes`, {
        start_date: startDate,
        end_date: endDate,
        page,
      }),
    );
  }

  search(kind: TitleKind, query: string, year?: number) {
    return this.http.get<TmdbPage<TmdbSearchResult>>(
      this.url(`/search/${tmdbPath(kind)}`, {
        query,
        language: this.options.language,
        include_adult: 'false',
        ...(year ? (kind === 'movie' ? { year } : { first_air_date_year: year }) : {}),
      }),
    );
  }

  genres(kind: TitleKind) {
    return this.http.get<{ genres: { id: number; name: string }[] }>(
      this.url(`/genre/${tmdbPath(kind)}/list`, { language: this.options.language }),
    );
  }

  watchProviders(kind: TitleKind) {
    return this.http.get<{ results: TmdbWatchProvider[] }>(
      this.url(`/watch/providers/${tmdbPath(kind)}`, {
        language: this.options.language,
        watch_region: this.options.region,
      }),
    );
  }

  /**
   * Só as ofertas de "onde assistir" de um título, na região da instância (reverificação, Fase 13).
   * `null` quando o título não existe mais no TMDB.
   */
  async fetchOffers(kind: TitleKind, id: number): Promise<ImportedTitle['offers'] | null> {
    try {
      return this.mapOffers(
        await this.http.get<{ results?: Record<string, TmdbRegionProviders> }>(
          this.url(`/${tmdbPath(kind)}/${id}/watch/providers`),
        ),
      );
    } catch (error) {
      if (error instanceof ExternalApiError && error.status === 404) return null;
      throw error;
    }
  }

  // ---------- Mapeamento para o formato interno ----------

  /** Ofertas da região da instância. O TMDB (dados da JustWatch) dá um link por região, não por serviço. */
  mapOffers(
    providers: { results?: Record<string, TmdbRegionProviders> } | undefined,
  ): ImportedTitle['offers'] {
    const region = providers?.results?.[this.options.region];
    const offers: ImportedTitle['offers'] = [];
    if (!region?.link?.startsWith('https://')) return offers;
    for (const type of ['flatrate', 'free', 'ads', 'rent', 'buy'] as const) {
      for (const p of region[type] ?? []) {
        offers.push({
          provider: {
            id: `tmdb-${p.provider_id}`,
            name: p.provider_name,
            logoRef: tmdbRef(p.logo_path),
            displayPriority: p.display_priority,
          },
          type,
          link: region.link,
        });
      }
    }
    return offers;
  }

  mapMovie(movie: TmdbMovie, collection: ImportedCollection | null = null): ImportedTitle {
    const certifications = (movie.release_dates?.results ?? [])
      .filter((r) => r.iso_3166_1 === this.options.region)
      .flatMap((r) => r.release_dates.map((d) => d.certification));
    return {
      ...this.mapCommon(movie, 'movie', movie.title, movie.original_title),
      format:
        movie.runtime && movie.runtime <= SHORT_FILM_MAX_MINUTES ? ('short' as const) : 'movie',
      collection:
        collection ??
        (movie.belongs_to_collection
          ? {
              tmdbId: movie.belongs_to_collection.id,
              posterRef: tmdbRef(movie.belongs_to_collection.poster_path),
              backdropRef: tmdbRef(movie.belongs_to_collection.backdrop_path),
              localizations: [
                {
                  locale: this.options.language,
                  name: movie.belongs_to_collection.name.slice(0, 300),
                  overview: null,
                },
              ],
              partIds: [],
            }
          : null),
      releaseDate: movie.release_date || null,
      endDate: null,
      runtimeMinutes: movie.runtime || null,
      maturityRatingId: strictestRating(certifications),
      seriesStatus: null,
      seasonCount: null,
      episodeCount: null,
      seasons: [],
    };
  }

  mapSeries(series: TmdbSeries, seasons: TmdbSeason[]): ImportedTitle {
    const ratings = (series.content_ratings?.results ?? [])
      .filter((r) => r.iso_3166_1 === this.options.region)
      .map((r) => r.rating);
    const ended = series.status === 'Ended' || series.status === 'Canceled';
    const episodesBySeason = new Map(seasons.map((s) => [s.season_number, s.episodes ?? []]));
    const common = this.mapCommon(series, 'series', series.name, series.original_name);
    const creators = (series.created_by ?? []).map((c, index) => ({
      person: {
        tmdbId: c.id,
        name: c.name,
        department: 'Writing',
        profileRef: tmdbRef(c.profile_path),
      },
      kind: 'crew' as const,
      character: null,
      job: 'Creator',
      order: index,
    }));
    return {
      ...common,
      credits: [...creators, ...common.credits],
      format: 'tv',
      collection: null,
      releaseDate: series.first_air_date || null,
      endDate: ended ? series.last_air_date || null : null,
      runtimeMinutes: series.episode_run_time?.[0] || null,
      maturityRatingId: strictestRating(ratings),
      seriesStatus: series.status ?? null,
      seasonCount: series.number_of_seasons ?? null,
      episodeCount: series.number_of_episodes ?? null,
      seasons: (series.seasons ?? []).slice(0, MAX_SEASONS).map((s) => ({
        number: s.season_number,
        name: s.name || null,
        overview: s.overview || null,
        airDate: s.air_date || null,
        episodeCount: s.episode_count ?? null,
        posterRef: tmdbRef(s.poster_path),
        episodes: (episodesBySeason.get(s.season_number) ?? []).map((e) => ({
          number: e.episode_number,
          name: e.name || null,
          overview: e.overview || null,
          airDate: e.air_date || null,
          runtimeMinutes: e.runtime || null,
          stillRef: tmdbRef(e.still_path),
        })),
      })),
    };
  }

  private mapCommon(
    item: TmdbCommon,
    kind: TitleKind,
    localizedTitle: string,
    originalTitle: string,
  ): Pick<
    ImportedTitle,
    | 'kind'
    | 'tmdbId'
    | 'imdbId'
    | 'originalTitle'
    | 'originalLanguage'
    | 'popularity'
    | 'voteAverage'
    | 'voteCount'
    | 'posterRef'
    | 'backdropRef'
    | 'localizations'
    | 'genres'
    | 'credits'
    | 'offers'
    | 'isAnime'
    | 'companies'
    | 'countries'
    | 'languages'
    | 'keywords'
    | 'videos'
  > {
    const [language, country] = this.options.language.split('-');
    const localizations: ImportedTitle['localizations'] = [
      {
        locale: this.options.language,
        title: localizedTitle || originalTitle,
        overview: item.overview || null,
        tagline: item.tagline || null,
      },
    ];
    // Inglês como reserva quando a tradução para o idioma principal não tem sinopse.
    const english = item.translations?.translations?.find(
      (t) => t.iso_639_1 === 'en' && t.iso_3166_1 === 'US',
    );
    if (english && !(language === 'en' && country === 'US')) {
      localizations.push({
        locale: 'en-US',
        title: english.data.title || english.data.name || originalTitle,
        overview: english.data.overview || null,
        tagline: english.data.tagline || null,
      });
    }

    const cast = (item.credits?.cast ?? [])
      .slice()
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      .slice(0, MAX_CAST)
      .map((c, index) => ({
        person: {
          tmdbId: c.id,
          name: c.name,
          department: c.known_for_department ?? null,
          profileRef: tmdbRef(c.profile_path),
        },
        kind: 'cast' as const,
        character: c.character || null,
        job: null,
        order: index,
      }));
    const crew = (item.credits?.crew ?? [])
      .filter((c) => c.job && CREW_JOBS.has(c.job))
      .map((c, index) => ({
        person: {
          tmdbId: c.id,
          name: c.name,
          department: c.known_for_department ?? null,
          profileRef: tmdbRef(c.profile_path),
        },
        kind: 'crew' as const,
        character: null,
        job: c.job ?? null,
        order: 100 + index,
      }));

    const offers = this.mapOffers(item['watch/providers']);

    return {
      kind,
      tmdbId: tmdbExternalId(kind, item.id),
      imdbId: item.external_ids?.imdb_id || null,
      originalTitle: originalTitle || localizedTitle,
      originalLanguage: item.original_language?.match(/^[a-z]{2,3}$/)
        ? item.original_language
        : null,
      popularity: item.popularity ?? 0,
      voteAverage: item.vote_count ? (item.vote_average ?? null) : null,
      voteCount: item.vote_count ?? null,
      posterRef: tmdbRef(item.poster_path),
      backdropRef: tmdbRef(item.backdrop_path),
      localizations,
      genres: item.genres ?? [],
      credits: [...cast, ...crew],
      offers,
      isAnime: looksLikeAnime(item),
      companies: (item.production_companies ?? []).slice(0, 20).map((c) => ({
        tmdbId: c.id,
        name: c.name.slice(0, 300),
        logoRef: tmdbRef(c.logo_path),
        originCountry: isCountry(c.origin_country) ? c.origin_country : null,
      })),
      countries: [
        ...new Set((item.production_countries ?? []).map((c) => c.iso_3166_1).filter(isCountry)),
      ]
        .map((country): ImportedTitle['countries'][number] => ({ country, role: 'production' }))
        .concat(
          [...new Set((item.origin_country ?? []).filter(isCountry))].map((country) => ({
            country,
            role: 'origin' as const,
          })),
        ),
      languages: [
        ...new Set((item.spoken_languages ?? []).map((l) => l.iso_639_1).filter(isLanguage)),
      ],
      keywords: [
        ...new Set(
          (item.keywords?.keywords ?? item.keywords?.results ?? [])
            .map((k) => k.name.trim().slice(0, 100))
            .filter(Boolean),
        ),
      ].slice(0, MAX_KEYWORDS),
      videos: pickVideos(item.videos?.results ?? [], this.options.language),
    };
  }
}
