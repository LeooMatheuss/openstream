/** Forma usada para não repetir a mesma busca com acentos, maiúsculas ou espaços diferentes. */
export function normalizeSearch(query: string): string {
  return query
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Texto exibido: espaços colapsados, até 200 caracteres. */
export function cleanSearch(query: string): string {
  return query.replace(/\s+/g, ' ').trim().slice(0, 200);
}
