'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Spinner } from '@openstream/ui';
import { useEffect, useState } from 'react';
import { api, errorMessage } from '@/lib/api';

type Role = Schemas['RoleDto'];
type Permission = Schemas['PermissionDto'];

export default function RolesPage() {
  const [data, setData] = useState<{ roles: Role[]; permissions: Permission[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([unwrap(api.GET('/v1/admin/roles')), unwrap(api.GET('/v1/admin/permissions'))])
      .then(([roles, permissions]) => setData({ roles, permissions }))
      .catch((e) => setError(errorMessage(e)));
  }, []);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Funções e permissões</h1>
      <p className="max-w-3xl text-sm text-muted">
        As funções são fixas nesta versão. Para dar acesso a alguém, atribua funções na página do
        usuário.
      </p>
      {error && <Alert tone="error">{error}</Alert>}
      {!data ? (
        <Spinner />
      ) : (
        <div className="overflow-x-auto rounded-card border border-border">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Permissões de cada função</caption>
            <thead className="bg-surface text-xs uppercase text-muted">
              <tr>
                <th className="px-4 py-3">Permissão</th>
                {data.roles.map((r) => (
                  <th
                    key={r.key}
                    className="px-4 py-3 text-center"
                    title={r.description ?? undefined}
                  >
                    {r.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.permissions.map((p) => (
                <tr key={p.key}>
                  <td className="px-4 py-2">
                    <code className="text-xs">{p.key}</code>
                    <div className="text-xs text-muted">{p.description}</div>
                  </td>
                  {data.roles.map((r) => {
                    const has = r.permissions.includes(p.key);
                    return (
                      <td key={r.key} className="px-4 py-2 text-center">
                        <span aria-label={has ? 'sim' : 'não'}>{has ? '✓' : '—'}</span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
