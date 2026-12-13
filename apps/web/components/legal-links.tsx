import { useTranslations } from 'next-intl';
import Link from 'next/link';
import type { ReactNode } from 'react';

/** Links das políticas, presentes no rodapé de todas as páginas. */
export function LegalLinks() {
  const t = useTranslations('legal');
  const links = [
    ['/termos', t('terms')],
    ['/privacidade', t('privacy')],
    ['/cookies', t('cookies')],
    ['/retirada', t('takedown')],
  ] as const;
  return (
    <nav aria-label={t('privacy')} className="flex flex-wrap justify-center gap-x-4 gap-y-1">
      {links.map(([href, label]) => (
        <Link key={href} href={href} className="hover:text-fg hover:underline">
          {label}
        </Link>
      ))}
    </nav>
  );
}

export function LegalFooter({ children }: { children?: ReactNode }) {
  return (
    <footer className="space-y-2 px-6 pb-6 pt-4 text-center text-xs text-muted">
      {children}
      <LegalLinks />
    </footer>
  );
}
