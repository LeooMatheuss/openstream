'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Button, Card, Spinner, TextField } from '@openstream/ui';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useAdmin } from '@/components/admin-context';
import { TitlePicker } from '@/components/title-picker';
import { api, errorMessage } from '@/lib/api';

type Franchise = Schemas['AdminFranchiseDto'];

interface Row {
  titleId: string;
  title: string;
  year: number | null;
  status: string;
  releaseOrder: string;
  chronologicalOrder: string;
  recommendedOrder: string;
  note: string;
}

const toRows = (f: Franchise): Row[] =>
  f.entries.map((e) => ({
    titleId: e.title.id,
    title: e.title.title,
    year: e.title.year ?? null,
    status: e.title.status,
    releaseOrder: String(e.releaseOrder),
    chronologicalOrder: String(e.chronologicalOrder),
    recommendedOrder: e.recommendedOrder ? String(e.recommendedOrder) : '',
    note: e.note ?? '',
  }));

/** Edição de uma franquia: nome, descrição e a lista de títulos com as três ordens. */
export default function FranchisePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const admin = useAdmin();
  const manage = admin.can('catalog.manage');
  const [franchise, setFranchise] = useState<Franchise | null>(null);
  const [name, setName] = useState('');
  const [overview, setOverview] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const apply = useCallback((f: Franchise) => {
    setFranchise(f);
    setName(f.name);
    setOverview(f.overview ?? '');
    setRows(toRows(f));
  }, []);

  useEffect(() => {
    unwrap(api.GET('/v1/admin/catalog/franchises/{id}', { params: { path: { id } } }))
      .then(apply)
      .catch((e) => setMessage({ tone: 'error', text: errorMessage(e) }));
  }, [id, apply]);

  async function run(call: () => Promise<Franchise | void>, success: string) {
    setBusy(true);
    setMessage(null);
    try {
      const result = await call();
      if (result) apply(result);
      setMessage({ tone: 'success', text: success });
    } catch (e) {
      setMessage({ tone: 'error', text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  function saveInfo(event: FormEvent) {
    event.preventDefault();
    void run(
      () =>
        unwrap(
          api.PATCH('/v1/admin/catalog/franchises/{id}', {
            params: { path: { id } },
            body: { name: name.trim(), overview: overview.trim() || null },
          }),
        ),
      'Franquia salva.',
    );
  }

  function saveTitles() {
    void run(
      () =>
        unwrap(
          api.PUT('/v1/admin/catalog/franchises/{id}/titles', {
            params: { path: { id } },
            body: {
              entries: rows.map((r) => ({
                titleId: r.titleId,
                releaseOrder: Number(r.releaseOrder),
                chronologicalOrder: Number(r.chronologicalOrder),
                recommendedOrder: r.recommendedOrder ? Number(r.recommendedOrder) : null,
                note: r.note.trim() || null,
              })),
            },
          }),
        ),
      'Títulos e ordens salvos.',
    );
  }

  async function remove() {
    if (!window.confirm('Excluir esta franquia? Os títulos continuam no catálogo.')) return;
    setBusy(true);
    try {
      await unwrap(api.DELETE('/v1/admin/catalog/franchises/{id}', { params: { path: { id } } }));
      router.push('/franquias');
    } catch (e) {
      setMessage({ tone: 'error', text: errorMessage(e) });
      setBusy(false);
    }
  }

  const update = (index: number, patch: Partial<Row>) =>
    setRows((current) => current.map((r, i) => (i === index ? { ...r, ...patch } : r)));

  if (!franchise) return message ? <Alert tone="error">{message.text}</Alert> : <Spinner />;

  return (
    <div className="space-y-6">
      <Link href="/franquias" className="text-sm text-muted hover:text-fg">
        ← Franquias
      </Link>
      <h1 className="text-2xl font-bold">{franchise.name}</h1>
      {message && <Alert tone={message.tone}>{message.text}</Alert>}

      <Card>
        <form onSubmit={saveInfo} className="space-y-3">
          <TextField
            label="Nome"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={200}
            required
            disabled={!manage}
          />
          <label className="block space-y-1 text-sm">
            <span className="font-medium">Descrição</span>
            <textarea
              value={overview}
              onChange={(e) => setOverview(e.target.value)}
              maxLength={5000}
              rows={3}
              disabled={!manage}
              className="w-full rounded-lg border border-border bg-surface px-3 py-2"
            />
          </label>
          {manage && (
            <div className="flex flex-wrap gap-3">
              <Button type="submit" variant="secondary" disabled={busy || !name.trim()}>
                Salvar nome e descrição
              </Button>
              <Button variant="danger" onClick={remove} disabled={busy}>
                Excluir franquia
              </Button>
            </div>
          )}
        </form>
      </Card>

      <Card>
        <h2 className="font-semibold">Títulos e ordens</h2>
        <p className="mt-1 text-sm text-muted">
          Numere de 1 em diante, sem repetir. A ordem recomendada é opcional: deixe em branco os
          títulos que não fazem parte dela.
        </p>
        {rows.length === 0 ? (
          <p className="mt-3 text-sm text-muted">Nenhum título na franquia.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-muted">
                <tr>
                  <th className="py-2">Título</th>
                  <th>Lançamento</th>
                  <th>Cronológica</th>
                  <th>Recomendada</th>
                  <th>Observação</th>
                  <th />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((r, index) => (
                  <tr key={r.titleId}>
                    <td className="py-2 pr-3">
                      <Link href={`/catalogo/${r.titleId}`} className="underline">
                        {r.title}
                      </Link>
                      {r.year && <span className="text-muted"> ({r.year})</span>}
                      {r.status === 'hidden' && (
                        <span className="text-xs text-warning"> oculto</span>
                      )}
                    </td>
                    {(['releaseOrder', 'chronologicalOrder', 'recommendedOrder'] as const).map(
                      (field) => (
                        <td key={field} className="pr-3">
                          <input
                            type="number"
                            min={1}
                            max={999}
                            aria-label={`${
                              field === 'releaseOrder'
                                ? 'Ordem de lançamento'
                                : field === 'chronologicalOrder'
                                  ? 'Ordem cronológica'
                                  : 'Ordem recomendada'
                            } de ${r.title}`}
                            value={r[field]}
                            disabled={!manage}
                            onChange={(e) => update(index, { [field]: e.target.value })}
                            className="w-20 rounded-lg border border-border bg-surface px-2 py-1"
                          />
                        </td>
                      ),
                    )}
                    <td className="pr-3">
                      <input
                        aria-label={`Observação de ${r.title}`}
                        value={r.note}
                        maxLength={300}
                        disabled={!manage}
                        onChange={(e) => update(index, { note: e.target.value })}
                        className="w-48 rounded-lg border border-border bg-surface px-2 py-1"
                      />
                    </td>
                    <td>
                      {manage && (
                        <Button
                          variant="ghost"
                          aria-label={`Tirar ${r.title} da franquia`}
                          onClick={() => setRows((rs) => rs.filter((_, i) => i !== index))}
                        >
                          Tirar
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {manage && (
          <div className="mt-4 space-y-4">
            <TitlePicker
              label="Adicionar título à franquia"
              exclude={rows.map((r) => r.titleId)}
              onPick={(t) =>
                setRows((rs) => [
                  ...rs,
                  {
                    titleId: t.id,
                    title: t.title,
                    year: t.year ?? null,
                    status: t.status,
                    releaseOrder: String(rs.length + 1),
                    chronologicalOrder: String(rs.length + 1),
                    recommendedOrder: '',
                    note: '',
                  },
                ])
              }
            />
            <Button onClick={saveTitles} disabled={busy}>
              Salvar títulos e ordens
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}
