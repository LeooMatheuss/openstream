'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Button, Spinner, TextField } from '@openstream/ui';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { API_URL, api, errorMessage, formatDate } from '@/lib/api';

type Log = Schemas['AuditLogDto'];
interface Filters {
  action: string;
  entityType: string;
  entityId: string;
  actorUserId: string;
  from: string;
  to: string;
}
const EMPTY: Filters = {
  action: '',
  entityType: '',
  entityId: '',
  actorUserId: '',
  from: '',
  to: '',
};

function compact(filters: Filters) {
  return Object.fromEntries(
    Object.entries(filters).filter(([, v]) => v.trim()),
  ) as Partial<Filters>;
}

export default function AuditPage() {
  const [draft, setDraft] = useState<Filters>(EMPTY);
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [items, setItems] = useState<Log[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Permite links diretos, ex.: /auditoria?entityId=<id do usuário>
    const params = new URLSearchParams(window.location.search);
    const initial = { ...EMPTY, entityId: params.get('entityId') ?? '' };
    setDraft(initial);
    setFilters(initial);
  }, []);

  const fetchPage = useCallback(
    (before?: string) =>
      unwrap(
        api.GET('/v1/admin/audit-logs', {
          params: { query: { ...compact(filters), limit: 50, before } },
        }),
      ),
    [filters],
  );

  useEffect(() => {
    setItems(null);
    setError(null);
    fetchPage()
      .then((p) => {
        setItems(p.items);
        setCursor(p.nextCursor ?? null);
      })
      .catch((e) => setError(errorMessage(e)));
  }, [fetchPage]);

  async function loadMore() {
    if (!cursor) return;
    setLoadingMore(true);
    try {
      const p = await fetchPage(cursor);
      setItems((prev) => [...(prev ?? []), ...p.items]);
      setCursor(p.nextCursor ?? null);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoadingMore(false);
    }
  }

  function apply(event: FormEvent) {
    event.preventDefault();
    setFilters(draft);
  }

  const field = (key: keyof Filters, label: string, type = 'text') => (
    <div className="w-56">
      <TextField
        label={label}
        type={type}
        value={draft[key]}
        onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
      />
    </div>
  );

  return (
    <div>
      <h1 className="text-2xl font-bold">Auditoria</h1>
      <p className="mt-1 text-sm text-muted">
        Eventos de segurança e administração, do mais recente para o mais antigo.
      </p>
      <form onSubmit={apply} className="mt-6 flex flex-wrap items-end gap-3">
        {field('action', 'Ação (ex.: auth.login_failed)')}
        {field('entityType', 'Tipo de entidade')}
        {field('entityId', 'Id da entidade')}
        {field('actorUserId', 'Id de quem agiu')}
        {field('from', 'Desde', 'date')}
        {field('to', 'Até', 'date')}
        <Button type="submit" variant="secondary">
          Filtrar
        </Button>
        <Button
          variant="ghost"
          onClick={() => {
            setDraft(EMPTY);
            setFilters(EMPTY);
          }}
        >
          Limpar
        </Button>
        <a
          href={`${API_URL}/v1/admin/audit-logs/export?${new URLSearchParams(compact(filters) as Record<string, string>)}`}
          className="py-2 text-sm font-semibold text-accent-hover hover:underline"
        >
          Exportar CSV
        </a>
      </form>

      {error && (
        <div className="mt-6">
          <Alert tone="error">{error}</Alert>
        </div>
      )}
      {!items ? (
        <div className="mt-8">
          <Spinner />
        </div>
      ) : (
        <div className="mt-6 overflow-x-auto rounded-card border border-border">
          <table className="w-full text-left text-sm">
            <thead className="bg-surface text-xs uppercase text-muted">
              <tr>
                <th className="px-4 py-3">Quando</th>
                <th className="px-4 py-3">Ação</th>
                <th className="px-4 py-3">Quem</th>
                <th className="px-4 py-3">Entidade</th>
                <th className="px-4 py-3">Origem</th>
                <th className="px-4 py-3">Detalhes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {items.map((l) => (
                <tr key={l.id} className="align-top">
                  <td className="whitespace-nowrap px-4 py-3 text-muted">
                    {formatDate(l.occurredAt)}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs">{l.action}</td>
                  <td className="px-4 py-3">
                    {l.actorEmail ?? (l.actorUserId ? l.actorUserId : 'sistema/anônimo')}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {l.entityType}
                    {l.entityId && <div className="font-mono text-muted">{l.entityId}</div>}
                  </td>
                  <td className="px-4 py-3 text-xs text-muted">{l.ip ?? '—'}</td>
                  <td className="max-w-xs px-4 py-3">
                    {Object.keys(l.metadata).length > 0 && (
                      <pre className="whitespace-pre-wrap break-all text-xs text-muted">
                        {JSON.stringify(l.metadata, null, 1)}
                      </pre>
                    )}
                  </td>
                </tr>
              ))}
              {items.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-muted">
                    Nenhum evento encontrado.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {cursor && (
        <Button variant="secondary" className="mt-4" loading={loadingMore} onClick={loadMore}>
          Carregar mais
        </Button>
      )}
    </div>
  );
}
