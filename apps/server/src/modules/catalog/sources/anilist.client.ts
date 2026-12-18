import type {
  AnilistFormat,
  AnilistRelation,
  AnilistStatus,
  AnimeSeason,
  CharacterRole,
  VoiceLanguage,
} from '../../../platform/database/schema.js';
import { ExternalApiError, HttpJsonClient } from './http-client.js';

/**
 * Cliente do AniList (GraphQL público, sem cadastro; uso não comercial — ADR 0037).
 *
 * O limite atual da API é de 30 requisições por minuto (cabeçalho `X-RateLimit-Limit`). O cliente
 * faz no máximo uma requisição a cada 2,1 s e, se ainda assim receber 429, espera o `Retry-After`.
 * Detalhes são pedidos em lotes (`id_in`) para gastar poucas requisições.
 */

/** Formatos de anime considerados (videoclipes — MUSIC —, mangás e romances ficam de fora). */
export const ANIME_FORMATS: AnilistFormat[] = ['TV', 'TV_SHORT', 'MOVIE', 'SPECIAL', 'OVA', 'ONA'];
/** Relações do AniList que guardamos (as outras — adaptação, fonte, personagem — não são obras de anime). */
export const KEPT_RELATIONS: AnilistRelation[] = [
  'SEQUEL',
  'PREQUEL',
  'SIDE_STORY',
  'PARENT',
  'SPIN_OFF',
  'SUMMARY',
  'ALTERNATIVE',
  'COMPILATION',
];
/** Tags de tema só a partir desta relevância (0–100, dada pelos usuários do AniList). */
export const MIN_TAG_RANK = 60;
/** Tags de tema por título, no máximo. */
export const MAX_THEME_TAGS = 8;
/** Personagens por obra (os principais primeiro). */
export const CHARACTERS_PER_MEDIA = 25;
/** Obras por requisição de detalhes (a consulta com personagens é pesada; a API limita a complexidade). */
export const DETAIL_BATCH = 10;

export interface AnilistPersonRef {
  id: number;
  name: string;
  nativeName: string | null;
}

export interface AnilistCharacter {
  name: string;
  nativeName: string | null;
  role: CharacterRole;
  voices: { language: VoiceLanguage; person: AnilistPersonRef }[];
}

export interface AnilistTag {
  name: string;
  category: string | null;
  rank: number;
}

export interface AnilistRelated {
  id: number;
  relation: AnilistRelation;
  format: AnilistFormat;
  title: string;
  year: number | null;
}

/** Obra do AniList já filtrada e convertida para o formato do catálogo. */
export interface AnilistMedia {
  id: number;
  malId: number | null;
  format: AnilistFormat;
  status: AnilistStatus | null;
  season: AnimeSeason | null;
  seasonYear: number | null;
  startDate: string | null;
  startYear: number | null;
  episodes: number | null;
  durationMinutes: number | null;
  titles: { romaji: string | null; english: string | null; native: string | null };
  synonyms: string[];
  isAdult: boolean;
  countryOfOrigin: string | null;
  studios: { id: number; name: string }[];
  /** Demografia (shounen, seinen…): tags da categoria "Demographic". */
  demographics: string[];
  /** Temas relevantes, sem spoilers nem conteúdo adulto, do mais relevante ao menos. */
  themes: AnilistTag[];
  related: AnilistRelated[];
  characters: AnilistCharacter[];
}

// ---------- Respostas da API ----------

interface FuzzyDate {
  year: number | null;
  month: number | null;
  day: number | null;
}

interface RawName {
  full: string | null;
  native: string | null;
}

interface RawMedia {
  id: number;
  idMal: number | null;
  type: 'ANIME' | 'MANGA' | null;
  format: string | null;
  status: string | null;
  season: string | null;
  seasonYear: number | null;
  startDate: FuzzyDate | null;
  episodes: number | null;
  duration: number | null;
  title: { romaji: string | null; english: string | null; native: string | null } | null;
  synonyms: string[] | null;
  isAdult: boolean | null;
  countryOfOrigin: string | null;
  studios?: {
    edges: { isMain: boolean; node: { id: number; name: string; isAnimationStudio: boolean } }[];
  } | null;
  tags?:
    | {
        name: string;
        category: string | null;
        rank: number | null;
        isGeneralSpoiler: boolean | null;
        isMediaSpoiler: boolean | null;
        isAdult: boolean | null;
      }[]
    | null;
  relations?: {
    edges: {
      relationType: string | null;
      node: {
        id: number;
        type: string | null;
        format: string | null;
        isAdult: boolean | null;
        title: { romaji: string | null; native: string | null } | null;
        startDate: FuzzyDate | null;
      };
    }[];
  } | null;
  characters?: {
    edges: {
      role: string | null;
      node: { id: number; name: RawName | null } | null;
      ja: { id: number; name: RawName | null }[] | null;
      pt: { id: number; name: RawName | null }[] | null;
    }[];
  } | null;
}

