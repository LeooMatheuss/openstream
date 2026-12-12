'use client';

import { unwrap } from '@openstream/api-client';
import { Alert, Spinner } from '@openstream/ui';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { TitleGrid } from '@/components/title-card';
import { api } from '@/lib/api';
import { useCatalog } from '@/lib/use-catalog';

export default function MyListPage() {
  const t = useTranslations('myList');
  const list = useCatalog(() => unwrap(api.GET('/v1/me/list')), []);

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold">{t('title')}</h1>
      {list.status === 'loading' && <Spinner />}
      {list.status === 'error' && <Alert tone="error">{list.message}</Alert>}
      {list.status === 'ready' &&
        (list.data.length === 0 ? (
          <p className="text-muted">
            {t.rich('empty', {
              search: (chunks) => (
                <Link href="/buscar" className="text-accent-hover underline">
                  {chunks}
                </Link>
              ),
            })}
          </p>
        ) : (
          <TitleGrid items={list.data} />
        ))}
    </div>
  );
}
