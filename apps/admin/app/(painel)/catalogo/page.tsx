'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Badge, Button, SelectField, Spinner, TextField } from '@openstream/ui';
import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { useAdmin } from '@/components/admin-context';
import { api, errorMessage, formatDate } from '@/lib/api';

type Page = Schemas['AdminTitlePageDto'];
type Filters = { q: string; status: '' | 'published' | 'hidden'; kind: '' | 'movie' | 'series' };
const PAGE_SIZE = 25;

export default function CatalogPage() {
  const admin = useAdmin();
  const [draft, setDraft] = useState<Filters>({ q: '', status: '', kind: '' });
  const [filters, setFilters] = useState<Filters>(draft);
  const [pageNumber, setPageNumber] = useState(1);
  const [page, setPage] = useState<Page | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setPage(null);
    unwrap(
      api.GET('/v1/admin/catalog/titles', {
        params: {
          query: {
            page: pageNumber,
            pageSize: PAGE_SIZE,
            ...(filters.q ? { q: filters.q } : {}),
            ...(filters.status ? { status: filters.status } : {}),
            ...(filters.kind ? { kind: filters.kind } : {}),
          },
        },
      }),
    )
      .then(setPage)
      .catch((e) => setError(errorMessage(e)));
  }, [filters, pageNumber]);

  function search(event: FormEvent) {
    event.preventDefault();
    setPageNumber(1);
    setFilters({ ...draft, q: draft.q.trim() });
  }

  const lastPage = page ? Math.max(1, Math.ceil(page.total / PAGE_SIZE)) : 1;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold">Catálogo</h1>
        {admin.can('catalog.manage') && (
          <Link
            href="/catalogo/importar"
            className="text-sm font-semibold text-accent-hover hover:underline"
          >
            Importar do TMDB
          </Link>
        )}
      </div>
      <form onSubmit={search} className="mt-6 flex flex-wrap items-end gap-3">
        <div className="w-72">
          <TextField
            label="Título"
            value={draft.q}
            onChange={(e) => setDraft({ ...draft, q: e.target.value })}
          />
        </div>
        <div className="w-40">
          <SelectField
            label="Situação"
            value={draft.status}
            onChange={(e) => setDraft({ ...draft, status: e.target.value as Filters['status'] })}
          >
            <option value="">Todas</option>
            <option value="published">Publicado</option>
            <option value="hidden">Oculto</option>
          </SelectField>
        </div>
        <div className="w-40">
          <SelectField
            label="Tipo"
            value={draft.kind}
            onChange={(e) => setDraft({ ...draft, kind: e.target.value as Filters['kind'] })}
          >
            <option value="">Todos</option>
            <option value="movie">Filme</option>
            <option value="series">Série</option>
          </SelectField>
        </div>
        <Button type="submit" variant="secondary">
          Filtrar
        </Button>
      </form>

      {error && (
        <div className="mt-6">
          <Alert tone="error">{error}</Alert>
        </div>
      )}
      {!page ? (
        <div className="mt-8">
          <Spinner />
        </div>
      ) : (
        <>
          <p className="mt-6 text-sm text-muted">{page.total} título(s)</p>
          <div className="mt-3 overflow-x-auto rounded-card border border-border">
            <table className="w-full text-left text-sm">
              <thead className="bg-surface text-xs uppercase text-muted">
                <tr>
                  <th className="px-4 py-3">Título</th>
                  <th className="px-4 py-3">Tipo</th>
                  <th className="px-4 py-3">Classificação</th>
                  <th className="px-4 py-3">Situação</th>
                  <th className="px-4 py-3">Última sincronização</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {page.items.map((t) => (
                  <tr key={t.id} className="hover:bg-surface/60">
                    <td className="px-4 py-3">
                      <Link href={`/catalogo/${t.id}`} className="font-medium hover:underline">
                        {t.title}
                      </Link>
                      <div className="text-xs text-muted">
                        {[t.originalTitle !== t.title ? t.originalTitle : null, t.year]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-muted">
                      {t.kind === 'series' ? 'Série' : 'Filme'}
                    </td>
                    <td className="px-4 py-3 text-muted">
                      {t.maturityRatingId?.replace('BR-', '') ?? '—'}
                    </td>
                    <td className="px-4 py-3">
                      {t.status === 'hidden' ? (
                        <Badge tone="warning">Oculto</Badge>
                      ) : (
                        <Badge tone="success">Publicado</Badge>
                      )}
                    </td>
                    <td className="px-4 py-3 text-muted">{formatDate(t.lastSyncedAt)}</td>
                  </tr>
                ))}
                {page.items.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-muted">
                      Nenhum título encontrado.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex items-center gap-3 text-sm">
            <Button
              variant="ghost"
              disabled={pageNumber <= 1}
              onClick={() => setPageNumber((p) => p - 1)}
            >
              Anterior
            </Button>
            <span className="text-muted">
              Página {pageNumber} de {lastPage}
            </span>
            <Button
              variant="ghost"
              disabled={pageNumber >= lastPage}
              onClick={() => setPageNumber((p) => p + 1)}
            >
              Próxima
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
