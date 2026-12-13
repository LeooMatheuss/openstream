'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Card, Spinner } from '@openstream/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useAdmin } from '@/components/admin-context';
import { EffectiveStatus, formatDay } from '@/components/license-labels';
import { api, errorMessage, formatDate } from '@/lib/api';

type Dashboard = Schemas['DashboardDto'];
const pct = (n: number) => `${(n * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
const hours = (s: number) => (s / 3600).toLocaleString('pt-BR', { maximumFractionDigits: 1 });

function Stat({
  label,
  value,
  hint,
  href,
}: {
  label: string;
  value: string | number;
  hint?: string;
  href?: string;
}) {
  const body = (
    <>
      <p className="text-xs uppercase text-muted">{label}</p>
      <p className="mt-1 text-3xl font-bold tabular-nums">{value}</p>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </>
  );
  return (
    <div className="rounded-card border border-border bg-surface p-4">
      {href ? (
        <Link href={href} className="block hover:opacity-80">
          {body}
        </Link>
      ) : (
        body
      )}
    </div>
  );
}

/** Reproduções por dia: uma série, uma cor, dica ao passar o mouse e tabela equivalente. */
function PlaysChart({ series }: { series: Dashboard['series'] }) {
  const max = Math.max(1, ...series.map((d) => d.plays));
  return (
    <figure>
      <figcaption className="text-sm font-semibold">
        Reproduções por dia (últimos {series.length} dias)
      </figcaption>
      <div
        className="relative mt-3 h-40 border-b border-border"
        role="img"
        aria-label="Gráfico de reproduções por dia; tabela abaixo"
      >
        <span className="absolute -top-1 left-0 text-xs text-muted tabular-nums">{max}</span>
        <div className="flex h-full items-end gap-[2px] pl-8">
          {series.map((d) => (
            <div key={d.day} className="group relative flex h-full flex-1 items-end">
              <div
                className="w-full rounded-t-[4px] bg-accent group-hover:bg-accent-hover"
                style={{ height: `${(d.plays / max) * 100}%`, minHeight: d.plays ? 2 : 0 }}
              />
              <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded border border-border bg-surface-2 px-2 py-1 text-xs group-hover:block">
                {formatDay(d.day)}: {d.plays} reprodução(ões) · {d.activeUsers} conta(s) ativa(s)
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="mt-1 flex justify-between pl-8 text-xs text-muted">
        <span>{formatDay(series[0]?.day)}</span>
        <span>{formatDay(series.at(-1)?.day)}</span>
      </div>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-muted">Ver tabela</summary>
        <table className="mt-2 w-full max-w-lg text-left">
          <thead className="text-xs uppercase text-muted">
            <tr>
              <th className="py-1">Dia</th>
              <th className="py-1 text-right">Reproduções</th>
              <th className="py-1 text-right">Contas ativas</th>
              <th className="py-1 text-right">Cadastros</th>
              <th className="py-1 text-right">Horas</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {series.map((d) => (
              <tr key={d.day}>
                <td className="py-0.5">{formatDay(d.day)}</td>
                <td className="py-0.5 text-right">{d.plays}</td>
                <td className="py-0.5 text-right">{d.activeUsers}</td>
                <td className="py-0.5 text-right">{d.newUsers}</td>
                <td className="py-0.5 text-right">{hours(d.watchSeconds)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

function TopList({
  title,
  items,
  empty,
}: {
  title: string;
  items: Dashboard['topTitles'];
  empty: string;
}) {
  return (
    <Card>
      <h2 className="font-semibold">{title}</h2>
      <ol className="mt-3 space-y-1 text-sm">
        {items.map((t, i) => (
          <li key={t.id} className="flex justify-between gap-3">
            <span className="truncate">
              {i + 1}. {t.name}
            </span>
            <span className="shrink-0 text-muted tabular-nums">
              {t.plays} · {hours(t.watchSeconds)} h
            </span>
          </li>
        ))}
        {items.length === 0 && <li className="text-muted">{empty}</li>}
      </ol>
    </Card>
  );
}

export default function DashboardPage() {
  const admin = useAdmin();
  const router = useRouter();
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const allowed = admin.can('reports.read');

  useEffect(() => {
    if (!allowed) {
      // Sem estatísticas: vai para a primeira área que a pessoa pode abrir.
      const fallback = [
        ['moderation.read', '/moderacao'],
        ['users.read', '/usuarios'],
        ['catalog.read', '/catalogo'],
        ['live.read', '/ao-vivo'],
        ['licenses.read', '/licencas'],
      ].find(([p]) => admin.can(p!));
      router.replace(fallback?.[1] ?? '/configuracoes');
      return;
    }
    unwrap(api.GET('/v1/admin/stats/dashboard'))
      .then(setData)
      .catch((e) => setError(errorMessage(e)));
  }, [allowed, router]);

  if (error) return <Alert tone="error">{error}</Alert>;
  if (!data) return <Spinner />;
  const d = data;
  const last = d.series.at(-1);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Painel</h1>
        <p className="mt-1 text-sm text-muted">
          Hoje é {formatDay(d.today)} ({d.timeZone}). Os totais por dia são consolidados de hora em
          hora.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label="Assistindo agora"
          value={d.streamsNow.titles + d.streamsNow.channels}
          hint={`${d.streamsNow.titles} vídeo(s) · ${d.streamsNow.channels} ao vivo`}
          href="/monitoramento"
        />
        <Stat
          label="Reproduções hoje"
          value={last?.plays ?? 0}
          hint={`${last?.activeUsers ?? 0} conta(s) ativa(s)`}
        />
        <Stat
          label="Contas"
          value={d.users.total}
          hint={`${d.users.newInPeriod} nova(s) em ${d.days} dias`}
        />
        <Stat
          label="Denúncias pendentes"
          value={d.moderation.pending}
          hint={`${d.moderation.overdue} atrasada(s) · ${d.moderation.interim} retirada(s) cautelar(es)`}
          href="/moderacao"
        />
      </div>
      <Card>
        <PlaysChart series={d.series} />
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <TopList
          title={`Títulos mais vistos (${d.days} dias)`}
          items={d.topTitles}
          empty="Nenhuma reprodução no período."
        />
        <TopList
          title={`Canais mais vistos (${d.days} dias)`}
          items={d.topChannels}
          empty="Nenhuma audiência ao vivo no período."
        />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <h2 className="font-semibold">Qualidade (últimos {d.quality.days} dias)</h2>
          <dl className="mt-3 grid grid-cols-[1fr_auto] gap-y-1 text-sm">
            <dt className="text-muted">Reproduções</dt>
            <dd className="tabular-nums">{d.quality.plays}</dd>
            <dt className="text-muted">Tempo médio até começar</dt>
            <dd className="tabular-nums">
              {d.quality.avgStartupMs == null
                ? '—'
                : `${(d.quality.avgStartupMs / 1000).toLocaleString('pt-BR')} s`}
            </dd>
            <dt className="text-muted">Com travamento</dt>
            <dd className="tabular-nums">{pct(d.quality.rebufferRatio)}</dd>
            <dt className="text-muted">Com erro</dt>
            <dd className="tabular-nums">{pct(d.quality.errorRatio)}</dd>
          </dl>
        </Card>
        <Card>
          <h2 className="font-semibold">Licenças</h2>
          <ul className="mt-3 space-y-1 text-sm">
            {Object.entries(d.licensesByState).map(([state, n]) => (
              <li key={state} className="flex items-center justify-between">
                <EffectiveStatus status={state} />
                <span className="tabular-nums">{n}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm">
            <Link href="/licencas/pendencias" className="underline">
              Pendências
            </Link>
            : {d.licensePending.expiring} vencendo · {d.licensePending.reviewOverdue} revisão
            atrasada · {d.licensePending.inReview} em revisão
          </p>
        </Card>
        <Card>
          <h2 className="font-semibold">Canais com problema</h2>
          <ul className="mt-3 space-y-1 text-sm">
            {d.channelsAttention.map((c) => (
              <li key={c.id}>
                <Link href={`/ao-vivo/${c.id}`} className="underline">
                  {c.name}
                </Link>{' '}
                <span className="text-muted">
                  · {c.health === 'offline' ? 'fora do ar' : 'instável'} desde {formatDate(c.since)}
                </span>
              </li>
            ))}
            {d.channelsAttention.length === 0 && (
              <li className="text-muted">Todos os canais publicados no ar.</li>
            )}
          </ul>
        </Card>
      </div>
    </div>
  );
}
