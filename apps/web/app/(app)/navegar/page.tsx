'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Spinner } from '@openstream/ui';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useState } from 'react';
import { Poster, TitleRow } from '@/components/title-card';
import { api } from '@/lib/api';
import { rememberOrigin } from '@/lib/recommendations';
import { rowBrowseHref } from '@/lib/browse';
import { useGenreName } from '@/lib/genres';
import { useCatalog } from '@/lib/use-catalog';

type Row = Schemas['HomeRowDto'];
type Continue = Schemas['ContinueItemDto'];

/** Fileiras com nome fixo: o texto vem das mensagens, pela chave. */
const KNOWN_ROWS = [
  'my-list',
  'open-stream',
  'recommended',
  'new-for-you',
  'trending',
  'free',
  'new',
  'series',
  'top',
  'most_watched',
];

export default function HomePage() {
  const t = useTranslations('home');
  const tt = useTranslations('title');
  const tReason = useTranslations('home.reasons');
  const locale = useLocale();
  const genreName = useGenreName();
  const countryName = (code: string) => {
    try {
      return new Intl.DisplayNames([locale], { type: 'region' }).of(code) ?? code;
    } catch {
      return code;
    }
  };
  const home = useCatalog(() => unwrap(api.GET('/v1/catalog/home')), []);

  if (home.status === 'loading') return <Spinner />;
  if (home.status === 'error') return <Alert tone="error">{home.message}</Alert>;

  const { rows, continueWatching } = home.data;
  if (!rows.length && !continueWatching.length) {
    return (
      <div className="py-16 text-center">
        <h1 className="text-2xl font-bold">{t('emptyTitle')}</h1>
        <p className="mt-3 text-muted">{t('emptyText')}</p>
        <Link href="/perfis" className="mt-6 inline-block text-sm text-accent-hover underline">
          {t('switchProfile')}
        </Link>
      </div>
    );
  }

  const rowTitle = (row: Row) => {
    if (row.key === 'because-watched' && row.sourceTitle)
      return t('rows.becauseWatched', { title: row.sourceTitle });
    if (KNOWN_ROWS.includes(row.key)) return t(`rows.${row.key}`);
    if (row.key === 'anime_season' && row.sourceTitle) {
      const [year, season] = row.sourceTitle.split('-');
      return t('rows.animeSeason', { season: tt(`animeSeasons.${season}`), year: Number(year) });
    }
    if (row.key.startsWith('provider-') && row.sourceTitle)
      return t('rows.onProvider', { provider: row.sourceTitle });
    if (row.key.startsWith('country-') && row.sourceTitle)
      return t('rows.fromCountry', { country: countryName(row.sourceTitle) });
    if (row.key.startsWith('year-') && row.sourceTitle)
      return t('rows.releasedIn', { year: row.sourceTitle });
    if (row.genreId) return genreName(row.genreId, row.title);
    return row.title;
  };
  const rowReasons = (row: Row) =>
    row.reasons?.length
      ? new Map(row.reasons.map((r) => [r.titleId, tReason(r.kind, { name: r.name })]))
      : undefined;

  return (
    <div className="space-y-10">
      <h1 className="sr-only">{t('title')}</h1>
      {continueWatching.length > 0 && <ContinueRow items={continueWatching} />}
      {rows.map((row) => (
        <TitleRow
          key={row.key}
          title={rowTitle(row)}
          items={row.items}
          reasons={rowReasons(row)}
          onOpen={(item) => rememberOrigin(item.id, row.key)}
          moreHref={
            row.genreId
              ? `/generos/${row.genreId}`
              : row.key === 'series'
                ? '/series'
                : row.key === 'my-list'
                  ? '/minha-lista'
                  : rowBrowseHref(row.filter)
          }
        />
      ))}
    </div>
  );
}

/** "Continuar assistindo": abre o player direto, no ponto salvo ou no próximo episódio. */
function ContinueRow({ items: initial }: { items: Continue[] }) {
  const t = useTranslations('home');
  const [items, setItems] = useState(initial);

  async function dismiss(titleId: string) {
    setItems((list) => list.filter((i) => i.title.id !== titleId));
    await api.DELETE('/v1/me/continue-watching/{titleId}', { params: { path: { titleId } } });
  }

  if (!items.length) return null;
  return (
    <section aria-labelledby="continuar" className="space-y-3">
      <h2 id="continuar" className="text-lg font-semibold">
        {t('rows.continue')}
      </h2>
      <ul className="-mx-2 flex snap-x gap-4 overflow-x-auto px-2 pb-2">
        {items.map((item) => {
          const episode =
            item.seasonNumber !== null && item.seasonNumber !== undefined
              ? `?temporada=${item.seasonNumber}&episodio=${item.episodeNumber}`
              : '';
          const label =
            item.seasonNumber !== null && item.seasonNumber !== undefined
              ? t('episodeLabel', { season: item.seasonNumber, episode: item.episodeNumber ?? 0 })
              : null;
          const percent =
            item.durationSeconds && item.kind === 'resume'
              ? Math.min(100, Math.round((item.positionSeconds / item.durationSeconds) * 100))
              : 0;
          return (
            <li key={item.title.id} className="w-40 shrink-0 snap-start sm:w-48">
              <Link
                href={`/assistir/${item.title.id}${episode}`}
                onClick={() => rememberOrigin(item.title.id, 'continue')}
                className="group block rounded-card outline-offset-4"
                aria-label={t('continueAria', { title: item.title.title, detail: label ?? '' })}
              >
                <div className="relative transition-transform group-hover:scale-[1.03]">
                  <Poster url={item.title.posterUrl} title={item.title.title} />
                  <span className="absolute inset-0 flex items-center justify-center text-4xl text-white opacity-0 transition-opacity group-hover:opacity-100">
                    ▶
                  </span>
                  {item.kind === 'resume' && (
                    <span className="absolute inset-x-2 bottom-2 h-1 overflow-hidden rounded bg-white/30">
                      <span className="block h-full bg-accent" style={{ width: `${percent}%` }} />
                    </span>
                  )}
                </div>
                <p className="mt-2 truncate text-sm font-medium">{item.title.title}</p>
                <p className="truncate text-xs text-muted">
                  {item.kind === 'next'
                    ? t('nextEpisode', { label: label ?? '' })
                    : (label ?? t('resume'))}
                  {item.episodeName && ` · ${item.episodeName}`}
                </p>
              </Link>
              <button
                type="button"
                onClick={() => dismiss(item.title.id)}
                className="mt-1 text-xs text-muted hover:text-fg hover:underline"
              >
                {t('dismiss')}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
