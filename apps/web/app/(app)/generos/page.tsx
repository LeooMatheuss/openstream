'use client';

import { unwrap } from '@openstream/api-client';
import { Alert, Spinner } from '@openstream/ui';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { api } from '@/lib/api';
import { useGenreName } from '@/lib/genres';
import { useCatalog } from '@/lib/use-catalog';

/** Gêneros com títulos visíveis para o perfil ativo. */
export default function GenresPage() {
  const t = useTranslations('browse');
  const genreName = useGenreName();
  const genres = useCatalog(() => unwrap(api.GET('/v1/genres')), []);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">{t('pages.genres.title')}</h1>
      {genres.status === 'loading' && <Spinner />}
      {genres.status === 'error' && <Alert tone="error">{genres.message}</Alert>}
      {genres.status === 'ready' &&
        (genres.data.length === 0 ? (
          <p className="text-muted">{t('pages.genres.empty')}</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
            {genres.data.map((g) => (
              <li key={g.id}>
                <Link
                  href={`/generos/${g.id}`}
                  className="block rounded-card border border-border bg-surface px-4 py-3 font-medium hover:bg-surface-2"
                >
                  {genreName(g.id, g.name)}
                </Link>
              </li>
            ))}
          </ul>
        ))}
    </div>
  );
}
