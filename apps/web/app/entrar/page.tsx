'use client';

import { ApiError, unwrap } from '@openstream/api-client';
import { Alert, Button, TextField } from '@openstream/ui';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { AuthShell } from '@/components/auth-shell';
import { api, safeNext } from '@/lib/api';
import { useErrorMessage } from '@/lib/use-error-message';

export default function LoginPage() {
  const t = useTranslations('auth');
  const errorMessage = useErrorMessage();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resent, setResent] = useState(false);
  const [notVerified, setNotVerified] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    setNotVerified(false);
    try {
      await unwrap(api.POST('/v1/auth/login', { body: { email, password } }));
      const next = new URLSearchParams(window.location.search).get('next');
      window.location.assign(safeNext(next));
    } catch (e) {
      setError(errorMessage(e));
      if (e instanceof ApiError && e.code === 'EMAIL_NOT_VERIFIED') setNotVerified(true);
      setLoading(false);
    }
  }

  async function resend() {
    await api.POST('/v1/auth/resend-verification', { body: { email } });
    setResent(true);
  }

  return (
    <AuthShell
      title={t('signInTitle')}
      footer={
        <>
          {t('newHere')}{' '}
          <Link href="/cadastro" className="font-semibold text-fg hover:underline">
            {t('createAccount')}
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {error && (
          <Alert tone="error">
            {error}
            {notVerified && !resent && (
              <button type="button" onClick={resend} className="mt-2 block font-semibold underline">
                {t('resendVerification')}
              </button>
            )}
          </Alert>
        )}
        {resent && <Alert tone="success">{t('resent')}</Alert>}
        <TextField
          label={t('email')}
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <TextField
          label={t('password')}
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <div className="text-right text-sm">
          <Link href="/esqueci-senha" className="text-muted hover:text-fg hover:underline">
            {t('forgotPassword')}
          </Link>
        </div>
        <Button type="submit" loading={loading} block>
          {t('signIn')}
        </Button>
      </form>
    </AuthShell>
  );
}