interface GraphqlResponse<T> {
  data?: T | null;
  errors?: { message: string; status?: number }[];
}

// Campos básicos (busca) e completos (detalhes). Os nomes das operações também identificam a
// consulta nos dados de teste (fixture-fetch).
const BASIC_FIELDS = `id idMal type format status season seasonYear episodes duration isAdult countryOfOrigin
  startDate { year month day }
  title { romaji english native }
  synonyms`;

export const SEARCH_QUERY = `query AnimeSearch($search: String!) {
  Page(page: 1, perPage: 8) {
    media(search: $search, type: ANIME, isAdult: false) { ${BASIC_FIELDS} }
  }
}`;

export const DETAILS_QUERY = `query AnimeByIds($ids: [Int], $malIds: [Int], $perPage: Int) {
  Page(page: 1, perPage: $perPage) {
    media(id_in: $ids, idMal_in: $malIds, type: ANIME) {
      ${BASIC_FIELDS}
      studios(isMain: true) { edges { isMain node { id name isAnimationStudio } } }
      tags { name category rank isGeneralSpoiler isMediaSpoiler isAdult }
      relations {
        edges {
          relationType(version: 2)
          node { id type format isAdult title { romaji native } startDate { year month day } }
        }
      }
      characters(sort: [ROLE, RELEVANCE, ID], perPage: ${CHARACTERS_PER_MEDIA}) {
        edges {
          role
          node { id name { full native } }
          ja: voiceActors(language: JAPANESE) { id name { full native } }
          pt: voiceActors(language: PORTUGUESE) { id name { full native } }
        }
      }
    }
  }
}`;

const SEASONS: Record<string, AnimeSeason> = {
  WINTER: 'winter',
  SPRING: 'spring',
  SUMMER: 'summer',
  FALL: 'fall',
};
const STATUSES: AnilistStatus[] = [
  'FINISHED',
  'RELEASING',
  'NOT_YET_RELEASED',
  'CANCELLED',
  'HIATUS',
];
const ROLES: Record<string, CharacterRole> = {
  MAIN: 'main',
  SUPPORTING: 'supporting',
  BACKGROUND: 'background',
};

const isFormat = (value: string | null | undefined): value is AnilistFormat =>
  !!value && (ANIME_FORMATS as string[]).includes(value);

const clean = (value: string | null | undefined, max = 500) => {
  const text = value?.trim();
  return text ? text.slice(0, max) : null;
};

