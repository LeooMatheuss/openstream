'use client';

import { unwrap } from '@openstream/api-client';
import { Alert, Spinner } from '@openstream/ui';
import Link from 'next/link';
import { TitleRow } from '@/components/title-card';
import { api } from '@/lib/api';
import { useCatalog } from '@/lib/use-catalog';

export default function HomePage() {
  const home = useCatalog(() => unwrap(api.GET('/v1/catalog/home')), []);

  if (home.status === 'loading') return <Spinner />;
  if (home.status === 'error') return <Alert tone="error">{home.message}</Alert>;

  const { rows } = home.data;
  if (!rows.length) {
    return (
      <div className="py-16 text-center">
        <h1 className="text-2xl font-bold">O catálogo ainda está vazio</h1>
        <p className="mt-3 text-muted">
          Nenhum título disponível para este perfil no momento. Quem administra a plataforma pode
          importar títulos e sincronizar as fontes no painel.
        </p>
        <Link href="/perfis" className="mt-6 inline-block text-sm text-accent-hover underline">
          Trocar de perfil
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-10">
      <h1 className="sr-only">Início</h1>
      {rows.map((row) => (
        <TitleRow
          key={row.key}
          title={row.title}
          items={row.items}
          moreHref={
            row.genreId
              ? `/buscar?genreId=${row.genreId}`
              : row.key === 'free'
                ? '/buscar?free=true'
                : row.key === 'series'
                  ? '/buscar?kind=series'
                  : undefined
          }
        />
      ))}
    </div>
  );
}
