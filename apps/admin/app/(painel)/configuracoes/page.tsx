'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Button, Card, Checkbox, Spinner, TextField } from '@openstream/ui';
import { useEffect, useState } from 'react';
import { api, errorMessage, formatDate } from '@/lib/api';

type Setting = Schemas['SettingDto'];

export default function SettingsPage() {
  const [settings, setSettings] = useState<Setting[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    unwrap(api.GET('/v1/admin/settings'))
      .then(setSettings)
      .catch((e) => setError(errorMessage(e)));
  }, []);

  if (error && !settings) return <Alert tone="error">{error}</Alert>;
  if (!settings) return <Spinner />;

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <h1 className="text-2xl font-bold">Configurações</h1>
      <p className="text-sm text-muted">
        Toda alteração é validada pela API e registrada na auditoria. Os pesos das recomendações
        ficam na página Recomendações.
      </p>
      {settings.map((s) => (
        <SettingRow
          key={s.key}
          setting={s}
          onSaved={(updated) =>
            setSettings((all) => all!.map((x) => (x.key === updated.key ? updated : x)))
          }
        />
      ))}
    </div>
  );
}

function SettingRow({ setting, onSaved }: { setting: Setting; onSaved: (s: Setting) => void }) {
  const [value, setValue] = useState<Setting['value'] | ''>(setting.value);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  async function save() {
    setBusy(true);
    setMessage(null);
    try {
      const updated = await unwrap(
        api.PUT('/v1/admin/settings/{key}', {
          params: { path: { key: setting.key } },
          body: { value: value as Setting['value'] },
        }),
      );
      onSaved(updated);
      setMessage({ tone: 'success', text: 'Salvo.' });
    } catch (e) {
      setMessage({ tone: 'error', text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  const changed = JSON.stringify(value) !== JSON.stringify(setting.value);

  return (
    <Card>
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-64 flex-1">
          <p className="font-mono text-xs text-muted">{setting.key}</p>
          <p className="mt-1 text-sm">{setting.description}</p>
          <div className="mt-3">
            {typeof setting.value === 'boolean' ? (
              <Checkbox
                label="Ativado"
                checked={value === true}
                onChange={(e) => setValue(e.target.checked)}
              />
            ) : (
              <div className="w-40">
                <TextField
                  label="Valor"
                  type="number"
                  value={String(value)}
                  onChange={(e) => setValue(e.target.value === '' ? '' : Number(e.target.value))}
                />
              </div>
            )}
          </div>
        </div>
        <Button
          variant="secondary"
          loading={busy}
          disabled={!changed || value === ''}
          onClick={save}
        >
          Salvar
        </Button>
      </div>
      <p className="mt-3 text-xs text-muted">Atualizado em {formatDate(setting.updatedAt)}</p>
      {message && (
        <div className="mt-3">
          <Alert tone={message.tone}>{message.text}</Alert>
        </div>
      )}
    </Card>
  );
}
