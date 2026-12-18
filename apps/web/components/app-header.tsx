'use client';

import { Logo } from '@openstream/ui';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/api';
import { selectedProfile } from '@/lib/profile';

const LINKS = [
  { href: '/navegar', key: 'home' },
  { href: '/filmes', key: 'movies' },
  { href: '/series', key: 'series' },
  { href: '/animes', key: 'animes' },
  { href: '/documentarios', key: 'documentaries' },
  { href: '/generos', key: 'genres' },
  { href: '/buscar', key: 'search' },
  { href: '/minha-lista', key: 'myList' },
  { href: '/historico', key: 'history' },
  { href: '/perfis', key: 'profiles' },
  { href: '/conta', key: 'account' },
] as const;

export function AppHeader() {
  const t = useTranslations('nav');
  const pathname = usePathname();
  const [leaving, setLeaving] = useState(false);

  async function logout() {
    setLeaving(true);
    await api.POST('/v1/auth/logout').catch(() => undefined);
    selectedProfile.clear();
    window.location.assign('/entrar');
  }

  return (
    <header className="border-b border-border bg-bg/80 backdrop-blur">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-6 py-4">
        <Link href="/navegar" aria-label={t('homeLink')}>
          <Logo className="text-lg" />
        </Link>
        <nav aria-label={t('main')} className="flex flex-wrap items-center gap-1 text-sm">
          {LINKS.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              aria-current={pathname.startsWith(l.href) ? 'page' : undefined}
              className="whitespace-nowrap rounded-lg px-3 py-2 text-muted hover:text-fg aria-[current=page]:text-fg"
            >
              {t(l.key)}
            </Link>
          ))}
          <button
            type="button"
            onClick={logout}
            disabled={leaving}
            className="whitespace-nowrap rounded-lg px-3 py-2 text-muted hover:text-fg disabled:opacity-50"
          >
            {t('signOut')}
          </button>
        </nav>
      </div>
    </header>
  );
}
