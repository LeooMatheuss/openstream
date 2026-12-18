'use client';

import { unwrap } from '@openstream/api-client';
import { Alert, Spinner } from '@openstream/ui';
import { useTranslations } from 'next-intl';
import { useParams } from 'next/navigation';
import { TitleGrid } from '@/components/title-card';
import { api } from '@/lib/api';
import { useCatalog } from '@/lib/use-catalog';

/** Coleção do TMDB (saga de filmes), em ordem de lançamento. */
export default function CollectionPage() {
  const t = useTranslations('collection');
  const { id } = useParams<{ id: string }>();
  const collection = useCatalog(
    () => unwrap(api.GET('/v1/collections/{id}', { params: { path: { id } } })),
    [id],
  );

  if (collection.status === 'loading') return <Spinner />;
  if (collection.status === 'error') {
    return <Alert tone="error">{collection.notFound ? t('notFound') : collection.message}</Alert>;
  }
  const c = collection.data;
  return (
    <div className="space-y-8">
      <header className="relative overflow-hidden rounded-card border border-border p-6 sm:p-10">
        {c.backdropUrl && (
          <img
            src={c.backdropUrl}
            alt=""
            className="absolute inset-0 h-full w-full object-cover opacity-25"
          />
        )}
        <div className="relative space-y-3">
          <p className="text-sm text-muted">{t('label')}</p>
          <h1 className="text-3xl font-bold sm:text-4xl">{c.name}</h1>
          {c.overview && <p className="max-w-3xl leading-relaxed">{c.overview}</p>}
          <p className="text-sm text-muted">{t('count', { count: c.items.length })}</p>
        </div>
      </header>
      <section aria-labelledby="filmes" className="space-y-3">
        <h2 id="filmes" className="text-lg font-semibold">
          {t('releaseOrder')}
        </h2>
        <TitleGrid items={c.items} />
      </section>
    </div>
  );
}
