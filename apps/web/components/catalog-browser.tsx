'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Button, Spinner } from '@openstream/ui';
import { useTranslations } from 'next-intl';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { BrowseFilterBar, type FilterOptions } from '@/components/browse-filters';
import { TitleGrid } from '@/components/title-card';
import { api } from '@/lib/api';
import {
  browseParams,
  readBrowseFilters,
  searchQuery,
  type BrowseFilters,
  type SearchQuery,
} from '@/lib/browse';
import { useCatalog } from '@/lib/use-catalog';

const PAGE_SIZE = 30;

/**
 * Página de navegação (Filmes, Séries, Animes, Documentários, gênero): uma parte fixa da consulta
 * (`preset`) e os filtros escolhidos, guardados na URL.
 */
export function CatalogBrowser({
  title,
  intro,
  preset,
  show,
}: {
  title: string;
  intro?: ReactNode;
  preset: SearchQuery;
  show?: FilterOptions;
}) {
  const t = useTranslations('browse');
  const ts = useTranslations('search');
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const applied = readBrowseFilters(params);
  const key = params.toString();
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<Schemas['TitleCardDto'][]>([]);
  const [facets, setFacets] = useState<Schemas['SearchFacetsDto'] | undefined>(undefined);

  useEffect(() => {
    setPage(1);
    setItems([]);
  }, [key]);

  const result = useCatalog(async () => {
    const data = await unwrap(
      api.GET('/v1/search', {
        params: {
          query: {
            ...searchQuery(applied),
            ...preset,
            ...(page === 1 ? { facets: true } : {}),
            page,
            pageSize: PAGE_SIZE,
          },
        },
      }),
    );
    if (data.facets) setFacets(data.facets);
    setItems((current) => (page === 1 ? data.items : [...current, ...data.items]));
    return data;
  }, [key, page, JSON.stringify(preset)]);

  function update(next: Partial<BrowseFilters>) {
    const query = browseParams({ ...applied, ...next });
    router.replace(`${pathname}${query.size ? `?${query}` : ''}`);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{title}</h1>
        {intro && <div className="mt-1 max-w-3xl text-sm text-muted">{intro}</div>}
      </div>
      <BrowseFilterBar
        value={applied}
        onChange={update}
        {...(show ? { show } : {})}
        facets={facets}
        defaultSortLabel={t('sorts.popularity')}
      />
      {result.status === 'error' && <Alert tone="error">{result.message}</Alert>}
      {result.status === 'ready' && (
        <p className="text-sm text-muted" aria-live="polite">
          {result.data.total === 0 ? ts('none') : ts('count', { count: result.data.total })}
        </p>
      )}
      {items.length > 0 && <TitleGrid items={items} />}
      {result.status === 'loading' && <Spinner />}
      {result.status === 'ready' && page < result.data.totalPages && (
        <div className="flex justify-center">
          <Button variant="secondary" onClick={() => setPage((p) => p + 1)}>
            {ts('loadMore')}
          </Button>
        </div>
      )}
    </div>
  );
}
