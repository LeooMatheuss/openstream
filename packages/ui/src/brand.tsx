import { cx } from './cx';

/** Marca do Open Stream: símbolo de reprodução dentro de um anel aberto. */
export function Logo({ className, subtitle }: { className?: string; subtitle?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-2 font-bold tracking-tight', className)}>
      <svg viewBox="0 0 32 32" aria-hidden className="size-7">
        <path
          d="M16 3a13 13 0 1 0 12.4 9"
          fill="none"
          stroke="var(--color-accent)"
          strokeWidth="3.5"
          strokeLinecap="round"
        />
        <path d="M13 10.5v11l9-5.5z" fill="var(--color-fg)" />
      </svg>
      <span>
        Open<span className="text-accent">Stream</span>
        {subtitle && <span className="ml-2 text-sm font-medium text-muted">{subtitle}</span>}
      </span>
    </span>
  );
}

export const AVATARS = Array.from(
  { length: 8 },
  (_, i) => `avatar-${String(i + 1).padStart(2, '0')}`,
);

const GRADIENTS = [
  'from-violet-500 to-indigo-600',
  'from-emerald-400 to-teal-600',
  'from-amber-400 to-orange-600',
  'from-sky-400 to-blue-600',
  'from-rose-400 to-pink-600',
  'from-lime-400 to-green-600',
  'from-fuchsia-500 to-purple-700',
  'from-cyan-400 to-slate-600',
];

/** Avatar gerado (gradiente + inicial): sem imagens de terceiros. */
export function Avatar({
  avatar,
  name,
  size = 'md',
}: {
  avatar: string;
  name: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const index = Math.max(0, AVATARS.indexOf(avatar));
  return (
    <span
      aria-hidden
      className={cx(
        'inline-flex items-center justify-center rounded-xl bg-gradient-to-br font-bold text-white',
        GRADIENTS[index],
        size === 'sm' && 'size-8 text-sm',
        size === 'md' && 'size-12 text-lg',
        size === 'lg' && 'size-28 text-4xl',
      )}
    >
      {name.trim().charAt(0).toUpperCase() || '?'}
    </span>
  );
}
