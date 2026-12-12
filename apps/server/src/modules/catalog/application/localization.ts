/**
 * Escolhe a tradução mais adequada: o idioma do perfil, depois o mesmo idioma de outra região,
 * depois português do Brasil e inglês. Sem nenhuma, o chamador usa o título original.
 */
export function pickLocalization<T extends { locale: string; overview?: string | null }>(
  localizations: T[],
  preferred: string,
): T | undefined {
  const language = preferred.split('-')[0];
  const rank = (l: T) =>
    l.locale === preferred
      ? 0
      : l.locale.split('-')[0] === language
        ? 1
        : l.locale === 'pt-BR'
          ? 2
          : l.locale === 'en-US'
            ? 3
            : 4;
  return [...localizations].sort((a, b) => rank(a) - rank(b))[0];
}

/** Sinopse: a da tradução escolhida ou, se vazia, a primeira disponível em outro idioma. */
export function pickOverview<T extends { locale: string; overview: string | null }>(
  localizations: T[],
  preferred: string,
): string | null {
  const main = pickLocalization(localizations, preferred);
  if (main?.overview) return main.overview;
  return (
    pickLocalization(
      localizations.filter((l) => l.overview),
      preferred,
    )?.overview ?? null
  );
}
