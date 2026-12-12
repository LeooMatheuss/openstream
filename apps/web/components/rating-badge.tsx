import { cx } from '@openstream/ui';
import { useTranslations } from 'next-intl';

/** Cores oficiais da classificação indicativa brasileira (ClassInd). */
const STYLES: Record<string, string> = {
  'BR-L': 'bg-[#0c9447] text-white',
  'BR-10': 'bg-[#0f7dc2] text-white',
  'BR-12': 'bg-[#f8c411] text-black',
  'BR-14': 'bg-[#e67824] text-black',
  'BR-16': 'bg-[#db2827] text-white',
  'BR-18': 'bg-black text-white ring-1 ring-white/40',
};

export function RatingBadge({
  id,
  className,
}: {
  id: string | null | undefined;
  className?: string;
}) {
  const t = useTranslations('rating');
  if (!id || !STYLES[id]) return null;
  const code = id.replace('BR-', '');
  const label = code === 'L' ? t('free') : t('minAge', { age: code });
  return (
    <span
      title={label}
      aria-label={t('aria', { label })}
      className={cx(
        'inline-flex h-6 min-w-6 items-center justify-center rounded px-1 text-xs font-bold',
        STYLES[id],
        className,
      )}
    >
      {code}
    </span>
  );
}
