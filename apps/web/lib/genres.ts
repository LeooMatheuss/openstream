'use client';

import { useTranslations } from 'next-intl';
import { useCallback } from 'react';

/**
 * Nome do gênero no idioma da interface. Os gêneros vêm do TMDB em pt-BR, com os ids do TMDB:
 * as traduções ficam nas mensagens (`genres.<id>`); sem tradução, vale o nome do banco.
 */
export function useGenreName() {
  const t = useTranslations('genres');
  return useCallback(
    (id: number, fallback: string) => (t.has(String(id)) ? t(String(id)) : fallback),
    [t],
  );
}
