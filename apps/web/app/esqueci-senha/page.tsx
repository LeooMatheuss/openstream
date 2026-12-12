'use client';

import { unwrap } from '@openstream/api-client';
import { Alert, Button, TextField } from '@openstream/ui';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { AuthShell } from '@/components/auth-shell';
import { api } from '@/lib/api';
import { useErrorMessage } from '@/lib/use-error-message';

export default function ForgotPasswordPage() {
  const t = useTranslations('auth');
  const errorMessage = useErrorMessage();
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await unwrap(api.POST('/v1/auth/forgot-password', { body: { email } }));
      setDone(true);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthShell
      title={t('forgotTitle')}
      description={t('forgotDescription')}
      footer={
        <Link href="/entrar" className="font-semibold text-fg hover:underline">
          {t('backToSignIn')}
        </Link>
      }
    >
      {done ? (
        <Alert tone="success">
          {t.rich('forgotSent', { email, strong: (c) => <strong>{c}</strong> })}
        </Alert>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          {error && <Alert tone="error">{error}</Alert>}
          <TextField
            label={t('email')}
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <Button type="submit" loading={loading} block>
            {t('sendLink')}
          </Button>
        </form>
      )}
    </AuthShell>
  );
}
