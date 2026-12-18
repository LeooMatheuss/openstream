'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Button, Spinner } from '@openstream/ui';
import { useCallback, useEffect, useState } from 'react';
import { useAdmin } from '@/components/admin-context';
import { api, errorMessage } from '@/lib/api';

/** Coleções do TMDB (sagas de filmes), criadas pela importação dos títulos. */
export default function CollectionsPage() {
  const admin = useAdmin();
  const [items, setItems] = useState<Schemas['CollectionSummaryDto'][] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const load = useCallback(() => {
    unwrap(api.GET('/v1/admin/catalog/collections'))
      .then(setItems)
      .catch((e) => setMessage({ tone: 'error', text: errorMessage(e) }));
  }, []);
  useEffect(load, [load]);

  async function importMissing(id: string, name: string) {
    setBusy(id);
    setMessage(null);
    try {
      const r = await unwrap(
        api.POST('/v1/admin/catalog/collections/{id}/import-missing', {
          params: { path: { id } },
        }),
      );
      setMessage({
        tone: r.failed ? 'error' : 'success',
        text:
          `${name}: ${r.imported} filme(s) importado(s), ${r.alreadyPresent} já no catálogo` +
          (r.failed ? `, ${r.failed} com falha no TMDB.` : '.'),
      });
      load();
    } catch (e) {
      setMessage({ tone: 'error', text: errorMessage(e) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Coleções</h1>
        <p className="mt-1 text-sm text-muted">
          Coleções vêm do TMDB quando um filme que pertence a uma saga é importado. Os dados são
          atualizados a cada sincronização.
        </p>
      </div>
      {message && <Alert tone={message.tone}>{message.text}</Alert>}
      {!items ? (
        <Spinner />
      ) : items.length === 0 ? (
        <p className="text-sm text-muted">Nenhuma coleção no catálogo.</p>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-left text-muted">
            <tr>
              <th className="py-2">Coleção</th>
              <th>Títulos no catálogo</th>
              <th />
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {items.map((c) => (
              <tr key={c.id}>
                <td className="py-2 font-medium">{c.name}</td>
                <td>{c.titleCount}</td>
                <td className="text-right">
                  {admin.can('catalog.manage') && c.tmdbId !== null && (
                    <Button
                      variant="secondary"
                      loading={busy === c.id}
                      disabled={busy !== null}
                      aria-label={`Importar os filmes que faltam de ${c.name}`}
                      onClick={() => importMissing(c.id, c.name)}
                    >
                      Importar os que faltam
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
