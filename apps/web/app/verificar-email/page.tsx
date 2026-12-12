'use client';

import { unwrap } from '@openstream/api-client';
import { Alert, Spinner } from '@openstream/ui';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { AuthShell } from '@/components/auth-shell';
import { api, takeTokenFromHash } from '@/lib/api';
import { useErrorMessage } from '@/lib/use-error-message';

type State = { status: 'loading' } | { status: 'ok' } | { status: 'error'; message: string };

export default function VerifyEmailPage() {
  const t = useTranslations('auth');
  const errorMessage = useErrorMessage();
  const [state, setState] = useState<State>({ status: 'loading' });
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const token = takeTokenFromHash();
    if (!token) {
      setState({
        status: 'error',
        message: t('incompleteLink'),
      });
      return;
    }
    unwrap(api.POST('/v1/auth/verify-email', { body: { token } }))
      .then(() => setState({ status: 'ok' }))
      .catch((e) => setState({ status: 'error', message: errorMessage(e) }));
  }, []);

  return (
    <AuthShell title={t('verifyTitle')}>
      {state.status === 'loading' && <Spinner label={t('verifying')} />}
      {state.status === 'ok' && (
        <>
          <Alert tone="success">{t('verified')}</Alert>
          <Link
            href="/entrar"
            className="mt-6 inline-flex rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-white hover:bg-accent-hover"
          >
            {t('signIn')}
          </Link>
        </>
      )}
      {state.status === 'error' && (
        <>
          <Alert tone="error">{state.message}</Alert>
          <p className="mt-4 text-sm text-muted">
            {t.rich('newLinkHelp', {
              link: (c) => (
                <Link href="/entrar" className="font-semibold text-fg hover:underline">
                  {c}
                </Link>
              ),
            })}
          </p>
        </>
      )}
    </AuthShell>
  );
}
