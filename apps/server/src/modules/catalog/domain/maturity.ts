/**
 * Converte a classificação indicativa brasileira informada pelas fontes (ex.: TMDB "14", "L", "AL")
 * para os ids da tabela `maturity_ratings`. Valores desconhecidos retornam `null`: o título fica
 * sem classificação e não aparece para perfis com limite.
 */
const BR_RATINGS: Record<string, string> = {
  L: 'BR-L',
  AL: 'BR-L',
  LIVRE: 'BR-L',
  '10': 'BR-10',
  A10: 'BR-10',
  '12': 'BR-12',
  A12: 'BR-12',
  '14': 'BR-14',
  A14: 'BR-14',
  '16': 'BR-16',
  A16: 'BR-16',
  '18': 'BR-18',
  A18: 'BR-18',
};

export function mapBrRating(value: string | null | undefined): string | null {
  if (!value) return null;
  return BR_RATINGS[value.trim().toUpperCase()] ?? null;
}

/** Quando há várias certificações (ex.: lançamentos diferentes), vale a mais restritiva. */
export function strictestRating(values: (string | null | undefined)[]): string | null {
  const order = ['BR-L', 'BR-10', 'BR-12', 'BR-14', 'BR-16', 'BR-18'];
  let best: string | null = null;
  for (const value of values) {
    const id = mapBrRating(value);
    if (id && (best === null || order.indexOf(id) > order.indexOf(best))) best = id;
  }
  return best;
}
