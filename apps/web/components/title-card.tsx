import type { Schemas } from '@openstream/api-client';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { RatingBadge } from './rating-badge';

type Card = Schemas['TitleCardDto'];

export function Poster({
  url,
  title,
  className = '',
}: {
  url?: string | null;
  title: string;
  className?: string;
}) {
  return url ? (
    // Imagens servidas pelas fontes (TMDB / Internet Archive); não são copiadas para o projeto.
    <img
      src={url}
      alt=""
      loading="lazy"
      decoding="async"
      className={`aspect-[2/3] w-full rounded-card bg-surface-2 object-cover ${className}`}
    />
  ) : (
    <div
      aria-hidden
      className={`flex aspect-[2/3] w-full items-center justify-center rounded-card bg-gradient-to-br from-surface-2 to-surface p-3 text-center text-sm font-semibold text-muted ${className}`}
    >
      {title}
    </div>
  );
}

export function TitleCard({
  item,
  extra,
  reason,
  onOpen,
}: {
  item: Card;
  extra?: string | null;
  /** Por que foi recomendado (fileiras personalizadas). */
  reason?: string | null;
  onOpen?: () => void;
}) {
  const t = useTranslations('titleCard');
  return (
    <Link
      href={`/titulo/${item.id}`}
      onClick={onOpen}
      className="group flex flex-col gap-2 rounded-card outline-offset-4"
      aria-label={`${item.title}${item.year ? ` (${item.year})` : ''}`}
    >
      <div className="relative transition-transform group-hover:scale-[1.03]">
        <Poster url={item.posterUrl} title={item.title} />
        <div className="absolute left-2 top-2 flex gap-1">
          {item.free && (
            <span className="rounded bg-success px-1.5 py-0.5 text-[11px] font-bold text-black">
              {t('free')}
            </span>
          )}
        </div>
        <RatingBadge id={item.maturityRatingId} className="absolute bottom-2 right-2" />
      </div>
      <div className="min-w-0">
        <p className="truncate text-sm font-medium group-hover:text-fg">{item.title}</p>
        <p className="truncate text-xs text-muted">
          {[item.year, item.kind === 'series' ? t('series') : null, extra]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {reason && <p className="line-clamp-2 text-xs text-accent-hover">{reason}</p>}
      </div>
    </Link>
  );
}

export function TitleGrid({ items, onOpen }: { items: Card[]; onOpen?: (item: Card) => void }) {
  return (
    <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
      {items.map((item) => (
        <li key={item.id}>
          <TitleCard item={item} onOpen={onOpen ? () => onOpen(item) : undefined} />
        </li>
      ))}
    </ul>
  );
}

export function TitleRow({
  title,
  items,
  moreHref,
  reasons,
  onOpen,
}: {
  title: string;
  items: Card[];
  moreHref?: string;
  /** Motivo de cada título, pelo id. */
  reasons?: Map<string, string>;
  onOpen?: (item: Card) => void;
}) {
  const t = useTranslations('titleCard');
  const id = `fileira-${title.toLowerCase().replace(/\W+/g, '-')}`;
  return (
    <section aria-labelledby={id} className="space-y-3">
      <div className="flex items-baseline justify-between">
        <h2 id={id} className="text-lg font-semibold">
          {title}
        </h2>
        {moreHref && (
          <Link href={moreHref} className="text-sm text-muted hover:text-fg">
            {t('seeAll')}
          </Link>
        )}
      </div>
      <ul className="-mx-2 flex snap-x gap-4 overflow-x-auto px-2 pb-2">
        {items.map((item) => (
          <li key={item.id} className="w-36 shrink-0 snap-start sm:w-40">
            <TitleCard
              item={item}
              reason={reasons?.get(item.id)}
              onOpen={onOpen ? () => onOpen(item) : undefined}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
