/** Tarefas do AniList (ADR 0037). Num arquivo à parte para o importador do TMDB poder enfileirar. */
export const ANIME_JOBS = {
  /** Liga os animes ainda não verificados e atualiza os dados antigos (recorrente). */
  enrich: 'catalog.anilist.enrich',
  /** Liga ou atualiza um título (depois da importação de um anime). */
  title: 'catalog.anilist.title',
} as const;
