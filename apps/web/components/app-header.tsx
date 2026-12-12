'use client';

import { Logo } from '@openstream/ui';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/api';
import { selectedProfile } from '@/lib/profile';

const LINKS = [
  { href: '/navegar', label: 'Início' },
  { href: '/buscar', label: 'Buscar' },
  { href: '/perfis', label: 'Perfis' },
  { href: '/conta', label: 'Conta' },
];

export function AppHeader() {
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
      <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
        <Link href="/navegar" aria-label="Open Stream, início">
          <Logo className="text-lg" />
        </Link>
        <nav aria-label="Principal" className="flex items-center gap-1 text-sm">
          {LINKS.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              aria-current={pathname.startsWith(l.href) ? 'page' : undefined}
              className="rounded-lg px-3 py-2 text-muted hover:text-fg aria-[current=page]:text-fg"
            >
              {l.label}
            </Link>
          ))}
          <button
            type="button"
            onClick={logout}
            disabled={leaving}
            className="rounded-lg px-3 py-2 text-muted hover:text-fg disabled:opacity-50"
          >
            Sair
          </button>
        </nav>
      </div>
    </header>
  );
}
