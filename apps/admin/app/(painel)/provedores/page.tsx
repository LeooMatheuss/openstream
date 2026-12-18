'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Badge, Button, Card, Spinner } from '@openstream/ui';
import { useCallback, useEffect, useState } from 'react';
import { useAdmin } from '@/components/admin-context';
import { api, errorMessage } from '@/lib/api';

type Providers = Schemas['AdminProvidersDto'];
type Provider = Schemas['AdminProviderDto'];

/**
 * Serviços de streaming da região (ADR 0038): quantos títulos cada um tem, se aparece no site e em
 * que ordem. Os dados de disponibilidade vêm do TMDB (JustWatch) e não cobrem todos os serviços.
 */
export default function ProvidersPage() {
  const admin = useAdmin();
  const manage = admin.can('catalog.manage');
  const [data, setData] = useState<Providers | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const load = useCallback(() => {
    unwrap(api.GET('/v1/admin/catalog/providers'))
      .then(setData)
      .catch((e) => setMessage({ tone: 'error', text: errorMessage(e) }));
  }, []);
  useEffect(load, [load]);

  async function update(provider: Provider, body: Schemas['UpdateProviderDto'], success: string) {
    setBusy(provider.id);
    setMessage(null);
    try {
      const saved = await unwrap(
        api.PATCH('/v1/admin/catalog/providers/{id}', {
          params: { path: { id: provider.id } },
          body,
        }),
      );
      setData((d) =>
        d ? { ...d, items: d.items.map((p) => (p.id === saved.id ? saved : p)) } : d,
      );
      setMessage({ tone: 'success', text: success });
    } catch (e) {
      setMessage({ tone: 'error', text: errorMessage(e) });
    } finally {
      setBusy(null);
    }
  }

  function changePriority(provider: Provider) {
    const answer = window.prompt(
      `Ordem de "${provider.name}" (0 a 10000; menor aparece primeiro). Deixe em branco para seguir o TMDB.`,
      String(provider.displayPriority),
    );
    if (answer === null) return;
    const value = answer.trim();
    if (value !== '' && !/^\d{1,5}$/.test(value)) {
      setMessage({ tone: 'error', text: 'Informe um número de 0 a 10000.' });
      return;
    }
    void update(
      provider,
      { displayPriority: value === '' ? null : Number(value) },
      value === '' ? 'A ordem volta a seguir o TMDB.' : 'Ordem salva.',
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Provedores</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">
          Serviços de streaming na região {data?.region ?? ''}, com os dados de &ldquo;onde
          assistir&rdquo; do TMDB (JustWatch). Esses dados não cobrem todos os serviços. Um serviço
          oculto some da página dos títulos, dos filtros e da home; a mudança leva alguns minutos
          para chegar à busca.
        </p>
      </div>
      {message && <Alert tone={message.tone}>{message.text}</Alert>}
      {!data ? (
        !message && <Spinner />
      ) : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border text-xs uppercase text-muted">
              <tr>
                <th className="px-4 py-3">Serviço</th>
                <th className="px-4 py-3">Títulos disponíveis</th>
                <th className="px-4 py-3">Ordem</th>
                <th className="px-4 py-3">No site</th>
                {manage && <th className="px-4 py-3" />}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.items.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      {p.logoUrl ? (
                        <img src={p.logoUrl} alt="" className="size-6 rounded" loading="lazy" />
                      ) : null}
                      <span className="font-medium">{p.name}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3">{p.titles}</td>
                  <td className="px-4 py-3 text-muted">
                    {p.displayPriority}
                    {p.priorityCurated && ' (definida no painel)'}
                  </td>
                  <td className="px-4 py-3">
                    <Badge tone={p.enabled ? 'success' : 'warning'}>
                      {p.enabled ? 'Exibido' : 'Oculto'}
                    </Badge>
                  </td>
                  {manage && (
                    <td className="px-4 py-3 text-right">
                      <div className="flex justify-end gap-2">
                        <Button
                          variant="ghost"
                          disabled={busy !== null}
                          aria-label={`Mudar a ordem de ${p.name}`}
                          onClick={() => changePriority(p)}
                        >
                          Ordem
                        </Button>
                        <Button
                          variant="secondary"
                          disabled={busy !== null}
                          aria-label={`${p.enabled ? 'Ocultar' : 'Exibir'} ${p.name}`}
                          onClick={() =>
                            update(
                              p,
                              { enabled: !p.enabled },
                              p.enabled
                                ? `${p.name} oculto no site.`
                                : `${p.name} exibido no site.`,
                            )
                          }
                        >
                          {p.enabled ? 'Ocultar' : 'Exibir'}
                        </Button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
