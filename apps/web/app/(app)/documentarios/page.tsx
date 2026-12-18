'use client';

import { Spinner } from '@openstream/ui';
import { useTranslations } from 'next-intl';
import { Suspense } from 'react';
import { CatalogBrowser } from '@/components/catalog-browser';

/** Gênero "Documentário" no TMDB (o mesmo id para filmes e séries). */
const DOCUMENTARY_GENRE_ID = 99;

/** Documentários (gênero 99 do TMDB, filmes e séries). */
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
      title={t('pages.documentaries.title')}
      intro={t('pages.documentaries.intro')}
      preset={{ genreId: DOCUMENTARY_GENRE_ID }}
      show={{ kind: true }}
    />
  );
}
