'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Avatar, Button, Spinner, TextField } from '@openstream/ui';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ProfileEditor } from '@/components/profile-editor';
import { api, safeNext } from '@/lib/api';
import { useErrorMessage } from '@/lib/use-error-message';
import { useApplyLocale, writeLocaleCookie } from '@/lib/use-locale-switch';
import { selectedProfile } from '@/lib/profile';
import { browseConsent } from '@/lib/recommendations';

type Profile = Schemas['ProfileDto'];
type Rating = Schemas['MaturityRatingDto'];
type Mode = { kind: 'select' } | { kind: 'manage' } | { kind: 'edit'; profile?: Profile };

const MAX_PROFILES = 5;

export default function ProfilesPage() {
  const t = useTranslations('profiles');
  const errorMessage = useErrorMessage();
  const [accountLocale, setAccountLocale] = useState<string | null>(null);
  const applyLocale = useApplyLocale();
  const [profiles, setProfiles] = useState<Profile[] | null>(null);
  const [ratings, setRatings] = useState<Rating[]>([]);
  const [mode, setMode] = useState<Mode>({ kind: 'select' });
  const [pinFor, setPinFor] = useState<Profile | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [p, r, me] = await Promise.all([
        unwrap(api.GET('/v1/me/profiles')),
        unwrap(api.GET('/v1/maturity-ratings')),
        unwrap(api.GET('/v1/me')),
      ]);
      setProfiles(p);
      setRatings(r);
      setAccountLocale(me.locale);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [errorMessage]);

  useEffect(() => {
    void load();
  }, [load]);

  async function choose(profile: Profile, pin?: string) {
    if (profile.hasPin && pin === undefined) {
      setPinFor(profile);
      return;
    }
    await unwrap(
      api.POST('/v1/me/profiles/{id}/select', {
        params: { path: { id: profile.id } },
        body: pin ? { pin } : {},
      }),
    );
    selectedProfile.set(profile.id);
    browseConsent.set(profile.browseSignals);
    // A interface passa a usar o idioma do perfil (ou o da conta); a navegação abaixo recarrega.
    writeLocaleCookie(profile.preferredLocale ?? accountLocale);
    const next = new URLSearchParams(window.location.search).get('next');
    window.location.assign(safeNext(next, '/navegar'));
  }

  if (error) return <Alert tone="error">{error}</Alert>;
  if (!profiles) return <Spinner />;

  if (mode.kind === 'edit') {
    return (
      <ProfileEditor
        profile={mode.profile}
        ratings={ratings}
        canDelete={profiles.length > 1}
        onCancel={() => setMode({ kind: 'manage' })}
        onLocaleSaved={(locale) => {
          // Editou o perfil em uso: a interface muda de idioma na hora.
          if (mode.profile && mode.profile.id === selectedProfile.get())
            applyLocale(locale ?? accountLocale);
        }}
        onSaved={async () => {
          await load();
          setMode({ kind: 'manage' });
        }}
      />
    );
  }

  const managing = mode.kind === 'manage';

  return (
    <div className="flex flex-col items-center py-8">
      <h1 className="text-3xl font-bold">{managing ? t('manageTitle') : t('whoIsWatching')}</h1>
      <ul className="mt-10 flex flex-wrap justify-center gap-6">
        {profiles.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              onClick={() => (managing ? setMode({ kind: 'edit', profile: p }) : choose(p))}
              className="group flex w-32 flex-col items-center gap-3 rounded-xl p-2 text-muted hover:text-fg"
            >
              <span className="relative transition-transform group-hover:scale-105">
                <Avatar avatar={p.avatar} name={p.name} size="lg" />
                {managing && (
                  <span className="absolute inset-0 flex items-center justify-center rounded-xl bg-black/55 text-sm font-semibold text-white">
                    {t('edit')}
                  </span>
                )}
              </span>
              <span className="max-w-full truncate text-sm font-medium">{p.name}</span>
              <span className="flex gap-1 text-[11px]">
                {p.isKids && <span className="rounded bg-surface-2 px-1.5">{t('kids')}</span>}
                {p.hasPin && <span className="rounded bg-surface-2 px-1.5">PIN</span>}
              </span>
            </button>
          </li>
        ))}
        {managing && profiles.length < MAX_PROFILES && (
          <li>
            <button
              type="button"
              onClick={() => setMode({ kind: 'edit' })}
              className="flex w-32 flex-col items-center gap-3 rounded-xl p-2 text-muted hover:text-fg"
            >
              <span className="flex size-28 items-center justify-center rounded-xl border-2 border-dashed border-border text-4xl">
                +
              </span>
              <span className="text-sm font-medium">{t('add')}</span>
            </button>
          </li>
        )}
      </ul>
      <Button
        variant="secondary"
        className="mt-12"
        onClick={() => setMode(managing ? { kind: 'select' } : { kind: 'manage' })}
      >
        {managing ? t('done') : t('manage')}
      </Button>

      {pinFor && (
        <PinDialog
          profile={pinFor}
          onCancel={() => setPinFor(null)}
          onSubmit={(pin) => choose(pinFor, pin)}
        />
      )}
    </div>
  );
}

function PinDialog({
  profile,
  onSubmit,
  onCancel,
}: {
  profile: Profile;
  onSubmit: (pin: string) => Promise<void>;
  onCancel: () => void;
}) {
  const t = useTranslations('profiles');
  const errorMessage = useErrorMessage();
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSubmit(pin);
    } catch (e) {
      setError(errorMessage(e));
      setPin('');
      setBusy(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pin-title"
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4"
    >
      <form
        onSubmit={submit}
        className="w-full max-w-xs rounded-card border border-border bg-surface p-6"
      >
        <h2 id="pin-title" className="text-lg font-bold">
          {t('pinOf', { name: profile.name })}
        </h2>
        <div className="mt-4 flex flex-col gap-4">
          {error && <Alert tone="error">{error}</Alert>}
          <TextField
            label="PIN"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            autoFocus
            maxLength={6}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
          />
          <div className="flex gap-2">
            <Button type="submit" loading={busy} disabled={pin.length < 4}>
              {t('openProfile')}
            </Button>
            <Button variant="ghost" onClick={onCancel}>
              {t('cancel')}
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}
