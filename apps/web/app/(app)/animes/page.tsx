'use client';

import { Spinner } from '@openstream/ui';
import { useTranslations } from 'next-intl';
import { Suspense } from 'react';
import { CatalogBrowser } from '@/components/catalog-browser';

/** Animes: séries, filmes, OVAs e especiais, com temporada de lançamento. */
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
      title={t('pages.animes.title')}
      intro={t('pages.animes.intro')}
      preset={{ isAnime: true }}
      show={{ kind: true, genre: true, format: true, animeSeason: true }}
    />
  );
}
