'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Button, Card, Checkbox, Spinner, TextField } from '@openstream/ui';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useAdmin } from '@/components/admin-context';
import { StatusBadge } from '@/components/status-badge';
import { api, errorMessage, formatDate } from '@/lib/api';

type User = Schemas['AdminUserDetailDto'];
type Role = Schemas['RoleDto'];

export default function UserDetailPage() {
  const { id } = useParams<{ id: string }>();
  const admin = useAdmin();
  const [user, setUser] = useState<User | null>(null);
  const [roles, setRoles] = useState<Role[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [u, r] = await Promise.all([
        unwrap(api.GET('/v1/admin/users/{id}', { params: { path: { id } } })),
        unwrap(api.GET('/v1/admin/roles')),
      ]);
      setUser(u);
      setRoles(r);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(action: () => Promise<unknown>, message: string) {
    setError(null);
    setNotice(null);
    try {
      await action();
      setNotice(message);
      await load();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  if (!user) return error ? <Alert tone="error">{error}</Alert> : <Spinner />;
  const isSelf = user.id === admin.id;

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <Link href="/usuarios" className="text-sm text-muted hover:text-fg">
        ← Usuários
      </Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">{user.displayName}</h1>
        <StatusBadge status={user.status} />
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {notice && <Alert tone="success">{notice}</Alert>}

      <Card>
        <h2 className="font-semibold">Conta</h2>
        <dl className="mt-4 grid grid-cols-[10rem_1fr] gap-y-2 text-sm">
          <dt className="text-muted">E-mail</dt>
          <dd>
            {user.email} {user.emailVerified ? '(confirmado)' : '(não confirmado)'}
          </dd>
          <dt className="text-muted">Idioma</dt>
          <dd>{user.locale}</dd>
          <dt className="text-muted">Cadastro</dt>
          <dd>{formatDate(user.createdAt)}</dd>
          <dt className="text-muted">Último login</dt>
          <dd>{formatDate(user.lastLoginAt)}</dd>
          <dt className="text-muted">Senha alterada</dt>
          <dd>{formatDate(user.passwordChangedAt)}</dd>
          {user.blockedReason && (
            <>
              <dt className="text-muted">Motivo do bloqueio</dt>
              <dd>{user.blockedReason}</dd>
            </>
          )}
          <dt className="text-muted">Perfis</dt>
          <dd>
            {user.profiles.map((p) => p.name + (p.isKids ? ' (infantil)' : '')).join(', ') || '—'}
          </dd>
        </dl>
        <Link
          href={`/auditoria?entityId=${user.id}`}
          className="mt-4 inline-block text-sm text-accent hover:underline"
        >
          Ver histórico na auditoria
        </Link>
      </Card>

      {admin.can('roles.manage') && user.status !== 'deleted' && (
        <RolesEditor
          user={user}
          roles={roles}
          onSave={(keys) =>
            act(
              () =>
                unwrap(
                  api.PUT('/v1/admin/users/{id}/roles', {
                    params: { path: { id } },
                    body: { roles: keys },
                  }),
                ),
              'Funções atualizadas.',
            )
          }
        />
      )}

      {admin.can('users.manage') && !isSelf && user.status === 'active' && (
        <BlockForm
          onBlock={(reason) =>
            act(
              () =>
                unwrap(
                  api.POST('/v1/admin/users/{id}/block', {
                    params: { path: { id } },
                    body: { reason },
                  }),
                ),
              'Usuário bloqueado e sessões encerradas.',
            )
          }
        />
      )}
      {admin.can('users.manage') && user.status === 'blocked' && (
        <Card>
          <h2 className="font-semibold">Conta bloqueada</h2>
          <Button
            variant="secondary"
            className="mt-4"
            onClick={() =>
              act(
                () =>
                  unwrap(api.POST('/v1/admin/users/{id}/unblock', { params: { path: { id } } })),
                'Usuário desbloqueado.',
              )
            }
          >
            Desbloquear
          </Button>
        </Card>
      )}

      <Card>
        <h2 className="font-semibold">Sessões ativas ({user.sessions.length})</h2>
        <ul className="mt-3 divide-y divide-border text-sm">
          {user.sessions.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div>
                <p className="font-medium">
                  {s.deviceName} <span className="text-muted">({s.devicePlatform})</span>
                </p>
                <p className="text-xs text-muted">
                  Último uso {formatDate(s.lastUsedAt)} · IP {s.ip ?? '—'}
                </p>
              </div>
              {admin.can('users.manage') && (
                <Button
                  variant="ghost"
                  onClick={() =>
                    act(
                      () =>
                        unwrap(
                          api.DELETE('/v1/admin/users/{id}/sessions/{sessionId}', {
                            params: { path: { id, sessionId: s.id } },
                          }),
                        ),
                      'Sessão encerrada.',
                    )
                  }
                >
                  Encerrar
                </Button>
              )}
            </li>
          ))}
          {user.sessions.length === 0 && <li className="py-3 text-muted">Nenhuma sessão ativa.</li>}
        </ul>
      </Card>
    </div>
  );
}

function RolesEditor({
  user,
  roles,
  onSave,
}: {
  user: User;
  roles: Role[];
  onSave: (keys: string[]) => Promise<void>;
}) {
  const [selected, setSelected] = useState(new Set(user.roles));
  const [busy, setBusy] = useState(false);
  useEffect(() => setSelected(new Set(user.roles)), [user.roles]);

  const changed = selected.size !== user.roles.length || user.roles.some((r) => !selected.has(r));

  return (
    <Card>
      <h2 className="font-semibold">Funções</h2>
      <div className="mt-4 flex flex-col gap-3">
        {roles.map((r) => (
          <div key={r.key}>
            <Checkbox
              label={r.name}
              checked={selected.has(r.key)}
              onChange={(e) => {
                const next = new Set(selected);
                if (e.target.checked) next.add(r.key);
                else next.delete(r.key);
                setSelected(next);
              }}
            />
            <p className="ml-6 text-xs text-muted">
              {r.description} {r.permissions.length > 0 && `— ${r.permissions.join(', ')}`}
            </p>
          </div>
        ))}
      </div>
      <Button
        className="mt-4"
        variant="secondary"
        loading={busy}
        disabled={!changed}
        onClick={async () => {
          setBusy(true);
          await onSave([...selected]);
          setBusy(false);
        }}
      >
        Salvar funções
      </Button>
    </Card>
  );
}

function BlockForm({ onBlock }: { onBlock: (reason: string) => Promise<void> }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    await onBlock(reason);
    setBusy(false);
  }

  return (
    <Card className="border-danger/40">
      <h2 className="font-semibold">Bloquear conta</h2>
      <p className="mt-1 text-sm text-muted">
        Encerra todas as sessões e impede novos logins. O motivo fica registrado na auditoria.
      </p>
      <form onSubmit={submit} className="mt-4 flex flex-col gap-3">
        <TextField
          label="Motivo"
          value={reason}
          maxLength={500}
          onChange={(e) => setReason(e.target.value)}
        />
        <div>
          <Button type="submit" variant="danger" loading={busy} disabled={reason.trim().length < 3}>
            Bloquear
          </Button>
        </div>
      </form>
    </Card>
  );
}
