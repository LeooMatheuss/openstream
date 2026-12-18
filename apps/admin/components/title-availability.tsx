'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Badge, Button, Card, Spinner } from '@openstream/ui';
import { useCallback, useEffect, useState } from 'react';
import { OFFER_STATE_LABELS, OFFER_TYPE_LABELS } from '@/components/catalog-labels';
import { api, errorMessage, formatDate } from '@/lib/api';

type Availability = Schemas['TitleAvailabilityDto'];

/** "Onde assistir" do título no painel: ofertas com estado, última verificação e histórico. */
export function TitleAvailability({ titleId, manage }: { titleId: string; manage: boolean }) {
  const [data, setData] = useState<Availability | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{
    tone: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  const load = useCallback(() => {
    unwrap(
      api.GET('/v1/admin/catalog/titles/{id}/availability', { params: { path: { id: titleId } } }),
    )
      .then(setData)
      .catch((e) => setMessage({ tone: 'error', text: errorMessage(e) }));
  }, [titleId]);
  useEffect(load, [load]);

  async function check() {
    setBusy(true);
    setMessage(null);
    try {
      const result = await unwrap(
        api.POST('/v1/admin/catalog/titles/{id}/availability/check', {
          params: { path: { id: titleId } },
        }),
      );
      setData(result.availability);
      setMessage(
        result.changed
          ? { tone: 'success', text: 'Verificado: a disponibilidade mudou.' }
          : { tone: 'info', text: 'Verificado: nada mudou.' },
      );
    } catch (e) {
      setMessage({ tone: 'error', text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <section aria-labelledby="disponibilidade" className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="disponibilidade" className="font-semibold">
              Onde assistir
            </h2>
            {data && (
              <p className="mt-1 text-sm text-muted">
                Região {data.region} · última verificação: {formatDate(data.checkedAt)}. Ofertas sem
                verificação há mais de 14 dias aparecem como não confirmadas.
              </p>
            )}
          </div>
          {manage && data?.canCheck && (
            <Button variant="secondary" loading={busy} disabled={busy} onClick={check}>
              Verificar agora
            </Button>
          )}
        </div>
        {message && <Alert tone={message.tone}>{message.text}</Alert>}
        {!data ? (
          !message && <Spinner />
        ) : (
          <>
            {data.offers.length === 0 ? (
              <p className="text-sm text-muted">Nenhuma oferta conhecida.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-xs uppercase text-muted">
                    <tr>
                      <th className="py-2 pr-4">Serviço</th>
                      <th className="py-2 pr-4">Tipo</th>
                      <th className="py-2 pr-4">Estado</th>
                      <th className="py-2 pr-4">Desde</th>
                      <th className="py-2 pr-4">Verificada em</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {data.offers.map((o) => {
                      const state =
                        OFFER_STATE_LABELS[o.state as keyof typeof OFFER_STATE_LABELS] ??
                        OFFER_STATE_LABELS.available;
                      return (
                        <tr key={`${o.providerId}:${o.type}:${o.link}`}>
                          <td className="py-2 pr-4">
                            <a href={o.link} target="_blank" rel="noreferrer" className="underline">
                              {o.provider}
                            </a>
                            {!o.providerEnabled && (
                              <span className="ml-2 text-xs text-muted">(oculto no site)</span>
                            )}
                          </td>
                          <td className="py-2 pr-4 text-muted">
                            {OFFER_TYPE_LABELS[o.type] ?? o.type}
                          </td>
                          <td className="py-2 pr-4">
                            <Badge tone={state.tone}>{state.label}</Badge>
                          </td>
                          <td className="py-2 pr-4 text-muted">{formatDate(o.since)}</td>
                          <td className="py-2 pr-4 text-muted">{formatDate(o.checkedAt)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <div>
              <h3 className="text-sm font-medium">Histórico</h3>
              {data.history.length === 0 ? (
                <p className="mt-1 text-sm text-muted">Nenhuma entrada ou saída registrada.</p>
              ) : (
                <ul className="mt-2 space-y-1 text-sm" aria-label="Histórico de disponibilidade">
                  {data.history.map((h, i) => (
                    <li key={`${h.at}:${h.providerId}:${h.type}:${i}`}>
                      <span className="text-muted">{formatDate(h.at)}</span> —{' '}
                      {h.change === 'added' ? 'Entrou em' : 'Saiu de'} {h.provider} (
                      {OFFER_TYPE_LABELS[h.type] ?? h.type})
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
      </section>
    </Card>
  );
}
