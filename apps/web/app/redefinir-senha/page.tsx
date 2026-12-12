'use client';

import { ApiError, unwrap } from '@openstream/api-client';
import { Alert, Button, TextField } from '@openstream/ui';
import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AuthShell } from '@/components/auth-shell';
import { api, errorMessage, takeTokenFromHash } from '@/lib/api';

export default function ResetPasswordPage() {
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<ApiError | string | null>(null);
  const [done, setDone] = useState(false);

  const read = useRef(false);

  useEffect(() => {
    // O token é lido uma única vez (o modo estrito do React executa efeitos duas vezes em desenvolvimento).
    if (read.current) return;
    read.current = true;
    setToken(takeTokenFromHash());
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (password !== confirm) {
      setError('As senhas não coincidem.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await unwrap(api.POST('/v1/auth/reset-password', { body: { token: token!, password } }));
      setDone(true);
    } catch (e) {
      setError(e instanceof ApiError ? e : errorMessage(e));
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthShell title="Nova senha">
      {done ? (
        <>
          <Alert tone="success">
            Senha alterada. Por segurança, todas as sessões foram encerradas.
          </Alert>
          <Link href="/entrar" className="mt-6 inline-block text-sm font-semibold hover:underline">
            Entrar com a nova senha
          </Link>
        </>
      ) : token === null ? (
        <Alert tone="error">
          Link incompleto. Solicite um novo em{' '}
          <Link href="/esqueci-senha" className="underline">
            Esqueci minha senha
          </Link>
          .
        </Alert>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          {error && <Alert tone="error">{typeof error === 'string' ? error : error.message}</Alert>}
          <TextField
            label="Nova senha"
            type="password"
            autoComplete="new-password"
            required
            minLength={10}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            hint="Mínimo de 10 caracteres."
            errors={error instanceof ApiError ? error.fieldMessages('password') : []}
          />
          <TextField
            label="Confirme a nova senha"
            type="password"
            autoComplete="new-password"
            required
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
          <Button type="submit" loading={loading} disabled={!token} block>
            Salvar nova senha
          </Button>
        </form>
      )}
    </AuthShell>
  );
}
