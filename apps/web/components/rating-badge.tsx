import { cx } from '@openstream/ui';

/** Cores oficiais da classificação indicativa brasileira (ClassInd). */
const STYLES: Record<string, string> = {
  'BR-L': 'bg-[#0c9447] text-white',
  'BR-10': 'bg-[#0f7dc2] text-white',
  'BR-12': 'bg-[#f8c411] text-black',
  'BR-14': 'bg-[#e67824] text-black',
  'BR-16': 'bg-[#db2827] text-white',
  'BR-18': 'bg-black text-white ring-1 ring-white/40',
};

const LABELS: Record<string, string> = {
  'BR-L': 'Livre para todos os públicos',
  'BR-10': 'Não recomendado para menores de 10 anos',
  'BR-12': 'Não recomendado para menores de 12 anos',
  'BR-14': 'Não recomendado para menores de 14 anos',
  'BR-16': 'Não recomendado para menores de 16 anos',
  'BR-18': 'Não recomendado para menores de 18 anos',
};

export function RatingBadge({
  id,
  className,
}: {
  id: string | null | undefined;
  className?: string;
}) {
  if (!id || !STYLES[id]) return null;
  const code = id.replace('BR-', '');
  return (
    <span
      title={LABELS[id]}
      aria-label={`Classificação: ${LABELS[id]}`}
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
