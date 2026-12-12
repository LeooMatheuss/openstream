'use client';

import { unwrap } from '@openstream/api-client';
import { Alert, Button, Logo, TextField } from '@openstream/ui';
import { useState, type FormEvent } from 'react';
import { api, errorMessage } from '@/lib/api';

export default function AdminLoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const session = await unwrap(
        api.POST('/v1/auth/login', {
          body: { email, password, deviceName: 'Painel administrativo' },
        }),
      );
      if (!session.user.permissions.includes('admin.access')) {
        await api.POST('/v1/auth/logout');
        setError('Esta conta não tem acesso ao painel administrativo.');
        setLoading(false);
        return;
      }
      window.location.assign('/usuarios');
    } catch (e) {
      setError(errorMessage(e));
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-dvh items-center justify-center px-4">
      <form
        onSubmit={submit}
        className="flex w-full max-w-sm flex-col gap-4 rounded-card border border-border bg-surface p-8"
        noValidate
      >
        <Logo subtitle="Admin" className="text-xl" />
        <h1 className="text-lg font-semibold">Entrar no painel</h1>
        {error && <Alert tone="error">{error}</Alert>}
        <TextField
          label="E-mail"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <TextField
          label="Senha"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <Button type="submit" loading={loading} block>
          Entrar
        </Button>
      </form>
    </main>
  );
}