/** Data completa (AAAA-MM-DD) só quando o AniList informa ano, mês e dia. */
export function fuzzyToDate(date: FuzzyDate | null | undefined): string | null {
  if (!date?.year || !date.month || !date.day) return null;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.year}-${pad(date.month)}-${pad(date.day)}`;
}

function person(raw: { id: number; name: RawName | null }): AnilistPersonRef | null {
  const name = clean(raw.name?.full, 300) ?? clean(raw.name?.native, 300);
  return name ? { id: raw.id, name, nativeName: clean(raw.name?.native, 300) } : null;
}

/** Converte uma obra da resposta do AniList. Devolve `null` para o que não é anime. */
export function mapAnilistMedia(raw: RawMedia): AnilistMedia | null {
  if (raw.type !== 'ANIME' || !isFormat(raw.format)) return null;
  const season = raw.season ? (SEASONS[raw.season] ?? null) : null;
  const seasonYear = season ? (raw.seasonYear ?? null) : null;

  const tags = (raw.tags ?? []).filter(
    (t) => !t.isAdult && !t.isGeneralSpoiler && !t.isMediaSpoiler,
  );
  const demographics = tags
    .filter((t) => t.category === 'Demographic')
    .map((t) => t.name)
    .slice(0, 2);
  const themes = tags
    .filter(
      (t) =>
        // Só temas e cenários (as outras categorias descrevem elenco, técnica ou conteúdo sexual).
        /^(Theme|Setting)-/.test(t.category ?? '') && (t.rank ?? 0) >= MIN_TAG_RANK,
    )
    .sort((a, b) => (b.rank ?? 0) - (a.rank ?? 0))
    .slice(0, MAX_THEME_TAGS)
    .map((t) => ({ name: t.name, category: t.category, rank: t.rank ?? 0 }));

  const related: AnilistRelated[] = [];
  for (const edge of raw.relations?.edges ?? []) {
    const node = edge.node;
    const relation = edge.relationType as AnilistRelation | null;
    if (!relation || !KEPT_RELATIONS.includes(relation)) continue;
    if (node.type !== 'ANIME' || node.isAdult || !isFormat(node.format)) continue;
    const title = clean(node.title?.romaji) ?? clean(node.title?.native);
    if (!title || node.id === raw.id) continue;
    related.push({
      id: node.id,
      relation,
      format: node.format,
      title,
      year: node.startDate?.year ?? null,
    });
  }

  const characters: AnilistCharacter[] = [];
  for (const edge of raw.characters?.edges ?? []) {
    const name = clean(edge.node?.name?.full, 300) ?? clean(edge.node?.name?.native, 300);
    if (!name) continue;
    const voices: AnilistCharacter['voices'] = [];
    for (const [language, list] of [
      ['ja', edge.ja],
      ['pt', edge.pt],
    ] as const) {
      // Um dublador por idioma: o primeiro que o AniList informa.
      const first = (list ?? []).map(person).find(Boolean);
      if (first) voices.push({ language, person: first });
    }
    characters.push({
      name,
      nativeName: clean(edge.node?.name?.native, 300),
      role: ROLES[edge.role ?? ''] ?? 'background',
      voices,
    });
  }

  return {
    id: raw.id,
    malId: raw.idMal ?? null,
    format: raw.format,
    status: STATUSES.includes(raw.status as AnilistStatus) ? (raw.status as AnilistStatus) : null,
    season: seasonYear ? season : null,
    seasonYear,
    startDate: fuzzyToDate(raw.startDate),
    startYear: raw.startDate?.year ?? raw.seasonYear ?? null,
    episodes: raw.episodes ?? null,
    durationMinutes: raw.duration ?? null,
    titles: {
      romaji: clean(raw.title?.romaji),
      english: clean(raw.title?.english),
      native: clean(raw.title?.native),
    },
    synonyms: (raw.synonyms ?? [])
      .map((s) => clean(s))
      .filter((s): s is string => !!s)
      .slice(0, 20),
    isAdult: raw.isAdult === true,
    countryOfOrigin: raw.countryOfOrigin ?? null,
    studios: (raw.studios?.edges ?? [])
      .filter((e) => e.isMain && e.node.isAnimationStudio)
      .map((e) => ({ id: e.node.id, name: e.node.name.slice(0, 300) })),
    demographics,
    themes,
    related,
    characters,
  };
}

/** Todos os nomes conhecidos da obra (para correspondência e busca). */
export function mediaNames(media: AnilistMedia): string[] {
  return [
    ...new Set(
      [media.titles.romaji, media.titles.english, media.titles.native, ...media.synonyms].filter(
        (n): n is string => !!n,
      ),
    ),
  ];
}

export class AnilistClient {
  private readonly http: HttpJsonClient;

  constructor(
    private readonly endpoint: string,
    userAgent: string,
    fetchImpl?: typeof fetch,
  ) {
    this.http = new HttpJsonClient({
      service: 'AniList',
      userAgent,
      // 30 requisições por minuto, com folga.
      minIntervalMs: 2100,
      timeoutMs: 30_000,
      retries: 2,
      maxRetryDelayMs: 65_000,
      ...(fetchImpl ? { fetch: fetchImpl } : {}),
    });
  }

  /** Busca por nome (só animes, sem conteúdo adulto). Devolve até 8 obras, sem detalhes. */
  async search(text: string): Promise<AnilistMedia[]> {
    const data = await this.query<{ Page: { media: RawMedia[] } }>(SEARCH_QUERY, {
      search: text.slice(0, 200),
    });
    return data.Page.media.map(mapAnilistMedia).filter((m): m is AnilistMedia => m !== null);
  }

  /** Detalhes das obras pelos ids do AniList ou do MyAnimeList (em lotes de 10). */
  async byIds(ids: { anilist?: number[]; mal?: number[] }): Promise<AnilistMedia[]> {
    const result: AnilistMedia[] = [];
    const batches: { ids?: number[]; malIds?: number[] }[] = [];
    for (let i = 0; i < (ids.anilist?.length ?? 0); i += DETAIL_BATCH) {
      batches.push({ ids: ids.anilist!.slice(i, i + DETAIL_BATCH) });
    }
    for (let i = 0; i < (ids.mal?.length ?? 0); i += DETAIL_BATCH) {
      batches.push({ malIds: ids.mal!.slice(i, i + DETAIL_BATCH) });
    }
    for (const batch of batches) {
      const data = await this.query<{ Page: { media: RawMedia[] } }>(DETAILS_QUERY, {
        ...batch,
        perPage: DETAIL_BATCH,
      });
      for (const raw of data.Page.media) {
        const media = mapAnilistMedia(raw);
        if (media) result.push(media);
      }
    }
    return result;
  }

  private async query<T>(query: string, variables: Record<string, unknown>): Promise<T> {
    const response = await this.http.post<GraphqlResponse<T>>(this.endpoint, {
      query,
      variables,
    });
    if (response.errors?.length || !response.data) {
      const status = response.errors?.[0]?.status ?? null;
      throw new ExternalApiError(
        'AniList',
        response.errors?.map((e) => e.message).join('; ') || 'resposta sem dados',
        status,
        status === 429 || (status !== null && status >= 500),
      );
    }
    return response.data;
  }
}
