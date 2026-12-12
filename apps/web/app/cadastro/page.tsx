'use client';

import { ApiError, unwrap } from '@openstream/api-client';
import { Alert, Button, TextField } from '@openstream/ui';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { AuthShell } from '@/components/auth-shell';
import { api } from '@/lib/api';
import { useErrorMessage } from '@/lib/use-error-message';

export default function RegisterPage() {
  const t = useTranslations('auth');
  const errorMessage = useErrorMessage();
  const [form, setForm] = useState({ displayName: '', email: '', password: '' });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<ApiError | string | null>(null);
  const [done, setDone] = useState(false);

  const set = (field: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [field]: e.target.value }));
  const fieldErrors = (field: string) =>
    error instanceof ApiError ? error.fieldMessages(field) : [];

  async function submit(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await unwrap(api.POST('/v1/auth/register', { body: form }));
      setDone(true);
    } catch (e) {
      setError(e instanceof ApiError ? e : errorMessage(e));
    } finally {
      setLoading(false);
    }
  }

  if (done) {
    return (
      <AuthShell title={t('confirmTitle')}>
        <Alert tone="success">
          {t.rich('confirmSent', { email: form.email, strong: (c) => <strong>{c}</strong> })}
        </Alert>
        <Link href="/entrar" className="mt-6 inline-block text-sm font-semibold hover:underline">
          {t('goToSignIn')}
        </Link>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title={t('createAccountTitle')}
      description={t('createAccountDescription')}
      footer={
        <>
          {t('haveAccount')}{' '}
          <Link href="/entrar" className="font-semibold text-fg hover:underline">
            {t('signIn')}
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {error && (
          <Alert tone="error">{typeof error === 'string' ? error : errorMessage(error)}</Alert>
        )}
        <TextField
          label={t('name')}
          autoComplete="name"
          required
          maxLength={80}
          value={form.displayName}
          onChange={set('displayName')}
          errors={fieldErrors('displayName')}
        />
        <TextField
          label={t('email')}
          type="email"
          autoComplete="email"
          required
          value={form.email}
          onChange={set('email')}
          errors={fieldErrors('email')}
        />
        <TextField
          label={t('password')}
          type="password"
          autoComplete="new-password"
          required
          minLength={10}
          value={form.password}
          onChange={set('password')}
          hint={t('passwordHint')}
          errors={fieldErrors('password')}
        />
        <p className="text-xs text-muted">{t('privacyNotice')}</p>
        <Button type="submit" loading={loading} block>
          {t('createAccount')}
        </Button>
      </form>
    </AuthShell>
  );
}
