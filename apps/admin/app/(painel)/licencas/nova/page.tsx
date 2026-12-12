'use client';

import { unwrap } from '@openstream/api-client';
import { Alert, Spinner } from '@openstream/ui';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { EMPTY_LICENSE, LicenseForm, type LicenseInput } from '@/components/license-form';
import { api, errorMessage } from '@/lib/api';

export default function NewLicensePage() {
  return (
    <Suspense fallback={<Spinner />}>
      <NewLicense />
    </Suspense>
  );
}

function NewLicense() {
  const router = useRouter();
  const titleId = useSearchParams().get('titleId') ?? '';
  const [titleName, setTitleName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!titleId) return;
    unwrap(api.GET('/v1/admin/catalog/titles/{id}', { params: { path: { id: titleId } } }))
      .then((t) => setTitleName(t.title))
      .catch((e) => setError(errorMessage(e)));
  }, [titleId]);

  async function create(input: LicenseInput) {
    setBusy(true);
    setError(null);
    try {
      const license = await unwrap(api.POST('/v1/admin/licenses', { body: { ...input, titleId } }));
      router.push(`/licencas/${license.id}`);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  if (!titleId) {
    return (
      <Alert tone="error">Escolha o título em Catálogo e use “Nova licença” na página dele.</Alert>
    );
  }
  return (
    <div className="space-y-6">
      <Link href={`/catalogo/${titleId}`} className="text-sm text-muted hover:text-fg">
        ← Voltar ao título
      </Link>
      <h1 className="text-2xl font-bold">Nova licença{titleName && `: ${titleName}`}</h1>
      <p className="max-w-3xl text-sm text-muted">
        A licença nasce como rascunho. Anexe os documentos, envie para revisão e aguarde a aprovação
        de outra pessoa com permissão de aprovar.
      </p>
      {error && <Alert tone="error">{error}</Alert>}
      <LicenseForm
        initial={EMPTY_LICENSE}
        busy={busy}
        submitLabel="Criar rascunho"
        onSubmit={create}
      />
    </div>
  );
}
