'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Button, SelectField, Spinner, TextField } from '@openstream/ui';
import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { StatusBadge } from '@/components/status-badge';
import { api, errorMessage, formatDate } from '@/lib/api';

type Page = Schemas['AdminUserPageDto'];
type Status = 'active' | 'blocked' | 'deleted';
const PAGE_SIZE = 25;

export default function UsersPage() {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<Status | ''>('');
  const [filters, setFilters] = useState<{ q: string; status: Status | '' }>({ q: '', status: '' });
  const [pageNumber, setPageNumber] = useState(1);
  const [page, setPage] = useState<Page | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setPage(null);
    unwrap(
      api.GET('/v1/admin/users', {
        params: {
          query: {
            page: pageNumber,
            pageSize: PAGE_SIZE,
            ...(filters.q ? { q: filters.q } : {}),
            ...(filters.status ? { status: filters.status } : {}),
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
    setFilters({ q: q.trim(), status });
  }

  const lastPage = page ? Math.max(1, Math.ceil(page.total / PAGE_SIZE)) : 1;

  return (
    <div>
      <h1 className="text-2xl font-bold">Usuários</h1>
      <form onSubmit={search} className="mt-6 flex flex-wrap items-end gap-3">
        <div className="w-72">
          <TextField
            label="Buscar por e-mail ou nome"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <div className="w-44">
          <SelectField
            label="Situação"
            value={status}
            onChange={(e) => setStatus(e.target.value as Status | '')}
          >
            <option value="">Todas</option>
            <option value="active">Ativo</option>
            <option value="blocked">Bloqueado</option>
            <option value="deleted">Excluído</option>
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
          <p className="mt-6 text-sm text-muted">{page.total} usuário(s)</p>
          <div className="mt-3 overflow-x-auto rounded-card border border-border">
            <table className="w-full text-left text-sm">
              <thead className="bg-surface text-xs uppercase text-muted">
                <tr>
                  <th className="px-4 py-3">Usuário</th>
                  <th className="px-4 py-3">Situação</th>
                  <th className="px-4 py-3">Funções</th>
                  <th className="px-4 py-3">Último login</th>
                  <th className="px-4 py-3">Cadastro</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {page.items.map((u) => (
                  <tr key={u.id} className="hover:bg-surface/60">
                    <td className="px-4 py-3">
                      <Link href={`/usuarios/${u.id}`} className="font-medium hover:underline">
                        {u.displayName}
                      </Link>
                      <div className="text-xs text-muted">
                        {u.email} {!u.emailVerified && '· e-mail não confirmado'}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={u.status} />
                    </td>
                    <td className="px-4 py-3 text-muted">{u.roles.join(', ') || '—'}</td>
                    <td className="px-4 py-3 text-muted">{formatDate(u.lastLoginAt)}</td>
                    <td className="px-4 py-3 text-muted">{formatDate(u.createdAt)}</td>
                  </tr>
                ))}
                {page.items.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-muted">
                      Nenhum usuário encontrado.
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
