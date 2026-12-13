'use client';

import { ApiError, unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Badge, Button, Card, SelectField, Spinner, TextField } from '@openstream/ui';
import { useFormatter, useTranslations } from 'next-intl';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { InstallAppButton } from '@/components/pwa';
import { api } from '@/lib/api';
import { LOCALE_NAMES, LOCALES, toLocale } from '@/lib/locale';
import { useErrorMessage } from '@/lib/use-error-message';
import { useApplyLocale } from '@/lib/use-locale-switch';
import { selectedProfile } from '@/lib/profile';

type Me = Schemas['MeDto'];
type Session = Schemas['SessionDto'];

export default function AccountPage() {
  const t = useTranslations('account');
  const errorMessage = useErrorMessage();
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    unwrap(api.GET('/v1/me'))
      .then(setMe)
      .catch((e) => setError(errorMessage(e)));
  }, [errorMessage]);

  if (error) return <Alert tone="error">{error}</Alert>;
  if (!me) return <Spinner />;

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">{t('title')}</h1>
        <InstallAppButton />
      </div>
      <AccountDetails me={me} onChange={setMe} />
      <PasswordForm />
      <Sessions />
      <DownloadData />
      <DeleteAccount />
    </div>
  );
}

function AccountDetails({ me, onChange }: { me: Me; onChange: (me: Me) => void }) {
  const t = useTranslations('account');
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const applyLocale = useApplyLocale();
  const [displayName, setDisplayName] = useState(me.displayName);
  const [locale, setLocale] = useState<string>(toLocale(me.locale) ?? 'pt-BR');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const updated = await unwrap(api.PATCH('/v1/me', { body: { displayName, locale } }));
      onChange(updated);
      setMessage({ tone: 'success', text: t('saved') });
      // Vale para a interface se o perfil em uso não tiver idioma próprio.
      const profiles = await unwrap(api.GET('/v1/me/profiles')).catch(() => []);
      const current = profiles.find((p) => p.id === selectedProfile.get());
      if (!current?.preferredLocale) applyLocale(updated.locale);
    } catch (e) {
      setMessage({ tone: 'error', text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <h2 className="text-lg font-semibold">{t('details')}</h2>
      <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
        <dt className="text-muted">{t('email')}</dt>
        <dd>
          {me.email} {me.emailVerified && <Badge tone="success">{t('verified')}</Badge>}
        </dd>
        <dt className="text-muted">{t('memberSince')}</dt>
        <dd>{format.dateTime(new Date(me.createdAt), { dateStyle: 'short' })}</dd>
      </dl>
      <form onSubmit={save} className="mt-5 flex flex-col gap-4 sm:flex-row sm:items-end">
        <div className="flex-1">
          <TextField
            label={t('name')}
            maxLength={80}
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
          />
        </div>
        <div className="sm:w-56">
          <SelectField
            label={t('language')}
            value={locale}
            onChange={(e) => setLocale(e.target.value)}
          >
            {LOCALES.map((l) => (
              <option key={l} value={l}>
                {LOCALE_NAMES[l]}
              </option>
            ))}
          </SelectField>
        </div>
        <Button
          type="submit"
          variant="secondary"
          loading={busy}
          disabled={displayName === me.displayName && locale === toLocale(me.locale)}
        >
          {t('save')}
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
  const t = useTranslations('account');
  const errorMessage = useErrorMessage();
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
      <h2 className="text-lg font-semibold">{t('password')}</h2>
      <p className="mt-1 text-sm text-muted">{t('passwordHint')}</p>
      <form onSubmit={submit} className="mt-4 grid gap-4 sm:grid-cols-2" noValidate>
        <TextField
          label={t('currentPassword')}
          type="password"
          autoComplete="current-password"
          value={currentPassword}
          onChange={(e) => setCurrent(e.target.value)}
        />
        <TextField
          label={t('newPassword')}
          type="password"
          autoComplete="new-password"
          value={newPassword}
          onChange={(e) => setNew(e.target.value)}
          errors={error instanceof ApiError ? error.fieldMessages('password') : []}
        />
        <div className="sm:col-span-2 flex flex-col gap-3">
          {error && (
            <Alert tone="error">{typeof error === 'string' ? error : errorMessage(error)}</Alert>
          )}
          {done && <Alert tone="success">{t('passwordChanged')}</Alert>}
          <div>
            <Button
              type="submit"
              variant="secondary"
              loading={busy}
              disabled={!currentPassword || !newPassword}
            >
              {t('changePassword')}
            </Button>
          </div>
        </div>
      </form>
    </Card>
  );
}

function Sessions() {
  const t = useTranslations('account');
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    unwrap(api.GET('/v1/me/sessions'))
      .then(setSessions)
      .catch((e) => setError(errorMessage(e)));
  }, [errorMessage]);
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
        <h2 className="text-lg font-semibold">{t('devices')}</h2>
        {sessions && sessions.length > 1 && (
          <Button variant="ghost" onClick={revokeOthers}>
            {t('signOutOthers')}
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
                  {s.deviceName} {s.current && <Badge tone="success">{t('thisDevice')}</Badge>}
                </p>
                <p className="text-xs text-muted">
                  {t('lastUsed', {
                    date: format.dateTime(new Date(s.lastUsedAt), {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    }),
                  })}
                  {s.ip ? ` · IP ${s.ip}` : ''}
                </p>
              </div>
              {!s.current && (
                <Button variant="ghost" onClick={() => revoke(s.id)}>
                  {t('end')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** Cópia dos dados pessoais (LGPD, art. 18): baixa o JSON pela API, que renova a sessão se preciso. */
function DownloadData() {
  const t = useTranslations('account');
  const errorMessage = useErrorMessage();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function download() {
    setBusy(true);
    setError(null);
    try {
      const blob = await unwrap(api.GET('/v1/me/data-export', { parseAs: 'blob' }));
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `open-stream-meus-dados-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <h2 className="text-lg font-semibold">{t('downloadTitle')}</h2>
      <p className="mt-1 text-sm text-muted">{t('downloadHint')}</p>
      {error && (
        <div className="mt-4">
          <Alert tone="error">{error}</Alert>
        </div>
      )}
      <Button variant="secondary" className="mt-4" loading={busy} onClick={download}>
        {t('download')}
      </Button>
    </Card>
  );
}

function DeleteAccount() {
  const t = useTranslations('account');
  const errorMessage = useErrorMessage();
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
      <h2 className="text-lg font-semibold">{t('deleteTitle')}</h2>
      <p className="mt-1 text-sm text-muted">{t('deleteHint')}</p>
      {!open ? (
        <Button variant="danger" className="mt-4" onClick={() => setOpen(true)}>
          {t('deleteStart')}
        </Button>
      ) : (
        <form onSubmit={submit} className="mt-4 flex flex-col gap-4">
          {error && <Alert tone="error">{error}</Alert>}
          <TextField
            label={t('confirmWithPassword')}
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <div className="flex gap-2">
            <Button type="submit" variant="danger" loading={busy} disabled={!password}>
              {t('deleteConfirm')}
            </Button>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              {t('cancel')}
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}
