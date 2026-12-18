'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Badge, Button, SelectField, Spinner, TextField } from '@openstream/ui';
import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { animeSeasonLabel, FORMAT_LABELS, LINK_STATUS_LABELS } from '@/components/catalog-labels';
import { api, errorMessage, formatDate } from '@/lib/api';

type Page = Schemas['AnimeListDto'];
type Status = '' | keyof typeof LINK_STATUS_LABELS;
const PAGE_SIZE = 25;

/** Animes do catálogo e a ligação de cada um ao AniList (ADR 0037). */
export default function AnimesPage() {
  const [draft, setDraft] = useState<{ q: string; status: Status }>({ q: '', status: '' });
  const [filters, setFilters] = useState(draft);
  const [pageNumber, setPageNumber] = useState(1);
  const [page, setPage] = useState<Page | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setPage(null);
    unwrap(
      api.GET('/v1/admin/catalog/anime', {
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
    setFilters({ ...draft, q: draft.q.trim() });
  }

  const lastPage = page ? Math.max(1, Math.ceil(page.total / PAGE_SIZE)) : 1;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Animes</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">
          Títulos marcados como anime e a ligação de cada um ao AniList, que traz temporada de
          lançamento, estúdio, vozes, demografia e relações. A ligação automática usa o Wikidata e,
          sem ele, a busca no AniList; casos duvidosos ficam em revisão. Para marcar um título como
          anime, use a curadoria no Catálogo.
        </p>
      </div>
      {page && !page.enabled && (
        <Alert tone="warning">
          A fonte AniList está desligada nesta instância (<code>ANILIST_ENABLED=false</code>).
        </Alert>
      )}
      <form onSubmit={search} className="flex flex-wrap items-end gap-3">
        <div className="w-72">
          <TextField
            label="Título"
            value={draft.q}
            onChange={(e) => setDraft({ ...draft, q: e.target.value })}
          />
        </div>
        <div className="w-56">
          <SelectField
            label="Ligação ao AniList"
            value={draft.status}
            onChange={(e) => setDraft({ ...draft, status: e.target.value as Status })}
          >
            <option value="">Todas</option>
            {Object.entries(LINK_STATUS_LABELS).map(([value, { label }]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </SelectField>
        </div>
        <Button type="submit" variant="secondary">
          Filtrar
        </Button>
      </form>

      {error && <Alert tone="error">{error}</Alert>}
      {!page ? (
        <Spinner />
      ) : (
        <>
          <p className="text-sm text-muted">{page.total} anime(s)</p>
          <div className="overflow-x-auto rounded-card border border-border">
            <table className="w-full text-left text-sm">
              <thead className="bg-surface text-xs uppercase text-muted">
                <tr>
                  <th className="px-4 py-3">Título</th>
                  <th className="px-4 py-3">Formato</th>
                  <th className="px-4 py-3">Temporada</th>
                  <th className="px-4 py-3">Ligação</th>
                  <th className="px-4 py-3">Verificado em</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {page.items.map((a) => {
                  const status =
                    LINK_STATUS_LABELS[a.status as keyof typeof LINK_STATUS_LABELS] ?? null;
                  return (
                    <tr key={a.title.id} className="hover:bg-surface/60">
                      <td className="px-4 py-3">
                        <Link
                          href={`/animes/${a.title.id}`}
                          className="font-medium hover:underline"
                        >
                          {a.title.title}
                        </Link>
                        <div className="text-xs text-muted">
                          {[a.title.kind === 'series' ? 'Série' : 'Filme', a.title.year]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-muted">
                        {a.format ? (FORMAT_LABELS[a.format] ?? a.format) : '—'}
                      </td>
                      <td className="px-4 py-3 text-muted">
                        {animeSeasonLabel(a.season, a.seasonYear) ?? '—'}
                      </td>
                      <td className="px-4 py-3">
                        {status ? <Badge tone={status.tone}>{status.label}</Badge> : a.status}
                        {a.mediaCount > 1 && (
                          <span className="ml-2 text-xs text-muted">{a.mediaCount} obras</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-muted">{formatDate(a.checkedAt)}</td>
                    </tr>
                  );
                })}
                {page.items.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-muted">
                      Nenhum anime encontrado.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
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
