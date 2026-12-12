'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Button, Spinner } from '@openstream/ui';
import { useTranslations } from 'next-intl';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useState, type FormEvent } from 'react';
import { TitleGrid } from '@/components/title-card';
import { api } from '@/lib/api';
import { useGenreName } from '@/lib/genres';
import { useCatalog } from '@/lib/use-catalog';

type Filters = {
  q: string;
  kind: '' | 'movie' | 'series';
  genreId: string;
  providerId: string;
  free: boolean;
};

const PAGE_SIZE = 24;

export default function SearchPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <Search />
    </Suspense>
  );
}

function readFilters(params: URLSearchParams): Filters {
  const kind = params.get('kind');
  return {
    q: params.get('q') ?? '',
    kind: kind === 'movie' || kind === 'series' ? kind : '',
    genreId: params.get('genreId') ?? '',
    providerId: params.get('providerId') ?? '',
    free: params.get('free') === 'true',
  };
}

function Search() {
  const t = useTranslations('search');
  const genreName = useGenreName();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const applied = readFilters(params);
  const [draft, setDraft] = useState(applied.q);
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<Schemas['TitleCardDto'][]>([]);
  const key = params.toString();

  useEffect(() => {
    setDraft(applied.q);
    setPage(1);
    setItems([]);
  }, [key]);

  const options = useCatalog(
    () => Promise.all([unwrap(api.GET('/v1/genres')), unwrap(api.GET('/v1/watch-providers'))]),
    [],
  );
  const result = useCatalog(async () => {
    const data = await unwrap(
      api.GET('/v1/search', {
        params: {
          query: {
            ...(applied.q ? { q: applied.q } : {}),
            ...(applied.kind ? { kind: applied.kind } : {}),
            ...(applied.genreId ? { genreId: Number(applied.genreId) } : {}),
            ...(applied.providerId ? { providerId: applied.providerId } : {}),
            ...(applied.free ? { free: true } : {}),
            page,
            pageSize: PAGE_SIZE,
          },
        },
      }),
    );
    setItems((current) => (page === 1 ? data.items : [...current, ...data.items]));
    return data;
  }, [key, page]);

  function update(next: Partial<Filters>) {
    const merged = { ...applied, ...next };
    const query = new URLSearchParams();
    if (merged.q) query.set('q', merged.q);
    if (merged.kind) query.set('kind', merged.kind);
    if (merged.genreId) query.set('genreId', merged.genreId);
    if (merged.providerId) query.set('providerId', merged.providerId);
    if (merged.free) query.set('free', 'true');
    router.replace(`${pathname}${query.size ? `?${query}` : ''}`);
  }

  const [recent, setRecent] = useState<Schemas['SearchHistoryEntryDto'][]>([]);
  const loadRecent = useCallback(() => {
    unwrap(api.GET('/v1/me/search-history'))
      .then(setRecent)
      .catch(() => setRecent([]));
  }, []);
  useEffect(loadRecent, [loadRecent]);

  function submit(event: FormEvent) {
    event.preventDefault();
    const q = draft.trim();
    update({ q });
    // Guarda a busca enviada (não cada tecla); falhar aqui não atrapalha a busca.
    if (q) void api.POST('/v1/me/search-history', { body: { query: q } }).then(loadRecent);
  }

  async function forget(id: string) {
    setRecent((list) => list.filter((r) => r.id !== id));
    await api.DELETE('/v1/me/search-history/{id}', { params: { path: { id } } });
  }

  async function forgetAll() {
    setRecent([]);
    await api.DELETE('/v1/me/search-history');
  }

  const select = 'rounded-lg border border-border bg-surface px-3 py-2 text-sm';
  const [genres, providers] = options.status === 'ready' ? options.data : [[], []];

  return (
    <div className="space-y-8">
      <h1 className="text-2xl font-bold">{t('title')}</h1>
      <form onSubmit={submit} role="search" className="flex gap-3">
        <label htmlFor="busca" className="sr-only">
          {t('placeholder')}
        </label>
        <input
          id="busca"
          type="search"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={t('placeholder')}
          maxLength={200}
          className="w-full rounded-lg border border-border bg-surface px-4 py-3"
        />
        <Button type="submit">{t('submit')}</Button>
      </form>

      {!applied.q && recent.length > 0 && (
        <section aria-labelledby="recentes" className="space-y-2">
          <div className="flex items-center gap-3">
            <h2 id="recentes" className="text-sm font-semibold text-muted">
              {t('recent')}
            </h2>
            <button
              type="button"
              onClick={forgetAll}
              className="text-xs text-muted hover:text-fg hover:underline"
            >
              {t('clearRecent')}
            </button>
          </div>
          <ul className="flex flex-wrap gap-2">
            {recent.map((r) => (
              <li
                key={r.id}
                className="flex items-center rounded-full border border-border bg-surface text-sm"
              >
                <button
                  type="button"
                  onClick={() => update({ q: r.query })}
                  className="py-1 pl-3 pr-1 hover:text-fg"
                >
                  {r.query}
                </button>
                <button
                  type="button"
                  onClick={() => forget(r.id)}
                  aria-label={t('forget', { query: r.query })}
                  className="px-2 py-1 text-muted hover:text-fg"
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <fieldset className="flex flex-wrap items-center gap-3">
        <legend className="sr-only">{t('filters')}</legend>
        <label className="sr-only" htmlFor="tipo">
          {t('kind')}
        </label>
        <select
          id="tipo"
          className={select}
          value={applied.kind}
          onChange={(e) => update({ kind: e.target.value as Filters['kind'] })}
        >
          <option value="">{t('allKinds')}</option>
          <option value="movie">{t('movies')}</option>
          <option value="series">{t('series')}</option>
        </select>
        <label className="sr-only" htmlFor="genero">
          {t('genre')}
        </label>
        <select
          id="genero"
          className={select}
          value={applied.genreId}
          onChange={(e) => update({ genreId: e.target.value })}
        >
          <option value="">{t('allGenres')}</option>
          {genres.map((g) => (
            <option key={g.id} value={String(g.id)}>
              {genreName(g.id, g.name)}
            </option>
          ))}
        </select>
        <label className="sr-only" htmlFor="servico">
          {t('provider')}
        </label>
        <select
          id="servico"
          className={select}
          value={applied.providerId}
          onChange={(e) => update({ providerId: e.target.value })}
        >
          <option value="">{t('allProviders')}</option>
          {providers.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={applied.free}
            onChange={(e) => update({ free: e.target.checked })}
          />
          {t('freeOnly')}
        </label>
      </fieldset>

      {result.status === 'error' && <Alert tone="error">{result.message}</Alert>}
      {result.status === 'ready' && (
        <p className="text-sm text-muted" aria-live="polite">
          {result.data.total === 0 ? t('none') : t('count', { count: result.data.total })}
        </p>
      )}
      {items.length > 0 && <TitleGrid items={items} />}
      {result.status === 'loading' && <Spinner />}
      {result.status === 'ready' && page < result.data.totalPages && (
        <div className="flex justify-center">
          <Button variant="secondary" onClick={() => setPage((p) => p + 1)}>
            {t('loadMore')}
          </Button>
        </div>
      )}
    </div>
  );
}
