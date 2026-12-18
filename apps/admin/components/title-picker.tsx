'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { Button, TextField } from '@openstream/ui';
import { useState, type FormEvent } from 'react';
import { api, errorMessage } from '@/lib/api';

type Summary = Schemas['AdminTitleSummaryDto'];

/** Busca um título do catálogo pelo nome e devolve o escolhido. */
export function TitlePicker({
  label,
  exclude = [],
  onPick,
}: {
  label: string;
  exclude?: string[];
  onPick: (title: Summary) => void;
}) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Summary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function search(event: FormEvent) {
    event.preventDefault();
    if (!q.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const page = await unwrap(
        api.GET('/v1/admin/catalog/titles', {
          params: { query: { q: q.trim(), page: 1, pageSize: 10 } },
        }),
      );
      setResults(page.items.filter((t) => !exclude.includes(t.id)));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <form onSubmit={search} className="flex flex-wrap items-end gap-2">
        <div className="w-80 max-w-full">
          <TextField
            label={label}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            maxLength={100}
          />
        </div>
        <Button type="submit" variant="secondary" loading={busy}>
          Buscar
        </Button>
      </form>
      {error && <p className="text-sm text-danger">{error}</p>}
      {results && results.length === 0 && (
        <p className="text-sm text-muted">Nenhum título encontrado.</p>
      )}
      {results && results.length > 0 && (
        <ul className="divide-y divide-border rounded-card border border-border">
          {results.map((t) => (
            <li key={t.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
              <span>
                {t.title}
                <span className="text-muted">
                  {' '}
                  · {[t.year, t.kind === 'series' ? 'Série' : 'Filme'].filter(Boolean).join(' · ')}
                </span>
              </span>
              <Button
                variant="ghost"
                aria-label={`Escolher ${t.title}`}
                onClick={() => {
                  onPick(t);
                  setResults(null);
                  setQ('');
                }}
              >
                Escolher
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
