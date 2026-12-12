'use client';

import { unwrap } from '@openstream/api-client';
import { Alert, Spinner } from '@openstream/ui';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { AuthShell } from '@/components/auth-shell';
import { api, errorMessage, takeTokenFromHash } from '@/lib/api';

type State = { status: 'loading' } | { status: 'ok' } | { status: 'error'; message: string };

export default function VerifyEmailPage() {
  const [state, setState] = useState<State>({ status: 'loading' });
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const token = takeTokenFromHash();
    if (!token) {
      setState({
        status: 'error',
        message: 'Link incompleto. Abra o link exatamente como recebido.',
      });
      return;
    }
    unwrap(api.POST('/v1/auth/verify-email', { body: { token } }))
      .then(() => setState({ status: 'ok' }))
      .catch((e) => setState({ status: 'error', message: errorMessage(e) }));
  }, []);

  return (
    <AuthShell title="Confirmação de e-mail">
      {state.status === 'loading' && <Spinner label="Confirmando…" />}
      {state.status === 'ok' && (
        <>
          <Alert tone="success">E-mail confirmado. Sua conta está ativa.</Alert>
          <Link
            href="/entrar"
            className="mt-6 inline-flex rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-white hover:bg-accent-hover"
          >
            Entrar
          </Link>
        </>
      )}
      {state.status === 'error' && (
        <>
          <Alert tone="error">{state.message}</Alert>
          <p className="mt-4 text-sm text-muted">
            Para receber um novo link, tente{' '}
            <Link href="/entrar" className="font-semibold text-fg hover:underline">
              entrar
            </Link>{' '}
            e escolha “Reenviar e-mail de confirmação”.
          </p>
        </>
      )}
    </AuthShell>
  );
}
