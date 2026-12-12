'use client';

import { ApiError, unwrap } from '@openstream/api-client';
import { Alert, Button, TextField } from '@openstream/ui';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { AuthShell } from '@/components/auth-shell';
import { api, errorMessage, safeNext } from '@/lib/api';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<ApiError | string | null>(null);
  const [resent, setResent] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await unwrap(api.POST('/v1/auth/login', { body: { email, password } }));
      const next = new URLSearchParams(window.location.search).get('next');
      window.location.assign(safeNext(next));
    } catch (e) {
      setError(e instanceof ApiError ? e : errorMessage(e));
      setLoading(false);
    }
  }

  async function resend() {
    await api.POST('/v1/auth/resend-verification', { body: { email } });
    setResent(true);
  }

  const notVerified = error instanceof ApiError && error.code === 'EMAIL_NOT_VERIFIED';

  return (
    <AuthShell
      title="Entrar"
      footer={
        <>
          Novo por aqui?{' '}
          <Link href="/cadastro" className="font-semibold text-fg hover:underline">
            Criar conta
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {error && (
          <Alert tone="error">
            {typeof error === 'string' ? error : error.message}
            {notVerified && !resent && (
              <button type="button" onClick={resend} className="mt-2 block font-semibold underline">
                Reenviar e-mail de confirmação
              </button>
            )}
          </Alert>
        )}
        {resent && (
          <Alert tone="success">Se a conta precisar de confirmação, enviamos um novo link.</Alert>
        )}
        <TextField
          label="E-mail"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <TextField
          label="Senha"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <div className="text-right text-sm">
          <Link href="/esqueci-senha" className="text-muted hover:text-fg hover:underline">
            Esqueci minha senha
          </Link>
        </div>
        <Button type="submit" loading={loading} block>
          Entrar
        </Button>
      </form>
    </AuthShell>
  );
}
