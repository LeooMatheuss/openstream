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
