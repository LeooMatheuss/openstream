'use client';

import { type Schemas } from '@openstream/api-client';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useMemo } from 'react';

export type LiveChannel = Schemas['LiveChannelDto'];
export type Program = Schemas['ProgramDto'];

export const LIVE_CATEGORIES = [
  'news',
  'sports',
  'kids',
  'education',
  'culture',
  'music',
  'entertainment',
  'documentary',
  'religion',
  'government',
  'other',
] as const;

export function useTimeFormat() {
  const locale = useLocale();
  return useMemo(() => new Intl.DateTimeFormat(locale, { timeStyle: 'short' }), [locale]);
}

export function ChannelLogo({
  channel,
  size = 'md',
}: {
  channel: { name: string; logoUrl?: string | null };
  size?: 'sm' | 'md' | 'lg';
}) {
  const box =
    size === 'sm'
      ? 'h-10 w-10 text-sm'
      : size === 'lg'
        ? 'h-20 w-20 text-2xl'
        : 'h-14 w-14 text-lg';
  return channel.logoUrl ? (
    <img
      src={channel.logoUrl}
      alt=""
      className={`${box} shrink-0 rounded-lg bg-surface-2 object-contain p-1`}
    />
  ) : (
    <span
      aria-hidden
      className={`${box} flex shrink-0 items-center justify-center rounded-lg bg-surface-2 font-bold text-muted`}
    >
      {channel.name.slice(0, 2).toUpperCase()}
    </span>
  );
}

/** Quanto do programa atual já passou (0–100). */
export function programProgress(p: Program, now = Date.now()) {
  const start = new Date(p.startsAt).getTime();
  const end = new Date(p.endsAt).getTime();
  return Math.max(0, Math.min(100, ((now - start) / (end - start)) * 100));
}

export function NowPlaying({
  program,
  compact = false,
}: {
  program: Program | null | undefined;
  compact?: boolean;
}) {
  const t = useTranslations('live');
  const time = useTimeFormat();
  if (!program) return <p className="text-xs text-muted">{t('noGuide')}</p>;
  return (
    <div className="min-w-0">
      <p className={`truncate ${compact ? 'text-xs' : 'text-sm'}`}>
        <span className="text-muted">{t('now')}: </span>
        {program.title}
      </p>
      <div className="mt-1 flex items-center gap-2 text-xs text-muted">
        <span>{time.format(new Date(program.startsAt))}</span>
        <span className="h-1 flex-1 overflow-hidden rounded bg-surface-2">
          <span
            className="block h-full bg-accent"
            style={{ width: `${programProgress(program)}%` }}
          />
        </span>
        <span>{time.format(new Date(program.endsAt))}</span>
      </div>
    </div>
  );
}

export function HealthDot({ health }: { health: string }) {
  const t = useTranslations('live');
  const color =
    health === 'online' ? 'bg-success' : health === 'unstable' ? 'bg-warning' : 'bg-muted';
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted">
      <span aria-hidden className={`h-2 w-2 rounded-full ${color}`} />
      {t(`health.${health}`)}
    </span>
  );
}

/** Fileira "Ao vivo agora" da página inicial. */
export function LiveRow({ channels }: { channels: LiveChannel[] }) {
  const t = useTranslations('live');
  if (!channels.length) return null;
  return (
    <section aria-labelledby="ao-vivo-agora" className="space-y-3">
      <div className="flex items-baseline justify-between">
        <h2 id="ao-vivo-agora" className="text-lg font-semibold">
          {t('liveNow')}
        </h2>
        <Link href="/ao-vivo" className="text-sm text-muted hover:text-fg">
          {t('seeAll')}
        </Link>
      </div>
      <ul className="-mx-2 flex snap-x gap-4 overflow-x-auto px-2 pb-2">
        {channels.map((c) => (
          <li key={c.id} className="w-64 shrink-0 snap-start">
            <Link
              href={`/ao-vivo/${c.id}`}
              className="flex items-center gap-3 rounded-card border border-border bg-surface p-3 hover:border-muted"
            >
              <ChannelLogo channel={c} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{c.name}</p>
                <NowPlaying program={c.now} compact />
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
