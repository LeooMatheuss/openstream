import { Logo } from '@openstream/ui';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { LegalFooter } from './legal-links';

export function AuthShell({
  title,
  description,
  children,
  footer,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const t = useTranslations('common');
  return (
    <div className="flex min-h-dvh flex-col bg-[radial-gradient(ellipse_at_top,_rgba(109,94,252,0.18),_transparent_60%)]">
      <header className="px-6 py-5">
        <Link href="/" aria-label={t('homeLink')}>
          <Logo className="text-xl" />
        </Link>
      </header>
      <main
        id="conteudo"
        className="flex flex-1 items-start justify-center px-4 pb-16 pt-6 sm:pt-12"
      >
        <div className="w-full max-w-md rounded-card border border-border bg-surface/90 p-8 shadow-2xl backdrop-blur">
          <h1 className="text-2xl font-bold">{title}</h1>
          {description && <p className="mt-2 text-sm text-muted">{description}</p>}
          <div className="mt-6">{children}</div>
          {footer && (
            <div className="mt-6 border-t border-border pt-5 text-sm text-muted">{footer}</div>
          )}
        </div>
      </main>
      <LegalFooter />
    </div>
  );
}
