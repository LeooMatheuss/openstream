'use client';

import { unwrap } from '@openstream/api-client';
import { Spinner } from '@openstream/ui';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Suspense } from 'react';
import { CatalogBrowser } from '@/components/catalog-browser';
import { api } from '@/lib/api';
import { useGenreName } from '@/lib/genres';
import { useCatalog } from '@/lib/use-catalog';

/** Títulos de um gênero, com os filtros de navegação. */
export default function GenrePage() {
  return (
    <Suspense fallback={<Spinner />}>
      <Content />
    </Suspense>
  );
}

function Content() {
  const t = useTranslations('browse');
  const { id } = useParams<{ id: string }>();
  const genreId = /^\d{1,9}$/.test(id) ? Number(id) : null;
  const genreName = useGenreName();
  const genres = useCatalog(() => unwrap(api.GET('/v1/genres')), []);
  if (genreId === null) return <p className="text-muted">{t('pages.genres.empty')}</p>;
  const genre = genres.status === 'ready' ? genres.data.find((g) => g.id === genreId) : undefined;
  return (
    <CatalogBrowser
      title={genre ? genreName(genre.id, genre.name) : t('pages.genres.title')}
      intro={
        <Link href="/generos" className="underline">
          {t('pages.genres.all')}
        </Link>
      }
      preset={{ genreId }}
      show={{ kind: true }}
    />
  );
}
