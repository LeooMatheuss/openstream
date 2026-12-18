import type {
  AnilistFormat,
  AnimeSeason,
  AnilistRelation,
  TitleFormat,
  TitleKind,
} from '../../../platform/database/schema.js';
import { AUTO_MATCH_THRESHOLD, matchScore, normalizeTitle } from './normalize.js';
import type { Relation } from './relations.js';

/**
 * Regras de correspondência e conversão entre o catálogo e o AniList (ADR 0037). Funções puras,
 * testadas sem banco.
 */

/** Formatos do AniList compatíveis com a estrutura do título (série com temporadas ou filme). */
const COMPATIBLE: Record<TitleKind, AnilistFormat[]> = {
  series: ['TV', 'TV_SHORT', 'ONA', 'OVA', 'SPECIAL'],
  movie: ['MOVIE', 'SPECIAL', 'OVA', 'ONA'],
};
/** Formatos que costumam ser a "obra principal" de cada tipo. */
const PREFERRED: Record<TitleKind, AnilistFormat[]> = {
  series: ['TV', 'TV_SHORT', 'ONA'],
  movie: ['MOVIE'],
};
/** Formatos que formam as temporadas de uma série (seguidos pela cadeia de continuações). */
export const SEASON_FORMATS: AnilistFormat[] = ['TV', 'TV_SHORT', 'ONA'];

export const isCompatible = (kind: TitleKind, format: AnilistFormat) =>
  COMPATIBLE[kind].includes(format);
export const isPreferred = (kind: TitleKind, format: AnilistFormat) =>
  PREFERRED[kind].includes(format);

export interface CatalogSide {
  kind: TitleKind;
  /** Título original e traduções. */
  names: string[];
  year: number | null;
}

export interface AnilistSide {
  id: number;
  format: AnilistFormat;
  names: string[];
  year: number | null;
}

/**
 * Confiança de que a obra do AniList é o título do catálogo: a melhor nota entre todos os nomes
 * dos dois lados (com o ano). Formato incompatível com o tipo (filme × série de TV) corta a nota pela
 * metade; um formato secundário (OVA num filme, especial numa série) tira 10%.
 */
export function animeMatchScore(title: CatalogSide, media: AnilistSide): number {
  let best = 0;
  for (const a of title.names) {
    for (const b of media.names) {
      best = Math.max(
        best,
        matchScore({ title: a, year: title.year }, { title: b, year: media.year }),
      );
    }
  }
  if (!isCompatible(title.kind, media.format)) return best * 0.5;
  if (!isPreferred(title.kind, media.format)) return best * 0.9;
  return best;
}

export interface ScoredMedia {
  id: number;
  score: number;
}

/**
 * Melhor candidata. Duas obras diferentes quase empatadas (diferença menor que 0,05) tornam a
 * escolha ambígua: a nota fica abaixo do limite automático e vai para a revisão.
 */
export function bestMatch(candidates: ScoredMedia[]): ScoredMedia | null {
  const sorted = [...candidates].sort((a, b) => b.score - a.score);
  const [best, second] = sorted;
  if (!best) return null;
  if (second && second.id !== best.id && best.score - second.score < 0.05) {
    return { ...best, score: Math.min(best.score, AUTO_MATCH_THRESHOLD - 0.01) };
  }
  return best;
}

/**
 * Temporada do TMDB a que pertence uma obra do AniList, pela data de estreia: a última temporada
 * que estreou até 15 dias depois da obra (o TMDB e o AniList podem divergir em alguns dias).
 * Sem data, usa 1º de julho do ano. Obras anteriores à primeira temporada ficam na 1.
 */
export function seasonFor(
  start: { date: string | null; year: number | null },
  seasons: { number: number; airDate: string | null }[],
): number | null {
  const regular = seasons
    .filter((s) => s.number >= 1 && s.airDate)
    .sort((a, b) => a.number - b.number);
  if (!regular.length) return null;
  const when = start.date ?? (start.year ? `${start.year}-07-01` : null);
  if (!when) return null;
  const limit = new Date(Date.parse(when) + 15 * 86_400_000).toISOString().slice(0, 10);
  let chosen = regular[0]!.number;
  for (const s of regular) if (s.airDate! <= limit) chosen = s.number;
  return chosen;
}

/** Relação do AniList ("B é r de A") convertida para a do catálogo, com o mesmo sentido. */
const RELATION_MAP: Record<AnilistRelation, Relation> = {
  SEQUEL: 'sequel',
  PREQUEL: 'prequel',
  SIDE_STORY: 'side_story',
  PARENT: 'parent_story',
  SPIN_OFF: 'spin_off',
  SUMMARY: 'summary',
  // Compilação (episódios reeditados) é, para quem assiste, um resumo.
  COMPILATION: 'summary',
  ALTERNATIVE: 'alternative_version',
};
export const catalogRelation = (relation: AnilistRelation): Relation => RELATION_MAP[relation];

/** Formato do catálogo a partir do AniList, ou `null` quando não cabe no tipo do título. */
export function catalogFormat(
  kind: TitleKind,
  format: AnilistFormat,
  durationMinutes: number | null,
): TitleFormat | null {
  if (kind === 'movie') {
    if (format === 'MOVIE')
      return durationMinutes !== null && durationMinutes <= 40 ? 'short' : 'movie';
    if (format === 'OVA') return 'ova';
    if (format === 'ONA') return 'ona';
    if (format === 'SPECIAL') return 'special';
    return null;
  }
  const map: Partial<Record<AnilistFormat, TitleFormat>> = {
    TV: 'tv',
    TV_SHORT: 'tv_short',
    OVA: 'ova',
    ONA: 'ona',
    SPECIAL: 'special',
  };
  return map[format] ?? null;
}

/** Demografias do AniList que viram tags (nome em português e em inglês). */
export const DEMOGRAPHICS: Record<string, { slug: string; pt: string; en: string }> = {
  Shounen: { slug: 'shounen', pt: 'Shounen', en: 'Shounen' },
  Shoujo: { slug: 'shoujo', pt: 'Shoujo', en: 'Shoujo' },
  Seinen: { slug: 'seinen', pt: 'Seinen', en: 'Seinen' },
  Josei: { slug: 'josei', pt: 'Josei', en: 'Josei' },
  Kids: { slug: 'infantil', pt: 'Infantil', en: 'Kids' },
};

/** Até 50 nomes alternativos, sem repetir (comparando a forma normalizada) nem os já conhecidos. */
export function alternativeTitles(known: string[], candidates: string[]): string[] {
  const seen = new Set(known.map(normalizeTitle));
  const result: string[] = [];
  for (const name of candidates) {
    const key = normalizeTitle(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(name.slice(0, 300));
    if (result.length >= 50) break;
  }
  return result;
}

/** Temporada de anime de uma data: inverno (jan–mar), primavera, verão e outono (out–dez). */
export function currentAnimeSeason(date = new Date()): { season: AnimeSeason; year: number } {
  const seasons: AnimeSeason[] = ['winter', 'spring', 'summer', 'fall'];
  return { season: seasons[Math.floor(date.getUTCMonth() / 3)]!, year: date.getUTCFullYear() };
}

export function previousAnimeSeason(current: { season: AnimeSeason; year: number }) {
  const seasons: AnimeSeason[] = ['winter', 'spring', 'summer', 'fall'];
  const index = seasons.indexOf(current.season);
  return index === 0
    ? { season: 'fall' as const, year: current.year - 1 }
    : { season: seasons[index - 1]!, year: current.year };
}
