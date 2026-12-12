'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Button, Spinner } from '@openstream/ui';
import { useFormatter, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Poster } from '@/components/title-card';
import { api } from '@/lib/api';
import { useErrorMessage } from '@/lib/use-error-message';

type Page = Schemas['HistoryPageDto'];
const PAGE_SIZE = 30;

/** Histórico do perfil: o que foi assistido e quando. Apagar remove também do "Continuar assistindo". */
export default function HistoryPage() {
  const t = useTranslations('history');
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Page | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    unwrap(api.GET('/v1/me/history', { params: { query: { page, pageSize: PAGE_SIZE } } }))
      .then(setData)
      .catch((e) => setError(errorMessage(e)));
  }, [page, errorMessage]);
  useEffect(load, [load]);

  async function remove(entryId: string) {
    setError(null);
    try {
      await unwrap(api.DELETE('/v1/me/history/{entryId}', { params: { path: { entryId } } }));
      load();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  async function clear() {
    if (!window.confirm(t('confirmClear'))) return;
    setError(null);
    try {
      await unwrap(api.DELETE('/v1/me/history'));
      setPage(1);
      load();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">{t('title')}</h1>
        {data && data.total > 0 && (
          <Button variant="ghost" onClick={clear}>
            {t('clear')}
          </Button>
        )}
      </div>
      <p className="text-sm text-muted">{t('explain')}</p>
      {error && <Alert tone="error">{error}</Alert>}
      {!data && !error && <Spinner />}
      {data && data.total === 0 && <p className="text-muted">{t('empty')}</p>}
      {data && data.items.length > 0 && (
        <ul className="divide-y divide-border">
          {data.items.map((e) => (
            <li key={e.id} className="flex items-center gap-4 py-3">
              <Link href={`/titulo/${e.title.id}`} className="w-14 shrink-0">
                <Poster url={e.title.posterUrl} title={e.title.title} />
              </Link>
              <div className="min-w-0 flex-1">
                <Link href={`/titulo/${e.title.id}`} className="font-medium hover:underline">
                  {e.title.title}
                </Link>
                <p className="truncate text-xs text-muted">
                  {[
                    e.seasonNumber !== null && e.seasonNumber !== undefined
                      ? t('episodeLabel', {
                          season: e.seasonNumber,
                          episode: e.episodeNumber ?? 0,
                        }) + (e.episodeName ? ` · ${e.episodeName}` : '')
                      : null,
                    e.completed
                      ? t('completed')
                      : t('watched', { minutes: Math.floor(e.positionSeconds / 60) }),
                    format.dateTime(new Date(e.watchedAt), {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    }),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              <Button
                variant="ghost"
                onClick={() => remove(e.id)}
                aria-label={t('removeAria', { title: e.title.title })}
              >
                {t('remove')}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {data && totalPages > 1 && (
        <div className="flex items-center justify-center gap-3 text-sm">
          <Button variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            {t('previous')}
          </Button>
          <span>{t('pageOf', { page, total: totalPages })}</span>
          <Button
            variant="secondary"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => p + 1)}
          >
            {t('next')}
          </Button>
        </div>
      )}
    </div>
  );
}
