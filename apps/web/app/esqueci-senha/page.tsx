'use client';

import { unwrap } from '@openstream/api-client';
import { Alert, Button, TextField } from '@openstream/ui';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { AuthShell } from '@/components/auth-shell';
import { api, errorMessage } from '@/lib/api';

export default function ForgotPasswordPage() {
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
      title="Redefinir senha"
      description="Informe o e-mail da conta. Enviaremos um link válido por 1 hora."
      footer={
        <Link href="/entrar" className="font-semibold text-fg hover:underline">
          Voltar para a entrada
        </Link>
      }
    >
      {done ? (
        <Alert tone="success">
          Se existir uma conta com <strong>{email}</strong>, você receberá o link em instantes.
        </Alert>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          {error && <Alert tone="error">{error}</Alert>}
          <TextField
            label="E-mail"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <Button type="submit" loading={loading} block>
            Enviar link
          </Button>
        </form>
      )}
    </AuthShell>
  );
}
