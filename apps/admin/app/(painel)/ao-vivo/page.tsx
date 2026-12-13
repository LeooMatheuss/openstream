'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Button, SelectField, Spinner, TextField } from '@openstream/ui';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useAdmin } from '@/components/admin-context';
import { CATEGORY_LABELS, ChannelHealth, ChannelStatus } from '@/components/live-labels';
import { api, errorMessage, formatDate } from '@/lib/api';

type Page = Schemas['ChannelPageDto'];
type Status = '' | 'draft' | 'published' | 'suspended';
const PAGE_SIZE = 25;

export default function ChannelsPage() {
  const { can } = useAdmin();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<Status>('');
  const [pageNumber, setPageNumber] = useState(1);
  const [page, setPage] = useState<Page | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      unwrap(
        api.GET('/v1/admin/live/channels', {
          params: {
            query: {
              page: pageNumber,
              pageSize: PAGE_SIZE,
              ...(q.trim() ? { q: q.trim() } : {}),
              ...(status ? { status } : {}),
            },
          },
        }),
      )
        .then(setPage)
        .catch((e) => setError(errorMessage(e)));
    }, 250);
    return () => clearTimeout(timer);
  }, [q, status, pageNumber]);

  const lastPage = page ? Math.max(1, Math.ceil(page.total / PAGE_SIZE)) : 1;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold">Canais ao vivo</h1>
        {can('live.manage') && (
          <Link href="/ao-vivo/novo">
            <Button>Novo canal</Button>
          </Link>
        )}
      </div>
      <p className="mt-2 max-w-3xl text-sm text-muted">
        Só entram canais com origem identificada e autorização de distribuição comprovada: o canal
        aparece no app quando está publicado e tem licença aprovada, vigente e válida no Brasil. Não
        há importação de listas IPTV.
      </p>
      <div className="mt-6 flex flex-wrap gap-4">
        <div className="w-64">
          <TextField
            label="Buscar"
            value={q}
            onChange={(e) => {
              setPageNumber(1);
              setQ(e.target.value);
            }}
          />
        </div>
        <div className="w-48">
          <SelectField
            label="Situação"
            value={status}
            onChange={(e) => {
              setPageNumber(1);
              setStatus(e.target.value as Status);
            }}
          >
            <option value="">Todas</option>
            <option value="published">Publicados</option>
            <option value="draft">Rascunhos</option>
            <option value="suspended">Suspensos</option>
          </SelectField>
        </div>
      </div>
      {error && (
        <div className="mt-6">
          <Alert tone="error">{error}</Alert>
        </div>
      )}
      {!page ? (
        <div className="mt-8">
          <Spinner />
        </div>
      ) : page.items.length === 0 ? (
        <p className="mt-8 text-sm text-muted">Nenhum canal encontrado.</p>
      ) : (
        <>
          <p className="mt-6 text-sm text-muted">{page.total} canal(is)</p>
          <div className="mt-3 overflow-x-auto rounded-card border border-border">
            <table className="w-full text-left text-sm">
              <thead className="bg-surface text-xs uppercase text-muted">
                <tr>
                  <th className="px-4 py-3">Canal</th>
                  <th className="px-4 py-3">Categoria</th>
                  <th className="px-4 py-3">Fonte</th>
                  <th className="px-4 py-3">Sinal</th>
                  <th className="px-4 py-3">Situação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {page.items.map((c) => (
                  <tr key={c.id} className="hover:bg-surface/60">
                    <td className="px-4 py-3">
                      <Link
                        href={`/ao-vivo/${c.id}`}
                        className="flex items-center gap-3 font-medium hover:underline"
                      >
                        {c.logoUrl ? (
                          <img src={c.logoUrl} alt="" className="h-8 w-8 rounded object-contain" />
                        ) : (
                          <span className="h-8 w-8 rounded bg-surface-2" />
                        )}
                        {c.name}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-muted">
                      {CATEGORY_LABELS[c.category] ?? c.category}
                    </td>
                    <td className="px-4 py-3 text-muted">
                      {c.sourceKind === 'push' ? 'Envio do parceiro' : 'HLS oficial'}
                    </td>
                    <td className="px-4 py-3">
                      <ChannelHealth health={c.health} />
                      <div className="mt-1 text-xs text-muted">{formatDate(c.healthCheckedAt)}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-2">
                        <ChannelStatus status={c.status} />
                        {!c.licensed && (
                          <span className="text-xs text-warning">Sem licença válida</span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {lastPage > 1 && (
            <div className="mt-4 flex items-center gap-3 text-sm">
              <Button
                variant="secondary"
                disabled={pageNumber <= 1}
                onClick={() => setPageNumber((p) => p - 1)}
              >
                Anterior
              </Button>
              <span>
                Página {pageNumber} de {lastPage}
              </span>
              <Button
                variant="secondary"
                disabled={pageNumber >= lastPage}
                onClick={() => setPageNumber((p) => p + 1)}
              >
                Próxima
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
