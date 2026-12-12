/**
 * Normalização de títulos para deduplicação e correspondência entre fontes:
 * minúsculas, sem acentos, sem pontuação, sem artigos iniciais comuns e sem anos entre parênteses.
 */
const LEADING_ARTICLES = /^(the|a|an|o|os|as|um|uma|el|la|los|las|le|les|der|die|das)\s+/;

export function normalizeTitle(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[([]\s*(19|20)\d{2}\s*[)\]]/g, ' ')
    .replace(/[._]+/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(LEADING_ARTICLES, '');
}

/**
 * Remove ruídos comuns em títulos de acervos (ex.: "Nosferatu_DVD_quality", "Night Of The Living
 * Dead (1080p)"). Usado antes de buscar correspondências em outras fontes.
 */
export function cleanArchiveTitle(value: string): string {
  return value
    .replace(/[._]+/g, ' ')
    .replace(
      /\b(1080p|720p|480p|hd|dvd quality|dvd|raw|ws|restored|remastered|full movie)\b/gi,
      ' ',
    )
    .replace(/\s+/g, ' ')
    .trim();
}

function bigrams(value: string): Map<string, number> {
  const text = ` ${value} `;
  const grams = new Map<string, number>();
  for (let i = 0; i < text.length - 1; i++) {
    const gram = text.slice(i, i + 2);
    grams.set(gram, (grams.get(gram) ?? 0) + 1);
  }
  return grams;
}

/** Similaridade de Sørensen–Dice sobre bigramas dos títulos normalizados (0 a 1). */
export function titleSimilarity(a: string, b: string): number {
  const x = normalizeTitle(a);
  const y = normalizeTitle(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const gx = bigrams(x);
  const gy = bigrams(y);
  let overlap = 0;
  let total = 0;
  for (const [gram, count] of gx) {
    overlap += Math.min(count, gy.get(gram) ?? 0);
    total += count;
  }
  for (const count of gy.values()) total += count;
  return (2 * overlap) / total;
}

/**
 * Confiança de que dois registros são a mesma obra. O ano pesa muito: refilmagens têm o mesmo título.
 * Sem ano em um dos lados, a confiança fica limitada a 0,85 (vai para revisão humana).
 */
export function matchScore(
  a: { title: string; year: number | null },
  b: { title: string; year: number | null },
): number {
  const similarity = titleSimilarity(a.title, b.title);
  if (a.year === null || b.year === null) return Math.min(similarity, 0.85);
  const diff = Math.abs(a.year - b.year);
  if (diff === 0) return similarity;
  if (diff === 1) return similarity * 0.9;
  return similarity * 0.4;
}

/** Correspondência automática só com confiança alta; entre os limites, revisão humana. */
export const AUTO_MATCH_THRESHOLD = 0.9;
export const REVIEW_THRESHOLD = 0.5;

export function yearOf(date: string | null | undefined): number | null {
  const match = date?.match(/^(\d{4})/);
  return match ? Number(match[1]) : null;
}
