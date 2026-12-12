'use client';

import { ApiError, unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Badge, Button, Card, Spinner, TextField } from '@openstream/ui';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, errorMessage } from '@/lib/api';
import { selectedProfile } from '@/lib/profile';

type Me = Schemas['MeDto'];
type Session = Schemas['SessionDto'];

const dateTime = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

export default function AccountPage() {
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    unwrap(api.GET('/v1/me'))
      .then(setMe)
      .catch((e) => setError(errorMessage(e)));
  }, []);

  if (error) return <Alert tone="error">{error}</Alert>;
  if (!me) return <Spinner />;

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <h1 className="text-3xl font-bold">Conta</h1>
      <AccountDetails me={me} onChange={setMe} />
      <PasswordForm />
      <Sessions />
      <DeleteAccount />
    </div>
  );
}

function AccountDetails({ me, onChange }: { me: Me; onChange: (me: Me) => void }) {
  const [displayName, setDisplayName] = useState(me.displayName);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      onChange(await unwrap(api.PATCH('/v1/me', { body: { displayName } })));
      setMessage({ tone: 'success', text: 'Dados atualizados.' });
    } catch (e) {
      setMessage({ tone: 'error', text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <h2 className="text-lg font-semibold">Dados da conta</h2>
      <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
        <dt className="text-muted">E-mail</dt>
        <dd>
          {me.email} {me.emailVerified && <Badge tone="success">confirmado</Badge>}
        </dd>
        <dt className="text-muted">Membro desde</dt>
        <dd>{new Date(me.createdAt).toLocaleDateString('pt-BR')}</dd>
      </dl>
      <form onSubmit={save} className="mt-5 flex flex-col gap-4 sm:flex-row sm:items-end">
        <div className="flex-1">
          <TextField
            label="Nome"
            maxLength={80}
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
          />
        </div>
        <Button
          type="submit"
          variant="secondary"
          loading={busy}
          disabled={displayName === me.displayName}
        >
          Salvar
        </Button>
      </form>
      {message && (
        <div className="mt-4">
          <Alert tone={message.tone}>{message.text}</Alert>
        </div>
      )}
    </Card>
  );
}

function PasswordForm() {
  const [currentPassword, setCurrent] = useState('');
  const [newPassword, setNew] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | string | null>(null);
  const [done, setDone] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setDone(false);
    try {
      await unwrap(api.POST('/v1/me/password', { body: { currentPassword, newPassword } }));
      setDone(true);
      setCurrent('');
      setNew('');
    } catch (e) {
      setError(e instanceof ApiError ? e : errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <h2 className="text-lg font-semibold">Senha</h2>
      <p className="mt-1 text-sm text-muted">
        Ao trocar a senha, as outras sessões são encerradas.
      </p>
      <form onSubmit={submit} className="mt-4 grid gap-4 sm:grid-cols-2" noValidate>
        <TextField
          label="Senha atual"
          type="password"
          autoComplete="current-password"
          value={currentPassword}
          onChange={(e) => setCurrent(e.target.value)}
        />
        <TextField
          label="Nova senha"
          type="password"
          autoComplete="new-password"
          value={newPassword}
          onChange={(e) => setNew(e.target.value)}
          errors={error instanceof ApiError ? error.fieldMessages('password') : []}
        />
        <div className="sm:col-span-2 flex flex-col gap-3">
          {error && <Alert tone="error">{typeof error === 'string' ? error : error.message}</Alert>}
          {done && <Alert tone="success">Senha alterada.</Alert>}
          <div>
            <Button
              type="submit"
              variant="secondary"
              loading={busy}
              disabled={!currentPassword || !newPassword}
            >
              Trocar senha
            </Button>
          </div>
        </div>
      </form>
    </Card>
  );
}

function Sessions() {
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    unwrap(api.GET('/v1/me/sessions'))
      .then(setSessions)
      .catch((e) => setError(errorMessage(e)));
  }, []);
  useEffect(load, [load]);

  async function revoke(id: string) {
    await unwrap(api.DELETE('/v1/me/sessions/{id}', { params: { path: { id } } })).catch((e) =>
      setError(errorMessage(e)),
    );
    load();
  }

  async function revokeOthers() {
    await unwrap(api.POST('/v1/me/sessions/revoke-others')).catch((e) => setError(errorMessage(e)));
    load();
  }

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Dispositivos conectados</h2>
        {sessions && sessions.length > 1 && (
          <Button variant="ghost" onClick={revokeOthers}>
            Sair dos outros dispositivos
          </Button>
        )}
      </div>
      {error && (
        <div className="mt-4">
          <Alert tone="error">{error}</Alert>
        </div>
      )}
      {!sessions ? (
        <div className="mt-4">
          <Spinner />
        </div>
      ) : (
        <ul className="mt-4 divide-y divide-border">
          {sessions.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div>
                <p className="font-medium">
                  {s.deviceName} {s.current && <Badge tone="success">este dispositivo</Badge>}
                </p>
                <p className="text-xs text-muted">
                  Último uso {dateTime.format(new Date(s.lastUsedAt))}
                  {s.ip ? ` · IP ${s.ip}` : ''}
                </p>
              </div>
              {!s.current && (
                <Button variant="ghost" onClick={() => revoke(s.id)}>
                  Encerrar
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function DeleteAccount() {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await unwrap(api.POST('/v1/me/deletion', { body: { password } }));
      selectedProfile.clear();
      window.location.assign('/');
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  return (
    <Card className="border-danger/40">
      <h2 className="text-lg font-semibold">Excluir conta</h2>
      <p className="mt-1 text-sm text-muted">
        Remove a conta, os perfis e os dados pessoais. Esta ação não pode ser desfeita.
      </p>
      {!open ? (
        <Button variant="danger" className="mt-4" onClick={() => setOpen(true)}>
          Quero excluir minha conta
        </Button>
      ) : (
        <form onSubmit={submit} className="mt-4 flex flex-col gap-4">
          {error && <Alert tone="error">{error}</Alert>}
          <TextField
            label="Confirme com sua senha"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <div className="flex gap-2">
            <Button type="submit" variant="danger" loading={busy} disabled={!password}>
              Excluir definitivamente
            </Button>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}
