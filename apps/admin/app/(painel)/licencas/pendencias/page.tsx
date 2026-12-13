'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Card, Spinner } from '@openstream/ui';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { formatDay, LicenseStatus } from '@/components/license-labels';
import { api, errorMessage } from '@/lib/api';

type Pending = Schemas['LicensePendingDto'];
type Item = Schemas['PendingLicenseDto'];

function Section({ title, hint, items }: { title: string; hint: string; items: Item[] }) {
  return (
    <Card>
      <h2 className="font-semibold">
        {title} <span className="text-muted">({items.length})</span>
      </h2>
      <p className="mt-1 text-sm text-muted">{hint}</p>
      <ul className="mt-3 divide-y divide-border text-sm">
        {items.map((l) => (
          <li key={l.id} className="flex flex-wrap items-center gap-3 py-2">
            <Link href={`/licencas/${l.id}`} className="font-medium hover:underline">
              {l.subject.name}
            </Link>
            <span className="text-muted">
              {l.subject.kind === 'channel' ? 'canal ao vivo · ' : ''}
              {l.licensor}
            </span>
            <LicenseStatus status={l.status} />
            <span className="text-muted">
              Vigência até {l.validUntil ? formatDay(l.validUntil) : 'sem fim'} · revisão em{' '}
              {formatDay(l.reviewDueOn)}
            </span>
          </li>
        ))}
        {items.length === 0 && <li className="py-2 text-muted">Nada pendente.</li>}
      </ul>
    </Card>
  );
}

export default function LicensePendingPage() {
  const [data, setData] = useState<Pending | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    unwrap(api.GET('/v1/admin/licenses/pending'))
      .then(setData)
      .catch((e) => setError(errorMessage(e)));
  }, []);

  if (error) return <Alert tone="error">{error}</Alert>;
  if (!data) return <Spinner />;
  return (
    <div className="space-y-6">
      <Link href="/licencas" className="text-sm text-muted hover:text-fg">
        ← Licenças
      </Link>
      <h1 className="text-2xl font-bold">Pendências de licenças</h1>
      <p className="text-sm text-muted">
        Calculado agora, com a data de hoje na instância ({formatDay(data.today)}).
      </p>
      <Section
        title={`Vencendo em ${data.expiringWithinDays} dias`}
        hint="Ao vencer, o conteúdo deixa de ser reproduzido. Renove ou cadastre a nova licença antes."
        items={data.expiring}
      />
      <Section
        title="Revisão atrasada"
        hint="A data de revisão já passou: confira a licença de novo."
        items={data.reviewOverdue}
      />
      <Section
        title="Suspensas"
        hint="Não reproduzem até a suspensão ser desfeita."
        items={data.suspended}
      />
      <Section
        title="Aguardando revisão"
        hint="Precisam da aprovação de outra pessoa."
        items={data.inReview}
      />
    </div>
  );
}
