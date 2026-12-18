/** Rótulos do catálogo ampliado no painel (que é só em português). */

export const FORMAT_LABELS: Record<string, string> = {
  tv: 'Série de TV',
  tv_short: 'Série curta',
  ova: 'OVA',
  ona: 'ONA (lançado na internet)',
  special: 'Especial',
  movie: 'Filme',
  short: 'Curta-metragem',
};

/** Formatos aceitos por tipo de título (mesma regra do banco, ADR 0035). */
export const FORMATS_BY_KIND: Record<string, string[]> = {
  series: ['tv', 'tv_short', 'ova', 'ona', 'special'],
  movie: ['movie', 'short', 'ova', 'ona', 'special'],
};

/** "O outro título é … deste." */
export const RELATION_LABELS: Record<string, string> = {
  sequel: 'Continuação',
  prequel: 'Prequela',
  spin_off: 'Derivado',
  parent_story: 'História principal',
  side_story: 'História paralela',
  summary: 'Resumo',
  full_story: 'Obra completa',
  alternative_version: 'Versão alternativa',
};

export const TAG_KIND_LABELS: Record<string, string> = {
  theme: 'Tema',
  demographic: 'Demografia',
  editorial: 'Editorial',
};

// ---------- Animes (AniList, ADR 0037) ----------

export const ANILIST_FORMAT_LABELS: Record<string, string> = {
  TV: 'Série de TV',
  TV_SHORT: 'Série curta',
  MOVIE: 'Filme',
  SPECIAL: 'Especial',
  OVA: 'OVA',
  ONA: 'ONA',
  MUSIC: 'Videoclipe',
};

export const ANIME_SEASON_LABELS: Record<string, string> = {
  winter: 'Inverno',
  spring: 'Primavera',
  summer: 'Verão',
  fall: 'Outono',
};

export const LINK_STATUS_LABELS = {
  linked: { tone: 'success', label: 'Ligado' },
  review: { tone: 'warning', label: 'Em revisão' },
  unmatched: { tone: 'error', label: 'Sem correspondência' },
  pending: { tone: 'info', label: 'Aguardando verificação' },
} as const;

export const LINK_METHOD_LABELS: Record<string, string> = {
  admin: 'Confirmada no painel',
  wikidata: 'Pelo Wikidata',
  search: 'Pela busca',
  sequel: 'Continuação da obra principal',
};

/** O que a obra relacionada é da obra ligada, como o AniList informa. */
export const ANILIST_RELATION_LABELS: Record<string, string> = {
  SEQUEL: 'Continuação',
  PREQUEL: 'Prequela',
  SIDE_STORY: 'História paralela',
  PARENT: 'História principal',
  SPIN_OFF: 'Derivado',
  SUMMARY: 'Resumo',
  ALTERNATIVE: 'Versão alternativa',
  COMPILATION: 'Compilação',
};

export function animeSeasonLabel(
  season: string | null | undefined,
  year: number | null | undefined,
) {
  return season && year ? `${ANIME_SEASON_LABELS[season] ?? season} de ${year}` : null;
}

/** Tipos de oferta de "onde assistir". */
export const OFFER_TYPE_LABELS: Record<string, string> = {
  flatrate: 'Assinatura',
  free: 'Grátis',
  ads: 'Com anúncios',
  rent: 'Aluguel',
  buy: 'Compra',
};

/** Estado de uma oferta (ADR 0038). */
export const OFFER_STATE_LABELS = {
  available: { tone: 'success', label: 'Disponível' },
  unconfirmed: { tone: 'warning', label: 'Não confirmada' },
  unavailable: { tone: 'error', label: 'Indisponível' },
} as const;
