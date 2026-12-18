'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Badge, Spinner } from '@openstream/ui';
import { useEffect, useState } from 'react';
import { api, errorMessage, formatDate } from '@/lib/api';

type Integration = Schemas['IntegrationDto'];

const NAMES: Record<string, string> = {
  tmdb: 'TMDB (metadados)',
  wikidata: 'Wikidata (direitos e identificadores)',
  internet_archive: 'Internet Archive (acervo)',
  anilist: 'AniList (animes)',
  search: 'Meilisearch (busca)',
  storage: 'Armazenamento S3',
  smtp: 'E-mail (SMTP)',
};

const STATE = {
  ok: { tone: 'success', label: 'Funcionando' },
  degraded: { tone: 'warning', label: 'Com falhas' },
  down: { tone: 'error', label: 'Fora do ar' },
  not_configured: { tone: 'info', label: 'Não configurado' },
} as const;

export default function IntegrationsPage() {
  const [items, setItems] = useState<Integration[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    unwrap(api.GET('/v1/admin/integrations'))
      .then(setItems)
      .catch((e) => setError(errorMessage(e)));
  }, []);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Integrações</h1>
      <p className="max-w-3xl text-sm text-muted">
        Somente leitura. Endereços e credenciais ficam nas variáveis de ambiente do servidor.
        Serviços internos são testados agora; fontes externas mostram a última sincronização.
      </p>
      <Alert tone="info">
        Os termos do TMDB e do AniList permitem o uso gratuito só para fins não comerciais. Uma
        instância comercial precisa de autorização dessas fontes (ou de desligá-las: sem token do
        TMDB e com <code>ANILIST_ENABLED=false</code>).
      </Alert>
      {error && <Alert tone="error">{error}</Alert>}
      {!items ? (
        <Spinner />
      ) : (
        <div className="overflow-x-auto rounded-card border border-border">
          <table className="w-full text-left text-sm">
            <thead className="bg-surface text-xs uppercase text-muted">
              <tr>
                <th className="px-4 py-3">Integração</th>
                <th className="px-4 py-3">Situação</th>
                <th className="px-4 py-3">Endereço</th>
                <th className="px-4 py-3">Detalhes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {items.map((i) => {
                const s = STATE[i.state as keyof typeof STATE] ?? {
                  tone: 'info' as const,
                  label: i.state,
                };
                return (
                  <tr key={i.key}>
                    <td className="px-4 py-3 font-medium">{NAMES[i.key] ?? i.key}</td>
                    <td className="px-4 py-3">
                      <Badge tone={s.tone}>{s.label}</Badge>
                    </td>
                    <td className="px-4 py-3 text-muted">
                      <code>{i.endpoint ?? '—'}</code>
                    </td>
                    <td className="px-4 py-3 text-muted">
                      {i.lastRun ? (
                        <>
                          Última execução ({i.lastRun.kind}): {formatDate(i.lastRun.startedAt)} ·{' '}
                          {i.lastRun.status === 'succeeded'
                            ? 'concluída'
                            : i.lastRun.status === 'failed'
                              ? 'falhou'
                              : 'em andamento'}
                          {i.lastRun.error && <p className="text-xs">{i.lastRun.error}</p>}
                        </>
                      ) : (
                        (i.detail ?? '—')
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
