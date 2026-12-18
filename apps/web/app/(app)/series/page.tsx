'use client';

import { Spinner } from '@openstream/ui';
import { useTranslations } from 'next-intl';
import { Suspense } from 'react';
import { CatalogBrowser } from '@/components/catalog-browser';

/** Séries (sem animes), com os filtros de navegação. */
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
      title={t('pages.series.title')}
      intro={t('pages.series.intro')}
      preset={{ kind: 'series', isAnime: false }}
      show={{ genre: true }}
    />
  );
}
