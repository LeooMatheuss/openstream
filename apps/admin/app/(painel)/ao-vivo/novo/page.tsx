'use client';

import { unwrap } from '@openstream/api-client';
import { Alert } from '@openstream/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ChannelForm, EMPTY_CHANNEL, type ChannelInput } from '@/components/channel-form';
import { api, errorMessage } from '@/lib/api';

export default function NewChannelPage() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create(input: ChannelInput) {
    setBusy(true);
    setError(null);
    try {
      const channel = await unwrap(api.POST('/v1/admin/live/channels', { body: input }));
      router.push(`/ao-vivo/${channel.id}`);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <Link href="/ao-vivo" className="text-sm text-muted hover:text-fg">
        ← Canais ao vivo
      </Link>
      <h1 className="text-2xl font-bold">Novo canal</h1>
      <p className="max-w-3xl text-sm text-muted">
        O canal nasce como rascunho. Depois de criado: gere a chave de envio (ou confira o HLS
        oficial), cadastre a licença que comprova a autorização de distribuição e publique.
      </p>
      {error && <Alert tone="error">{error}</Alert>}
      <ChannelForm
        initial={EMPTY_CHANNEL}
        busy={busy}
        submitLabel="Criar rascunho"
        onSubmit={create}
      />
    </div>
  );
}
