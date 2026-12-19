'use client';

import { unwrap } from '@openstream/api-client';
import { Alert, Logo, Spinner } from '@openstream/ui';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { AdminContext, type Me } from '@/components/admin-context';
import { api, errorMessage } from '@/lib/api';

const NAV = [
  { href: '/painel', label: 'Painel', permission: 'reports.read' },
  { href: '/monitoramento', label: 'Monitoramento', permission: 'reports.read' },
  { href: '/moderacao', label: 'Moderação', permission: 'moderation.read' },
  { href: '/usuarios', label: 'Usuários', permission: 'users.read' },
  { href: '/catalogo', label: 'Catálogo', permission: 'catalog.read' },
  { href: '/animes', label: 'Animes', permission: 'catalog.read' },
  { href: '/franquias', label: 'Franquias', permission: 'catalog.read' },
  { href: '/colecoes', label: 'Coleções', permission: 'catalog.read' },
  { href: '/tags', label: 'Tags', permission: 'catalog.read' },
  { href: '/provedores', label: 'Provedores', permission: 'catalog.read' },
  { href: '/revisao', label: 'Revisão do acervo', permission: 'catalog.read' },
  { href: '/sincronizacao', label: 'Sincronização', permission: 'catalog.read' },
  { href: '/recomendacoes', label: 'Recomendações', permission: 'reports.read' },
  { href: '/licencas', label: 'Licenças', permission: 'licenses.read' },
  { href: '/relatorios', label: 'Relatórios', permission: 'reports.read' },
  { href: '/integracoes', label: 'Integrações', permission: 'reports.read' },
  { href: '/funcoes', label: 'Funções', permission: 'users.read' },
  { href: '/auditoria', label: 'Auditoria', permission: 'audit.read' },
  { href: '/configuracoes', label: 'Configurações', permission: 'settings.manage' },
];

export default function PanelLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    unwrap(api.GET('/v1/me'))
      .then((m) =>
        m.permissions.includes('admin.access') ? setMe(m) : setError('Sem acesso ao painel.'),
      )
      .catch((e) => setError(errorMessage(e)));
  }, []);

  async function logout() {
    await api.POST('/v1/auth/logout').catch(() => undefined);
    window.location.assign('/entrar');
  }

  if (error) {
    return (
      <main className="mx-auto max-w-md p-10">
        <Alert tone="error">{error}</Alert>
        <button type="button" onClick={logout} className="mt-4 text-sm underline">
          Entrar com outra conta
        </button>
      </main>
    );
  }
  if (!me) {
    return (
      <main className="p-10">
        <Spinner />
      </main>
    );
  }

  return (
    <AdminContext.Provider value={me}>
      <div className="flex min-h-dvh">
        <aside className="flex w-60 shrink-0 flex-col border-r border-border bg-surface px-4 py-6">
          <Logo subtitle="Admin" className="px-2 text-lg" />
          <nav aria-label="Administração" className="mt-8 flex flex-col gap-1 text-sm">
            {NAV.filter((n) => me.permissions.includes(n.permission)).map((n) => (
              <Link
                key={n.href}
                href={n.href}
                aria-current={pathname.startsWith(n.href) ? 'page' : undefined}
                className="rounded-lg px-3 py-2 text-muted hover:bg-surface-2 hover:text-fg aria-[current=page]:bg-surface-2 aria-[current=page]:text-fg"
              >
                {n.label}
              </Link>
            ))}
          </nav>
          <div className="mt-auto border-t border-border px-2 pt-4 text-xs text-muted">
            <p className="truncate" title={me.email}>
              {me.email}
            </p>
            <p className="mt-1">{me.roles.join(', ')}</p>
            <button
              type="button"
              onClick={logout}
              className="mt-3 font-semibold text-fg hover:underline"
            >
              Sair
            </button>
          </div>
        </aside>
        <main className="min-w-0 flex-1 px-8 py-8">{children}</main>
      </div>
    </AdminContext.Provider>
  );
}
