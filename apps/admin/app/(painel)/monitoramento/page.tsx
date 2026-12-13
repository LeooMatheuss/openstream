'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Button, Card, Spinner } from '@openstream/ui';
import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage, formatDate } from '@/lib/api';

type Monitoring = Schemas['MonitoringDto'];

export default function MonitoringPage() {
  const [data, setData] = useState<Monitoring | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    unwrap(api.GET('/v1/admin/stats/playback'))
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e) => setError(errorMessage(e)));
  }, []);
  useEffect(() => {
    load();
    const timer = setInterval(load, 15_000);
    return () => clearInterval(timer);
  }, [load]);

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <h1 className="text-2xl font-bold">Monitoramento da reprodução</h1>
        <Button variant="ghost" onClick={load}>
          Atualizar
        </Button>
      </div>
      <p className="max-w-3xl text-sm text-muted">
        Reproduções em andamento, com a qualidade informada pelo player. Atualiza a cada 15
        segundos. Não mostra quem está assistindo.
      </p>
      {error && <Alert tone="error">{error}</Alert>}
      {!data ? (
        <Spinner />
      ) : (
        <>
          <div className="overflow-x-auto rounded-card border border-border">
            <table className="w-full text-left text-sm">
              <thead className="bg-surface text-xs uppercase text-muted">
                <tr>
                  <th className="px-4 py-3">Conteúdo</th>
                  <th className="px-4 py-3">Início</th>
                  <th className="px-4 py-3 text-right">Até começar</th>
                  <th className="px-4 py-3 text-right">Qualidade</th>
                  <th className="px-4 py-3 text-right">Travamentos</th>
                  <th className="px-4 py-3">Erro</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border tabular-nums">
                {data.sessions.map((s) => (
                  <tr key={s.id}>
                    <td className="px-4 py-3">
                      {s.subject.name}
                      <span className="text-muted">
                        {s.subject.kind === 'channel'
                          ? ' · ao vivo'
                          : s.seasonNumber
                            ? ` · T${s.seasonNumber}E${s.episodeNumber}`
                            : ''}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-muted">{formatDate(s.startedAt)}</td>
                    <td className="px-4 py-3 text-right">
                      {s.startupMs == null
                        ? '—'
                        : `${(s.startupMs / 1000).toLocaleString('pt-BR')} s`}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {s.height ? `${s.height}p` : '—'}
                      {s.bitrateKbps ? ` · ${s.bitrateKbps} kbps` : ''}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {s.rebufferCount}
                      {s.rebufferMs > 0 && ` (${(s.rebufferMs / 1000).toLocaleString('pt-BR')} s)`}
                    </td>
                    <td className="px-4 py-3">{s.errorCode ?? '—'}</td>
                  </tr>
                ))}
                {data.sessions.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-muted">
                      Ninguém assistindo agora.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <Card>
            <h2 className="font-semibold">Erros do player nas últimas 24 horas</h2>
            <ul className="mt-3 space-y-1 text-sm">
              {data.errors.map((e) => (
                <li key={e.code}>
                  <code>{e.code}</code> · {e.count} reprodução(ões) · último em{' '}
                  {formatDate(e.lastAt)}
                </li>
              ))}
              {data.errors.length === 0 && <li className="text-muted">Nenhum erro.</li>}
            </ul>
          </Card>
        </>
      )}
    </div>
  );
}
