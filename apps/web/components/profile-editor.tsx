'use client';

import { ApiError, unwrap, type Schemas } from '@openstream/api-client';
import {
  Alert,
  Avatar,
  AVATARS,
  Button,
  Checkbox,
  SelectField,
  TextField,
  cx,
} from '@openstream/ui';
import { useLocale, useTranslations } from 'next-intl';
import { useMemo, useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { selectedProfile } from '@/lib/profile';
import { browseConsent } from '@/lib/recommendations';
import { LOCALE_NAMES, LOCALES } from '@/lib/locale';
import { useErrorMessage } from '@/lib/use-error-message';

type Profile = Schemas['ProfileDto'];
type SubtitleMode = Schemas['PlaybackPreferencesDto']['subtitleMode'];

/** Idiomas oferecidos para áudio e legenda (os mais comuns nos vídeos). */
const MEDIA_LANGUAGES = ['pt', 'en', 'es', 'ja', 'fr', 'de', 'it', 'ko', 'zh'] as const;
type Rating = Schemas['MaturityRatingDto'];

interface Props {
  profile?: Profile;
  ratings: Rating[];
  canDelete: boolean;
  onSaved: () => void;
  onCancel: () => void;
  /** Chamado com o idioma salvo para o perfil (para aplicá-lo se for o perfil em uso). */
  onLocaleSaved?: (locale: string | null) => void;
}

export function ProfileEditor({
  profile,
  ratings,
  canDelete,
  onSaved,
  onCancel,
  onLocaleSaved,
}: Props) {
  const t = useTranslations('profileEditor');
  const errorMessage = useErrorMessage();
  const [locale, setLocale] = useState(profile?.preferredLocale ?? '');
  const [name, setName] = useState(profile?.name ?? '');
  const [avatar, setAvatar] = useState(profile?.avatar ?? AVATARS[0]!);
  const [isKids, setIsKids] = useState(profile?.isKids ?? false);
  const [rating, setRating] = useState(profile?.maxMaturityRatingId ?? '');
  const uiLocale = useLocale();
  const [audioLanguage, setAudioLanguage] = useState(profile?.playback.audioLanguage ?? '');
  const [subtitleMode, setSubtitleMode] = useState<SubtitleMode>(
    profile?.playback.subtitleMode ?? 'auto',
  );
  const [subtitleLanguage, setSubtitleLanguage] = useState(
    profile?.playback.subtitleLanguage ?? '',
  );
  const [autoplayNext, setAutoplayNext] = useState(profile?.playback.autoplayNext ?? true);
  const [browseSignals, setBrowseSignals] = useState(profile?.browseSignals ?? false);
  const languageName = useMemo(() => {
    let names: Intl.DisplayNames | null = null;
    try {
      names = new Intl.DisplayNames([uiLocale], { type: 'language' });
    } catch {
      names = null;
    }
    return (code: string) => {
      const name = names?.of(code) ?? code;
      return name.charAt(0).toLocaleUpperCase(uiLocale) + name.slice(1);
    };
  }, [uiLocale]);
  const [pinMode, setPinMode] = useState<'keep' | 'set' | 'remove'>('keep');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | string | null>(null);

  const fieldErrors = (f: string) => (error instanceof ApiError ? error.fieldMessages(f) : []);

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const body = {
      name,
      avatar,
      isKids,
      maxMaturityRatingId: rating || null,
      preferredLocale: locale || null,
      audioLanguage: audioLanguage || null,
      subtitleMode,
      subtitleLanguage: subtitleLanguage || null,
      autoplayNext,
      // Perfil infantil nunca usa sinais de navegação (a API recusa).
      browseSignals: isKids ? false : browseSignals,
      ...(pinMode === 'set' ? { pin } : pinMode === 'remove' ? { pin: null } : {}),
    };
    try {
      if (profile) {
        const saved = await unwrap(
          api.PATCH('/v1/me/profiles/{id}', { params: { path: { id: profile.id } }, body }),
        );
        if (saved.id === selectedProfile.get()) browseConsent.set(saved.browseSignals);
      } else {
        await unwrap(api.POST('/v1/me/profiles', { body }));
      }
      onLocaleSaved?.(locale || null);
      onSaved();
    } catch (e) {
      setError(e instanceof ApiError ? e : errorMessage(e));
      setBusy(false);
    }
  }

  async function remove() {
    if (!profile || !window.confirm(t('confirmDelete', { name: profile.name }))) return;
    setBusy(true);
    try {
      await unwrap(api.DELETE('/v1/me/profiles/{id}', { params: { path: { id: profile.id } } }));
      onSaved();
    } catch (e) {
      setError(e instanceof ApiError ? e : errorMessage(e));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="mx-auto flex max-w-lg flex-col gap-5" noValidate>
      <h1 className="text-2xl font-bold">{profile ? t('editTitle') : t('newTitle')}</h1>
      {error && (
        <Alert tone="error">{typeof error === 'string' ? error : errorMessage(error)}</Alert>
      )}

      <fieldset>
        <legend className="mb-2 text-sm font-medium">{t('avatar')}</legend>
        <div className="flex flex-wrap gap-2">
          {AVATARS.map((a) => (
            <button
              key={a}
              type="button"
              aria-label={t('avatarOption', { n: a.slice(-2) })}
              aria-pressed={avatar === a}
              onClick={() => setAvatar(a)}
              className={cx(
                'rounded-xl p-0.5',
                avatar === a ? 'ring-2 ring-accent' : 'opacity-70 hover:opacity-100',
              )}
            >
              <Avatar avatar={a} name={name || '?'} />
            </button>
          ))}
        </div>
      </fieldset>

      <TextField
        label={t('name')}
        required
        maxLength={40}
        value={name}
        onChange={(e) => setName(e.target.value)}
        errors={fieldErrors('name')}
      />

      <Checkbox label={t('kids')} checked={isKids} onChange={(e) => setIsKids(e.target.checked)} />

      <SelectField
        label={t('maxRating')}
        value={rating}
        onChange={(e) => setRating(e.target.value)}
        hint={isKids ? t('maxRatingKidsHint') : t('maxRatingHint')}
      >
        <option value="">{t('noLimit')}</option>
        {ratings.map((r) => (
          <option key={r.id} value={r.id}>
            {r.code === 'L' ? t('ratingFree') : t('ratingAge', { age: r.code })}
          </option>
        ))}
      </SelectField>

      <SelectField
        label={t('language')}
        value={locale}
        onChange={(e) => setLocale(e.target.value)}
        hint={t('languageHint')}
      >
        <option value="">{t('sameAsAccount')}</option>
        {LOCALES.map((l) => (
          <option key={l} value={l}>
            {LOCALE_NAMES[l]}
          </option>
        ))}
      </SelectField>

      <fieldset className="flex flex-col gap-4">
        <legend className="mb-1 text-sm font-medium">{t('playback')}</legend>
        <SelectField
          label={t('audioLanguage')}
          value={audioLanguage}
          onChange={(e) => setAudioLanguage(e.target.value)}
          hint={t('audioHint')}
        >
          <option value="">{t('originalAudio')}</option>
          {MEDIA_LANGUAGES.map((l) => (
            <option key={l} value={l}>
              {languageName(l)}
            </option>
          ))}
        </SelectField>
        <SelectField
          label={t('subtitles')}
          value={subtitleMode}
          onChange={(e) => setSubtitleMode(e.target.value as SubtitleMode)}
          hint={t(`subtitleHints.${subtitleMode}`)}
        >
          <option value="auto">{t('subtitleModes.auto')}</option>
          <option value="always">{t('subtitleModes.always')}</option>
          <option value="off">{t('subtitleModes.off')}</option>
        </SelectField>
        {subtitleMode !== 'off' && (
          <SelectField
            label={t('subtitleLanguage')}
            value={subtitleLanguage}
            onChange={(e) => setSubtitleLanguage(e.target.value)}
          >
            <option value="">{t('profileLanguage')}</option>
            {MEDIA_LANGUAGES.map((l) => (
              <option key={l} value={l}>
                {languageName(l)}
              </option>
            ))}
          </SelectField>
        )}
        <Checkbox
          label={t('autoplayNext')}
          checked={autoplayNext}
          onChange={(e) => setAutoplayNext(e.target.checked)}
        />
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">{t('recommendations')}</legend>
        {isKids ? (
          <p className="text-xs text-muted">{t('browseSignalsKids')}</p>
        ) : (
          <>
            <Checkbox
              label={t('browseSignals')}
              checked={browseSignals}
              onChange={(e) => setBrowseSignals(e.target.checked)}
            />
            <p className="text-xs text-muted">{t('browseSignalsHint')}</p>
          </>
        )}
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">{t('pin')}</legend>
        <p className="text-xs text-muted">
          {profile?.hasPin ? t('pinProtected') : t('pinExplain')}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant={pinMode === 'keep' ? 'secondary' : 'ghost'}
            onClick={() => setPinMode('keep')}
          >
            {profile?.hasPin ? t('keepPin') : t('noPin')}
          </Button>
          <Button
            variant={pinMode === 'set' ? 'secondary' : 'ghost'}
            onClick={() => setPinMode('set')}
          >
            {profile?.hasPin ? t('changePin') : t('setPin')}
          </Button>
          {profile?.hasPin && (
            <Button
              variant={pinMode === 'remove' ? 'secondary' : 'ghost'}
              onClick={() => setPinMode('remove')}
            >
              {t('removePin')}
            </Button>
          )}
        </div>
        {pinMode === 'set' && (
          <TextField
            label={t('newPin')}
            inputMode="numeric"
            autoComplete="off"
            pattern="[0-9]{4,6}"
            maxLength={6}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
            errors={fieldErrors('pin')}
          />
        )}
      </fieldset>

      <div className="flex flex-wrap items-center gap-3 pt-2">
        <Button type="submit" loading={busy}>
          {t('save')}
        </Button>
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          {t('cancel')}
        </Button>
        {profile && canDelete && (
          <Button variant="danger" onClick={remove} disabled={busy} className="ml-auto">
            {t('delete')}
          </Button>
        )}
      </div>
    </form>
  );
}
