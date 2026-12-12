'use client';

import { ApiError, unwrap } from '@openstream/api-client';
import { Alert, Button, TextField } from '@openstream/ui';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { AuthShell } from '@/components/auth-shell';
import { api, errorMessage } from '@/lib/api';

export default function RegisterPage() {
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
      <AuthShell title="Confirme seu e-mail">
        <Alert tone="success">
          Enviamos um link de confirmação para <strong>{form.email}</strong>. Abra o e-mail para
          ativar a conta. O link vale por 24 horas.
        </Alert>
        <Link href="/entrar" className="mt-6 inline-block text-sm font-semibold hover:underline">
          Ir para a entrada
        </Link>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Criar conta"
      description="Gratuita. Você poderá criar perfis para cada pessoa da casa."
      footer={
        <>
          Já tem conta?{' '}
          <Link href="/entrar" className="font-semibold text-fg hover:underline">
            Entrar
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {error && <Alert tone="error">{typeof error === 'string' ? error : error.message}</Alert>}
        <TextField
          label="Nome"
          autoComplete="name"
          required
          maxLength={80}
          value={form.displayName}
          onChange={set('displayName')}
          errors={fieldErrors('displayName')}
        />
        <TextField
          label="E-mail"
          type="email"
          autoComplete="email"
          required
          value={form.email}
          onChange={set('email')}
          errors={fieldErrors('email')}
        />
        <TextField
          label="Senha"
          type="password"
          autoComplete="new-password"
          required
          minLength={10}
          value={form.password}
          onChange={set('password')}
          hint="Mínimo de 10 caracteres. Uma frase com várias palavras é forte e fácil de lembrar."
          errors={fieldErrors('password')}
        />
        <p className="text-xs text-muted">
          Ao criar a conta, você concorda com o tratamento dos seus dados conforme a política de
          privacidade do serviço.
        </p>
        <Button type="submit" loading={loading} block>
          Criar conta
        </Button>
      </form>
    </AuthShell>
  );
}
