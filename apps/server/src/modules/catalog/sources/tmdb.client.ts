import type { TitleKind } from '../../../platform/database/schema.js';
import { tmdbRef } from '../domain/images.js';
import type { ImportedTitle } from '../domain/imported-title.js';
import { strictestRating } from '../domain/maturity.js';
import { HttpJsonClient } from './http-client.js';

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
}

export interface TmdbMovie extends TmdbCommon {
  title: string;
  original_title: string;
  release_date?: string | null;
  runtime?: number | null;
  release_dates?: {
    results?: { iso_3166_1: string; release_dates: { certification?: string }[] }[];
  };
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
          append_to_response: 'credits,release_dates,external_ids,watch/providers,translations',
        }),
      );
      return movie.adult ? null : this.mapMovie(movie);
    }
    const series = await this.http.get<TmdbSeries>(
      this.url(`/tv/${id}`, {
        language,
        append_to_response: 'credits,content_ratings,external_ids,watch/providers,translations',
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

  // ---------- Mapeamento para o formato interno ----------

  mapMovie(movie: TmdbMovie): ImportedTitle {
    const certifications = (movie.release_dates?.results ?? [])
      .filter((r) => r.iso_3166_1 === this.options.region)
      .flatMap((r) => r.release_dates.map((d) => d.certification));
    return {
      ...this.mapCommon(movie, 'movie', movie.title, movie.original_title),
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

    const region = item['watch/providers']?.results?.[this.options.region];
    const offers: ImportedTitle['offers'] = [];
    if (region?.link?.startsWith('https://')) {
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
    }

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
    };
  }
}
