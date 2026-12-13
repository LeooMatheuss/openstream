'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Badge, Button, SelectField, Spinner } from '@openstream/ui';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { CC_LABELS, EffectiveStatus, formatDay, KIND_LABELS } from '@/components/license-labels';
import { api, errorMessage } from '@/lib/api';

type Page = Schemas['LicensePageDto'];
type Status = '' | 'draft' | 'in_review' | 'approved' | 'suspended' | 'rejected' | 'revoked';
const PAGE_SIZE = 25;

export default function LicensesPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <Licenses />
    </Suspense>
  );
}

function Licenses() {
  const titleId = useSearchParams().get('titleId');
  const [status, setStatus] = useState<Status>('');
  const [pageNumber, setPageNumber] = useState(1);
  const [page, setPage] = useState<Page | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setPage(null);
    unwrap(
      api.GET('/v1/admin/licenses', {
        params: {
          query: {
            page: pageNumber,
            pageSize: PAGE_SIZE,
            ...(status ? { status } : {}),
            ...(titleId ? { titleId } : {}),
          },
        },
      }),
    )
      .then(setPage)
      .catch((e) => setError(errorMessage(e)));
  }, [status, pageNumber, titleId]);

  const lastPage = page ? Math.max(1, Math.ceil(page.total / PAGE_SIZE)) : 1;

  return (
    <div>
      <h1 className="text-2xl font-bold">Licenças</h1>
      <p className="mt-2 max-w-3xl text-sm text-muted">
        Um título só é reproduzido no Open Stream com uma licença aprovada, vigente, que autorize
        streaming na região desta instância. Para cadastrar uma licença, abra o título em Catálogo.{' '}
        <Link href="/licencas/pendencias" className="underline">
          Ver pendências
        </Link>
        .
      </p>
      {titleId && (
        <p className="mt-2 text-sm">
          Mostrando só as licenças de um título.{' '}
          <Link href="/licencas" className="underline">
            Ver todas
          </Link>
        </p>
      )}
      <div className="mt-6 w-48">
        <SelectField
          label="Situação"
          value={status}
          onChange={(e) => {
            setPageNumber(1);
            setStatus(e.target.value as Status);
          }}
        >
          <option value="">Todas</option>
          <option value="in_review">Em revisão</option>
          <option value="approved">Aprovadas</option>
          <option value="suspended">Suspensas</option>
          <option value="draft">Rascunhos</option>
          <option value="rejected">Recusadas</option>
          <option value="revoked">Revogadas</option>
        </SelectField>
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
      ) : (
        <>
          <p className="mt-6 text-sm text-muted">{page.total} licença(s)</p>
          <div className="mt-3 overflow-x-auto rounded-card border border-border">
            <table className="w-full text-left text-sm">
              <thead className="bg-surface text-xs uppercase text-muted">
                <tr>
                  <th className="px-4 py-3">Título</th>
                  <th className="px-4 py-3">Tipo</th>
                  <th className="px-4 py-3">Licenciante</th>
                  <th className="px-4 py-3">Vigência</th>
                  <th className="px-4 py-3">Situação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {page.items.map((l) => (
                  <tr key={l.id} className="hover:bg-surface/60">
                    <td className="px-4 py-3">
                      <Link href={`/licencas/${l.id}`} className="font-medium hover:underline">
                        {l.title?.name ?? l.channel?.name}
                      </Link>
                      {l.title?.year && <span className="text-muted"> ({l.title.year})</span>}
                      {l.channel && <span className="text-muted"> · canal ao vivo</span>}
                    </td>
                    <td className="px-4 py-3 text-muted">
                      {KIND_LABELS[l.kind] ?? l.kind}
                      {l.ccVariant && ` · ${CC_LABELS[l.ccVariant] ?? l.ccVariant}`}
                    </td>
                    <td className="px-4 py-3 text-muted">{l.licensor}</td>
                    <td className="px-4 py-3 text-muted">
                      {formatDay(l.validFrom)} –{' '}
                      {l.validUntil ? formatDay(l.validUntil) : 'sem fim'}
                      <div className="text-xs">{l.territories.join(', ')}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-2">
                        <EffectiveStatus status={l.effectiveStatus} />
                        {l.playable && <Badge tone="success">Reproduzível</Badge>}
                      </div>
                    </td>
                  </tr>
                ))}
                {page.items.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-muted">
                      Nenhuma licença encontrada.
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
