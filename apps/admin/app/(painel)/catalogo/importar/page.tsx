'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Button, SelectField, Spinner, TextField } from '@openstream/ui';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { api, errorMessage } from '@/lib/api';

type Result = Schemas['TmdbSearchResultDto'];

export default function ImportPage() {
  const [kind, setKind] = useState<'movie' | 'series'>('movie');
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Result[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function search(event: FormEvent) {
    event.preventDefault();
    if (!q.trim()) return;
    setLoading(true);
    setError(null);
    try {
      setResults(
        await unwrap(
          api.GET('/v1/admin/catalog/tmdb/search', { params: { query: { kind, q: q.trim() } } }),
        ),
      );
    } catch (e) {
      setError(errorMessage(e));
      setResults(null);
    } finally {
      setLoading(false);
    }
  }

  async function importTitle(result: Result) {
    setImporting(result.tmdbId);
    setError(null);
    try {
      const { titleId } = await unwrap(
        api.POST('/v1/admin/catalog/import', { body: { tmdbId: result.tmdbId } }),
      );
      setResults(
        (current) =>
          current?.map((r) => (r.tmdbId === result.tmdbId ? { ...r, titleId } : r)) ?? null,
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setImporting(null);
    }
  }

  return (
    <div className="space-y-6">
      <Link href="/catalogo" className="text-sm text-muted hover:text-fg">
        ← Catálogo
      </Link>
      <h1 className="text-2xl font-bold">Importar do TMDB</h1>
      <p className="max-w-2xl text-sm text-muted">
        Importa metadados (sinopse, elenco, classificação, onde assistir). Conteúdo adulto é
        recusado. Os títulos mais populares também chegam pela sincronização diária.
      </p>
      <form onSubmit={search} className="flex flex-wrap items-end gap-3">
        <div className="w-36">
          <SelectField
            label="Tipo"
            value={kind}
            onChange={(e) => setKind(e.target.value as 'movie' | 'series')}
          >
            <option value="movie">Filme</option>
            <option value="series">Série</option>
          </SelectField>
        </div>
        <div className="w-80">
          <TextField
            label="Título"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            maxLength={200}
            required
          />
        </div>
        <Button type="submit" variant="secondary" disabled={loading}>
          Buscar
        </Button>
      </form>
      {error && <Alert tone="error">{error}</Alert>}
      {loading && <Spinner />}
      {results && results.length === 0 && <p className="text-sm text-muted">Nenhum resultado.</p>}
      {results && results.length > 0 && (
        <ul className="divide-y divide-border rounded-card border border-border">
          {results.map((r) => (
            <li key={r.tmdbId} className="flex items-center gap-4 p-3">
              {r.posterUrl ? (
                <img src={r.posterUrl} alt="" className="h-20 w-14 rounded object-cover" />
              ) : (
                <span className="h-20 w-14 rounded bg-surface-2" aria-hidden />
              )}
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {r.title} {r.year && <span className="text-muted">({r.year})</span>}
                </p>
                {r.originalTitle && r.originalTitle !== r.title && (
                  <p className="text-xs text-muted">{r.originalTitle}</p>
                )}
                {r.overview && <p className="mt-1 line-clamp-2 text-xs text-muted">{r.overview}</p>}
              </div>
              {r.titleId ? (
                <Link
                  href={`/catalogo/${r.titleId}`}
                  className="text-sm text-accent-hover hover:underline"
                >
                  No catálogo
                </Link>
              ) : (
                <Button onClick={() => importTitle(r)} disabled={importing !== null}>
                  {importing === r.tmdbId ? 'Importando…' : 'Importar'}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
