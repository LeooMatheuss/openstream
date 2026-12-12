/** `fetch` usado para baixar do Internet Archive. Substituído nos testes por respostas gravadas. */
export const MEDIA_FETCH = Symbol('MEDIA_FETCH');
export type FetchLike = typeof globalThis.fetch;

/** Tamanho das partes do envio em partes (S3 exige ao menos 5 MiB, exceto a última). */
export const PART_SIZE = 16 * 1024 * 1024;
