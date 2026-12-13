'use client';

import { unwrap } from '@openstream/api-client';
import { Alert, Spinner } from '@openstream/ui';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { AuthShell } from '@/components/auth-shell';
import { api, takeTokenFromHash } from '@/lib/api';
import { useErrorMessage } from '@/lib/use-error-message';

type State = { status: 'loading' } | { status: 'ok' } | { status: 'error'; message: string };

export default function ConfirmTakedownPage() {
  const t = useTranslations('takedown');
  const errorMessage = useErrorMessage();
  const [state, setState] = useState<State>({ status: 'loading' });
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const token = takeTokenFromHash();
    if (!token) {
      setState({ status: 'error', message: t('incompleteLink') });
      return;
    }
    unwrap(api.POST('/v1/takedown-requests/confirm', { body: { token } }))
      .then(() => setState({ status: 'ok' }))
      .catch((e) => setState({ status: 'error', message: errorMessage(e) }));
  }, []);

  return (
    <AuthShell title={t('confirmTitle')}>
      {state.status === 'loading' && <Spinner label={t('confirming')} />}
      {state.status === 'ok' && <Alert tone="success">{t('confirmed')}</Alert>}
      {state.status === 'error' && <Alert tone="error">{state.message}</Alert>}
    </AuthShell>
  );
}
