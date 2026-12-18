'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Spinner } from '@openstream/ui';
import { useTranslations } from 'next-intl';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { TitleCard } from '@/components/title-card';
import { api } from '@/lib/api';
import { useCatalog } from '@/lib/use-catalog';

type Order = Schemas['FranchiseDto']['order'];
const ORDERS: Order[] = ['release', 'chronological', 'recommended'];

/** Franquia nas três ordens: lançamento, cronológica (história) e recomendada pela curadoria. */
export default function FranchisePage() {
  const t = useTranslations('franchise');
  const { id } = useParams<{ id: string }>();
  const [order, setOrder] = useState<Order>('release');
  const franchise = useCatalog(
    () => unwrap(api.GET('/v1/franchises/{id}', { params: { path: { id }, query: { order } } })),
    [id, order],
  );

  if (franchise.status === 'error') {
    return <Alert tone="error">{franchise.notFound ? t('notFound') : franchise.message}</Alert>;
  }
  const f = franchise.status === 'ready' ? franchise.data : null;
  if (!f) return <Spinner />;

  return (
    <div className="space-y-8">
      <header className="relative overflow-hidden rounded-card border border-border p-6 sm:p-10">
        {f.backdropUrl && (
          <img
            src={f.backdropUrl}
            alt=""
            className="absolute inset-0 h-full w-full object-cover opacity-25"
          />
        )}
        <div className="relative space-y-3">
          <p className="text-sm text-muted">{t('label')}</p>
          <h1 className="text-3xl font-bold sm:text-4xl">{f.name}</h1>
          {f.overview && <p className="max-w-3xl leading-relaxed">{f.overview}</p>}
        </div>
      </header>

      <section aria-labelledby="ordem" className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <h2 id="ordem" className="text-lg font-semibold">
            {t('watchOrder')}
          </h2>
          <div className="inline-flex gap-1" role="group" aria-label={t('watchOrder')}>
            {ORDERS.filter((o) => o !== 'recommended' || f.hasRecommendedOrder).map((o) => (
              <button
                key={o}
                type="button"
                aria-pressed={order === o}
                onClick={() => setOrder(o)}
                className="rounded-lg border border-border bg-surface px-3 py-1.5 text-sm hover:border-muted aria-pressed:border-accent aria-pressed:text-accent-hover"
              >
                {t(`orders.${o}`)}
              </button>
            ))}
          </div>
        </div>
        <p className="text-sm text-muted">{t(`hints.${order}`)}</p>
        {franchise.status === 'loading' ? (
          <Spinner />
        ) : (
          <ol className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {f.items.map((item) => (
              <li key={item.id} className="space-y-1">
                <span className="block text-sm font-semibold text-accent-hover">
                  {t('position', { n: item.position })}
                </span>
                <TitleCard item={item} extra={item.note} />
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
