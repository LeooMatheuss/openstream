'use client';

import { unwrap } from '@openstream/api-client';
import { Alert, Spinner } from '@openstream/ui';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { emptyLicense, LicenseForm, type LicenseInput } from '@/components/license-form';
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
  const params = useSearchParams();
  const titleId = params.get('titleId') ?? '';
  const channelId = titleId ? '' : (params.get('channelId') ?? '');
  const [titleName, setTitleName] = useState<string | null>(null);
  const [initial, setInitial] = useState<LicenseInput | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    unwrap(api.GET('/v1/admin/licenses/calendar'))
      .then((c) => setInitial(emptyLicense(c.today, c.region)))
      .catch((e) => setError(errorMessage(e)));
  }, []);

  useEffect(() => {
    if (titleId) {
      unwrap(api.GET('/v1/admin/catalog/titles/{id}', { params: { path: { id: titleId } } }))
        .then((t) => setTitleName(t.title))
        .catch((e) => setError(errorMessage(e)));
    } else if (channelId) {
      unwrap(api.GET('/v1/admin/live/channels/{id}', { params: { path: { id: channelId } } }))
        .then((c) => setTitleName(c.name))
        .catch((e) => setError(errorMessage(e)));
    }
  }, [titleId, channelId]);

  async function create(input: LicenseInput) {
    setBusy(true);
    setError(null);
    try {
      const subject = titleId ? { titleId } : { channelId };
      const license = await unwrap(
        api.POST('/v1/admin/licenses', { body: { ...input, ...subject } }),
      );
      router.push(`/licencas/${license.id}`);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  if (!titleId && !channelId) {
    return (
      <Alert tone="error">
        Escolha o título em Catálogo (ou o canal em Ao vivo) e use “Nova licença” na página dele.
      </Alert>
    );
  }
  return (
    <div className="space-y-6">
      <Link
        href={titleId ? `/catalogo/${titleId}` : `/ao-vivo/${channelId}`}
        className="text-sm text-muted hover:text-fg"
      >
        ← {titleId ? 'Voltar ao título' : 'Voltar ao canal'}
      </Link>
      <h1 className="text-2xl font-bold">Nova licença{titleName && `: ${titleName}`}</h1>
      <p className="max-w-3xl text-sm text-muted">
        A licença nasce como rascunho. Anexe os documentos, envie para revisão e aguarde a aprovação
        de outra pessoa com permissão de aprovar.
      </p>
      {error && <Alert tone="error">{error}</Alert>}
      {initial ? (
        <LicenseForm initial={initial} busy={busy} submitLabel="Criar rascunho" onSubmit={create} />
      ) : (
        !error && <Spinner />
      )}
    </div>
  );
}
