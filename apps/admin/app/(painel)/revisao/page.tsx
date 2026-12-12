'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Button, SelectField, Spinner, TextField } from '@openstream/ui';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useAdmin } from '@/components/admin-context';
import { api, errorMessage, formatDate } from '@/lib/api';

type Match = Schemas['MatchCandidateDto'];
type Status = 'pending' | 'accepted' | 'rejected' | 'created';
type Action = { action: 'link' | 'create' | 'reject'; titleId?: string; tmdbId?: string };
const PAGE_SIZE = 20;

const STATUS_LABELS: Record<Status, string> = {
  pending: 'Pendentes',
  accepted: 'Ligadas',
  created: 'Títulos criados',
  rejected: 'Descartadas',
};

export default function ReviewPage() {
  const admin = useAdmin();
  const [status, setStatus] = useState<Status>('pending');
  const [pageNumber, setPageNumber] = useState(1);
  const [page, setPage] = useState<Schemas['MatchPageDto'] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setPage(null);
    unwrap(
      api.GET('/v1/admin/catalog/matches', {
        params: { query: { status, page: pageNumber, pageSize: PAGE_SIZE } },
      }),
    )
      .then(setPage)
      .catch((e) => setError(errorMessage(e)));
  }, [status, pageNumber]);
  useEffect(load, [load]);

  async function resolve(match: Match, body: Action) {
    setError(null);
    try {
      await unwrap(
        api.POST('/v1/admin/catalog/matches/{id}/resolve', {
          params: { path: { id: match.id } },
          body,
        }),
      );
      setPage((current) =>
        current
          ? {
              ...current,
              total: current.total - 1,
              items: current.items.filter((m) => m.id !== match.id),
            }
          : current,
      );
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  const lastPage = page ? Math.max(1, Math.ceil(page.total / PAGE_SIZE)) : 1;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Revisão do Internet Archive</h1>
      <p className="max-w-3xl text-sm text-muted">
        Itens do acervo que não puderam ser ligados automaticamente a um título. Confira o título, o
        ano e a licença declarada antes de decidir. Ligar ou criar um título apenas o exibe no
        catálogo com o link para o acervo — reproduzir na plataforma exigirá a revisão de licença da
        Fase 3.
      </p>
      <div className="w-48">
        <SelectField
          label="Mostrar"
          value={status}
          onChange={(e) => {
            setPageNumber(1);
            setStatus(e.target.value as Status);
          }}
        >
          {Object.entries(STATUS_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {!page ? (
        <Spinner />
      ) : (
        <>
          <p className="text-sm text-muted">{page.total} item(ns)</p>
          <ul className="space-y-3">
            {page.items.map((m) => (
              <MatchItem
                key={m.id}
                match={m}
                canManage={admin.can('catalog.manage') && m.status === 'pending'}
                onResolve={(body) => resolve(m, body)}
              />
            ))}
          </ul>
          <div className="flex items-center gap-3 text-sm">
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

function MatchItem({
  match,
  canManage,
  onResolve,
}: {
  match: Match;
  canManage: boolean;
  onResolve: (body: Action) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [options, setOptions] = useState<Schemas['AdminTitleSummaryDto'][] | null>(null);

  async function run(body: Action) {
    setBusy(true);
    await onResolve(body);
    setBusy(false);
  }

  async function findTitles() {
    if (!search.trim()) return;
    const result = await unwrap(
      api.GET('/v1/admin/catalog/titles', {
        params: { query: { q: search.trim(), pageSize: 8, page: 1 } },
      }),
    ).catch(() => null);
    setOptions(result?.items ?? []);
  }

  const s = match.suggestion;
  return (
    <li className="flex gap-4 rounded-card border border-border bg-surface p-4">
      {match.posterUrl && (
        <img
          src={match.posterUrl}
          alt=""
          loading="lazy"
          className="h-28 w-20 rounded object-cover"
        />
      )}
      <div className="min-w-0 flex-1 space-y-2">
        <div>
          <a href={match.url} target="_blank" rel="noreferrer" className="font-medium underline">
            {match.title}
          </a>{' '}
          <span className="text-sm text-muted">{match.year ?? 'ano desconhecido'}</span>
        </div>
        <p className="text-xs text-muted">
          {match.externalId} ·{' '}
          <a href={match.licenseUrl} target="_blank" rel="noreferrer" className="underline">
            licença declarada
          </a>{' '}
          · {formatDate(match.createdAt)}
        </p>
        {match.description && (
          <p className="line-clamp-2 text-sm text-muted">{match.description}</p>
        )}
        {s && (
          <p className="text-sm">
            Sugestão: <strong>{s.title}</strong> {s.year && `(${s.year})`}{' '}
            <span className="text-muted">
              {s.titleId ? 'no catálogo' : 'no TMDB'} · confiança{' '}
              {Math.round((match.score ?? 0) * 100)}%
            </span>
          </p>
        )}
        {match.resolvedTitleId && (
          <Link
            href={`/catalogo/${match.resolvedTitleId}`}
            className="text-sm text-accent-hover hover:underline"
          >
            Ver título
          </Link>
        )}
        {canManage && (
          <div className="space-y-3 pt-1">
            <div className="flex flex-wrap gap-2">
              {s && (
                <Button
                  disabled={busy}
                  onClick={() =>
                    run(
                      s.titleId
                        ? { action: 'link', titleId: s.titleId }
                        : { action: 'link', tmdbId: s.tmdbId! },
                    )
                  }
                >
                  Ligar à sugestão
                </Button>
              )}
              <Button variant="secondary" disabled={busy} onClick={() => run({ action: 'create' })}>
                Criar título com os dados do acervo
              </Button>
              <Button variant="ghost" disabled={busy} onClick={() => run({ action: 'reject' })}>
                Descartar
              </Button>
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <div className="w-64">
                <TextField
                  label="Ligar a outro título do catálogo"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <Button variant="secondary" onClick={findTitles} disabled={busy}>
                Procurar
              </Button>
            </div>
            {options && (
              <ul className="space-y-1 text-sm">
                {options.length === 0 && <li className="text-muted">Nenhum título encontrado.</li>}
                {options.map((t) => (
                  <li key={t.id}>
                    <button
                      type="button"
                      className="underline hover:text-fg disabled:opacity-50"
                      disabled={busy}
                      onClick={() => run({ action: 'link', titleId: t.id })}
                    >
                      {t.title} {t.year && `(${t.year})`}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </li>
  );
}
