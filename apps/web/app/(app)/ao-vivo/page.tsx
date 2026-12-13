'use client';

import { unwrap } from '@openstream/api-client';
import { Alert, Spinner, TextField } from '@openstream/ui';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  ChannelLogo,
  HealthDot,
  LIVE_CATEGORIES,
  NowPlaying,
  type LiveChannel,
} from '@/components/live-channel';
import { api } from '@/lib/api';
import { useCatalog } from '@/lib/use-catalog';

export default function LivePage() {
  const t = useTranslations('live');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string>('');
  useEffect(() => {
    const timer = setTimeout(() => setQuery(q.trim()), 300);
    return () => clearTimeout(timer);
  }, [q]);
  const list = useCatalog(
    () =>
      unwrap(
        api.GET('/v1/live/channels', {
          params: {
            query: {
              ...(query ? { q: query } : {}),
              ...(category ? { category: category as (typeof LIVE_CATEGORIES)[number] } : {}),
            },
          },
        }),
      ),
    [query, category],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">{t('title')}</h1>
          <p className="mt-1 text-sm text-muted">{t('subtitle')}</p>
        </div>
        <Link
          href="/ao-vivo/guia"
          className="text-sm font-semibold text-accent-hover hover:underline"
        >
          {t('guideLink')}
        </Link>
      </div>
      <div className="flex flex-wrap items-end gap-4">
        <div className="w-72">
          <TextField
            label={t('search')}
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
      </div>
      <div role="group" aria-label={t('categories')} className="flex flex-wrap gap-2">
        {['', ...LIVE_CATEGORIES].map((c) => (
          <button
            key={c || 'all'}
            type="button"
            aria-pressed={category === c}
            onClick={() => setCategory(c)}
            className="rounded-full border border-border px-3 py-1 text-sm text-muted hover:text-fg aria-[pressed=true]:border-accent aria-[pressed=true]:text-fg"
          >
            {c ? t(`category.${c}`) : t('allCategories')}
          </button>
        ))}
      </div>
      {list.status === 'loading' ? (
        <Spinner />
      ) : list.status === 'error' ? (
        <Alert tone="error">{list.message}</Alert>
      ) : list.data.length === 0 ? (
        <p className="py-10 text-center text-muted">
          {query || category ? t('noResults') : t('empty')}
        </p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {list.data.map((c) => (
            <ChannelCard key={c.id} channel={c} />
          ))}
        </ul>
      )}
    </div>
  );
}

function ChannelCard({ channel: c }: { channel: LiveChannel }) {
  const t = useTranslations('live');
  return (
    <li>
      <Link
        href={`/ao-vivo/${c.id}`}
        className="flex h-full gap-4 rounded-card border border-border bg-surface p-4 hover:border-muted"
      >
        <ChannelLogo channel={c} />
        <div className="min-w-0 flex-1 space-y-1">
          <p className="flex items-center gap-2 font-medium">
            <span className="truncate">{c.name}</span>
            {c.favorite && (
              <span className="text-accent-hover" aria-label={t('favorite')} title={t('favorite')}>
                ★
              </span>
            )}
          </p>
          <p className="flex flex-wrap items-center gap-2 text-xs text-muted">
            {t(`category.${c.category}`)} · <HealthDot health={c.health} />
          </p>
          <NowPlaying program={c.now} />
          {c.next && (
            <p className="truncate text-xs text-muted">
              {t('next')}: {c.next.title}
            </p>
          )}
        </div>
      </Link>
    </li>
  );
}
