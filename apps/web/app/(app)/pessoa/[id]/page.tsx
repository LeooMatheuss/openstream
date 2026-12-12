'use client';

import { unwrap } from '@openstream/api-client';
import { Alert, Spinner } from '@openstream/ui';
import { useParams } from 'next/navigation';
import { TitleCard } from '@/components/title-card';
import { api } from '@/lib/api';
import { useCatalog } from '@/lib/use-catalog';

const DEPARTMENTS: Record<string, string> = {
  Acting: 'Atuação',
  Directing: 'Direção',
  Writing: 'Roteiro',
  Production: 'Produção',
  Sound: 'Som',
};

export default function PersonPage() {
  const { id } = useParams<{ id: string }>();
  const person = useCatalog(
    () => unwrap(api.GET('/v1/people/{id}', { params: { path: { id } } })),
    [id],
  );

  if (person.status === 'loading') return <Spinner />;
  if (person.status === 'error') return <Alert tone="error">{person.message}</Alert>;
  const p = person.data;

  return (
    <div className="space-y-8">
      <header className="flex items-center gap-6">
        {p.profileUrl ? (
          <img src={p.profileUrl} alt="" className="size-28 rounded-full object-cover" />
        ) : (
          <span
            aria-hidden
            className="flex size-28 items-center justify-center rounded-full bg-surface-2 text-3xl"
          >
            {p.name.slice(0, 1)}
          </span>
        )}
        <div>
          <h1 className="text-3xl font-bold">{p.name}</h1>
          {p.knownForDepartment && (
            <p className="mt-1 text-muted">
              {DEPARTMENTS[p.knownForDepartment] ?? p.knownForDepartment}
            </p>
          )}
        </div>
      </header>
      <section aria-labelledby="titulos" className="space-y-3">
        <h2 id="titulos" className="text-lg font-semibold">
          No catálogo
        </h2>
        {p.credits.length === 0 ? (
          <p className="text-sm text-muted">Nenhum título disponível para este perfil.</p>
        ) : (
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {p.credits.map((c) => (
              <li key={c.id + (c.character ?? c.job ?? '')}>
                <TitleCard item={c} extra={c.character ?? c.job} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
