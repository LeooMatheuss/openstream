'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Badge, Button, SelectField, Spinner } from '@openstream/ui';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  ACTION_LABELS,
  KIND_LABELS,
  ModerationStatus,
  REASON_LABELS,
} from '@/components/moderation-labels';
import { api, errorMessage, formatDate } from '@/lib/api';

type Page = Schemas['ModerationPageDto'];
type Status = 'pending' | '' | 'open' | 'in_review' | 'upheld' | 'dismissed';
type Kind = '' | 'report' | 'takedown';
const PAGE_SIZE = 25;

export default function ModerationQueuePage() {
  const [status, setStatus] = useState<Status>('pending');
  const [kind, setKind] = useState<Kind>('');
  const [pageNumber, setPageNumber] = useState(1);
  const [page, setPage] = useState<Page | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setPage(null);
    unwrap(
      api.GET('/v1/admin/moderation/reports', {
        params: {
          query: {
            page: pageNumber,
            pageSize: PAGE_SIZE,
            ...(status ? { status } : {}),
            ...(kind ? { kind } : {}),
          },
        },
      }),
    )
      .then(setPage)
      .catch((e) => setError(errorMessage(e)));
  }, [status, kind, pageNumber]);

  const lastPage = page ? Math.max(1, Math.ceil(page.total / PAGE_SIZE)) : 1;

  return (
    <div>
      <h1 className="text-2xl font-bold">Moderação</h1>
      <p className="mt-2 max-w-3xl text-sm text-muted">
        Denúncias de quem assiste e pedidos de retirada de titulares de direitos. Prazos: 48 horas
        para pedidos de retirada confirmados, 7 dias para denúncias. Nenhuma denúncia tira conteúdo
        do ar sozinha: a retirada é sempre uma decisão de quem modera.
      </p>
      <div className="mt-6 flex flex-wrap gap-4">
        <div className="w-48">
          <SelectField
            label="Situação"
            value={status}
            onChange={(e) => {
              setPageNumber(1);
              setStatus(e.target.value as Status);
            }}
          >
            <option value="pending">Pendentes</option>
            <option value="">Todas</option>
            <option value="open">Abertas</option>
            <option value="in_review">Em análise</option>
            <option value="upheld">Procedentes</option>
            <option value="dismissed">Improcedentes</option>
          </SelectField>
        </div>
        <div className="w-48">
          <SelectField
            label="Tipo"
            value={kind}
            onChange={(e) => {
              setPageNumber(1);
              setKind(e.target.value as Kind);
            }}
          >
            <option value="">Todos</option>
            <option value="report">Denúncias</option>
            <option value="takedown">Pedidos de retirada</option>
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
      ) : (
        <>
          <p className="mt-6 text-sm text-muted">{page.total} registro(s)</p>
          <div className="mt-3 overflow-x-auto rounded-card border border-border">
            <table className="w-full text-left text-sm">
              <thead className="bg-surface text-xs uppercase text-muted">
                <tr>
                  <th className="px-4 py-3">Conteúdo</th>
                  <th className="px-4 py-3">Motivo</th>
                  <th className="px-4 py-3">Prazo</th>
                  <th className="px-4 py-3">Responsável</th>
                  <th className="px-4 py-3">Situação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {page.items.map((r) => (
                  <tr key={r.id} className="hover:bg-surface/60">
                    <td className="px-4 py-3">
                      <Link href={`/moderacao/${r.id}`} className="font-medium hover:underline">
                        {r.subject.name}
                      </Link>
                      <div className="text-xs text-muted">
                        {KIND_LABELS[r.kind]} ·{' '}
                        {r.subject.kind === 'title' ? 'título' : 'canal ao vivo'} ·{' '}
                        {formatDate(r.createdAt)}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-muted">{REASON_LABELS[r.reason] ?? r.reason}</td>
                    <td className="px-4 py-3">
                      {formatDate(r.dueAt)}
                      {r.overdue && (
                        <div>
                          <Badge tone="error">Atrasada</Badge>
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-muted">{r.assignedTo?.name ?? '—'}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-2">
                        <ModerationStatus status={r.status} />
                        {r.action && (
                          <Badge tone="warning">
                            {ACTION_LABELS[r.action]}
                            {r.interim && ' (cautelar)'}
                          </Badge>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {page.items.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-muted">
                      Nada por aqui.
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
