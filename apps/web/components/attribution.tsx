import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { LegalLinks } from './legal-links';

const link = (href: string) => (chunks: ReactNode) => (
  <a className="underline hover:text-fg" href={href} target="_blank" rel="noreferrer">
    {chunks}
  </a>
);

/** Créditos exigidos pelas fontes de dados (termos de uso do TMDB e da JustWatch). */
export function Attribution() {
  const t = useTranslations('attribution');
  return (
    <footer className="mx-auto mt-16 max-w-6xl border-t border-border px-6 py-8 text-xs text-muted">
      <p>
        {t.rich('sources', {
          tmdb: link('https://www.themoviedb.org/'),
          justwatch: link('https://www.justwatch.com/'),
          wikidata: link('https://www.wikidata.org/'),
          archive: link('https://archive.org/'),
        })}
      </p>
      <p className="mt-2">{t('notHosted')}</p>
      <div className="mt-4">
        <LegalLinks />
      </div>
    </footer>
  );
}
