'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Badge, Button, Card, Spinner } from '@openstream/ui';
import { useCallback, useEffect, useState } from 'react';
import { useAdmin } from '@/components/admin-context';
import { api, errorMessage, formatDate } from '@/lib/api';

type Kind = Schemas['TriggerSyncDto']['kind'];

const SYNCS: { kind: Kind; label: string; description: string; tmdb?: boolean }[] = [
  {
    kind: 'tmdb-lists',
    label: 'Listas do TMDB',
    description: 'Populares e mais bem avaliados (diária).',
    tmdb: true,
  },
  {
    kind: 'tmdb-changes',
    label: 'Alterações do TMDB',
    description: 'Atualiza títulos já no catálogo (diária).',
    tmdb: true,
  },
  {
    kind: 'tmdb-reference',
    label: 'Gêneros e serviços',
    description: 'Listas de referência do TMDB (diária).',
    tmdb: true,
  },
  {
    kind: 'internet-archive',
    label: 'Internet Archive',
    description: 'Acervo de filmes com licença aberta (semanal).',
  },
  { kind: 'wikidata', label: 'Wikidata', description: 'Ligações e indícios de direitos (diária).' },
  {
    kind: 'anilist',
    label: 'AniList',
    description: 'Liga animes novos e atualiza temporadas, estúdios e vozes (a cada 6 horas).',
  },
  {
    kind: 'offers',
    label: 'Onde assistir',
    description:
      'Reverifica no TMDB as ofertas mais antigas, começando pelos títulos mais procurados (a cada hora).',
    tmdb: true,
  },
  {
    kind: 'search-reindex',
    label: 'Reindexar busca',
    description: 'Recria o índice do Meilisearch a partir do banco.',
  },
];

const RUN_LABELS: Record<string, string> = Object.fromEntries(SYNCS.map((s) => [s.kind, s.label]));
const STATUS_TONE = { running: 'info', succeeded: 'success', failed: 'error' } as const;
const STATUS_LABEL = { running: 'Em andamento', succeeded: 'Concluída', failed: 'Falhou' } as const;

export default function SyncPage() {
  const admin = useAdmin();
  const [overview, setOverview] = useState<Schemas['SyncOverviewDto'] | null>(null);
  const [message, setMessage] = useState<{
    tone: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  const load = useCallback(() => {
    unwrap(api.GET('/v1/admin/catalog/sync'))
      .then(setOverview)
      .catch((e) => setMessage({ tone: 'error', text: errorMessage(e) }));
  }, []);
  useEffect(() => {
    load();
    const timer = setInterval(load, 10_000);
    return () => clearInterval(timer);
  }, [load]);

  async function trigger(kind: Kind) {
    setMessage(null);
    try {
      const { queued } = await unwrap(api.POST('/v1/admin/catalog/sync', { body: { kind } }));
      setMessage(
        queued
          ? { tone: 'success', text: 'Sincronização enfileirada. O worker a executa em instantes.' }
          : { tone: 'info', text: 'Esta sincronização já foi enfileirada há menos de um minuto.' },
      );
      load();
    } catch (e) {
      setMessage({ tone: 'error', text: errorMessage(e) });
    }
  }

  if (!overview) return message ? <Alert tone="error">{message.text}</Alert> : <Spinner />;
  const queue = new Map<string, Record<string, number>>();
  for (const q of overview.queue) queue.set(q.type, { ...queue.get(q.type), [q.status]: q.count });

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Sincronização</h1>
      {!overview.tmdbConfigured && (
        <Alert tone="warning">
          O TMDB não está configurado: defina TMDB_API_TOKEN no servidor para importar títulos e
          informações de onde assistir. Internet Archive e Wikidata funcionam sem chave.
        </Alert>
      )}
      {message && <Alert tone={message.tone}>{message.text}</Alert>}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {SYNCS.map((s) => (
          <Card key={s.kind}>
            <h2 className="font-semibold">{s.label}</h2>
            <p className="mt-1 text-sm text-muted">{s.description}</p>
            {admin.can('catalog.manage') && (
              <Button
                className="mt-3"
                variant="secondary"
                disabled={Boolean(s.tmdb) && !overview.tmdbConfigured}
                onClick={() => trigger(s.kind)}
              >
                Executar agora
              </Button>
            )}
          </Card>
        ))}
      </div>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Fila de tarefas</h2>
        {queue.size === 0 ? (
          <p className="text-sm text-muted">Fila vazia.</p>
        ) : (
          <table className="w-full max-w-3xl text-left text-sm">
            <thead className="text-xs uppercase text-muted">
              <tr>
                <th className="py-2">Tarefa</th>
                <th>Na fila</th>
                <th>Executando</th>
                <th>Concluídas</th>
                <th>Falharam</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {[...queue.entries()].map(([type, counts]) => (
                <tr key={type}>
                  <td className="py-2 font-mono text-xs">{type}</td>
                  <td>{counts.queued ?? 0}</td>
                  <td>{counts.running ?? 0}</td>
                  <td>{counts.succeeded ?? 0}</td>
                  <td className={counts.failed ? 'text-danger' : ''}>{counts.failed ?? 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Execuções recentes</h2>
        <div className="overflow-x-auto rounded-card border border-border">
          <table className="w-full text-left text-sm">
            <thead className="bg-surface text-xs uppercase text-muted">
              <tr>
                <th className="px-4 py-3">Sincronização</th>
                <th className="px-4 py-3">Situação</th>
                <th className="px-4 py-3">Início</th>
                <th className="px-4 py-3">Resultado</th>
                <th className="px-4 py-3">Disparada por</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {overview.runs.map((r) => (
                <tr key={r.id}>
                  <td className="px-4 py-3">{RUN_LABELS[r.kind] ?? r.kind}</td>
                  <td className="px-4 py-3">
                    <Badge tone={STATUS_TONE[r.status as keyof typeof STATUS_TONE] ?? 'info'}>
                      {STATUS_LABEL[r.status as keyof typeof STATUS_LABEL] ?? r.status}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 text-muted">{formatDate(r.startedAt)}</td>
                  <td className="px-4 py-3 text-xs text-muted">
                    {r.error ??
                      (Object.entries(r.stats)
                        .map(([k, v]) => `${k}: ${v}`)
                        .join(' · ') ||
                        '—')}
                  </td>
                  <td className="px-4 py-3 text-muted">{r.triggeredBy ?? 'agendada'}</td>
                </tr>
              ))}
              {overview.runs.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-muted">
                    Nenhuma execução ainda.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {overview.failures.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Falhas recentes</h2>
          <ul className="space-y-2 text-sm">
            {overview.failures.map((f) => (
              <li key={f.id} className="rounded-card border border-danger/40 bg-danger/10 p-3">
                <p className="font-mono text-xs">
                  {f.type} {JSON.stringify(f.payload)}
                </p>
                <p className="mt-1">{f.error}</p>
                <p className="text-xs text-muted">
                  {f.attempts} tentativa(s) · {formatDate(f.finishedAt)}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
