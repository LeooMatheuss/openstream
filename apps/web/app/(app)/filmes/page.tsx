'use client';

import { Spinner } from '@openstream/ui';
import { useTranslations } from 'next-intl';
import { Suspense } from 'react';
import { CatalogBrowser } from '@/components/catalog-browser';

/** Filmes (sem animes), com os filtros de navegação. */
export default function Page() {
  return (
    <Suspense fallback={<Spinner />}>
      <Content />
    </Suspense>
  );
}

function Content() {
  const t = useTranslations('browse');
  return (
    <CatalogBrowser
      title={t('pages.movies.title')}
      intro={t('pages.movies.intro')}
      preset={{ kind: 'movie', isAnime: false }}
      show={{ genre: true }}
    />
  );
}
