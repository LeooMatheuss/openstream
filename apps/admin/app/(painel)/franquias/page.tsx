'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Button, Card, Spinner, TextField } from '@openstream/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { useAdmin } from '@/components/admin-context';
import { api, errorMessage, formatDate } from '@/lib/api';

/** Franquias: agrupam títulos com as ordens de lançamento, cronológica e recomendada. */
export default function FranchisesPage() {
  const admin = useAdmin();
  const router = useRouter();
  const [items, setItems] = useState<Schemas['FranchiseSummaryDto'][] | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    unwrap(api.GET('/v1/admin/catalog/franchises'))
      .then(setItems)
      .catch((e) => setError(errorMessage(e)));
  }, []);

  async function create(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const created = await unwrap(
        api.POST('/v1/admin/catalog/franchises', { body: { name: name.trim() } }),
      );
      router.push(`/franquias/${created.id}`);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Franquias</h1>
        <p className="mt-1 text-sm text-muted">
          Uma franquia reúne títulos de um mesmo universo. O site mostra a ordem de lançamento, a
          cronológica e, se você definir, a recomendada.
        </p>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {admin.can('catalog.manage') && (
        <Card>
          <form onSubmit={create} className="flex flex-wrap items-end gap-3">
            <div className="w-96 max-w-full">
              <TextField
                label="Nome da nova franquia"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={200}
                required
              />
            </div>
            <Button type="submit" loading={busy} disabled={!name.trim()}>
              Criar franquia
            </Button>
          </form>
        </Card>
      )}
      {!items ? (
        !error && <Spinner />
      ) : items.length === 0 ? (
        <p className="text-sm text-muted">Nenhuma franquia cadastrada.</p>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-left text-muted">
            <tr>
              <th className="py-2">Nome</th>
              <th>Títulos</th>
              <th>Atualizada em</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {items.map((f) => (
              <tr key={f.id}>
                <td className="py-2">
                  <Link href={`/franquias/${f.id}`} className="font-medium underline">
                    {f.name}
                  </Link>
                </td>
                <td>{f.titleCount}</td>
                <td>{formatDate(f.updatedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
