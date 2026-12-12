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
import { useState, type FormEvent } from 'react';
import { api, errorMessage } from '@/lib/api';

type Profile = Schemas['ProfileDto'];
type Rating = Schemas['MaturityRatingDto'];

interface Props {
  profile?: Profile;
  ratings: Rating[];
  canDelete: boolean;
  onSaved: () => void;
  onCancel: () => void;
}

export function ProfileEditor({ profile, ratings, canDelete, onSaved, onCancel }: Props) {
  const [name, setName] = useState(profile?.name ?? '');
  const [avatar, setAvatar] = useState(profile?.avatar ?? AVATARS[0]!);
  const [isKids, setIsKids] = useState(profile?.isKids ?? false);
  const [rating, setRating] = useState(profile?.maxMaturityRatingId ?? '');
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
      ...(pinMode === 'set' ? { pin } : pinMode === 'remove' ? { pin: null } : {}),
    };
    try {
      if (profile) {
        await unwrap(
          api.PATCH('/v1/me/profiles/{id}', { params: { path: { id: profile.id } }, body }),
        );
      } else {
        await unwrap(api.POST('/v1/me/profiles', { body }));
      }
      onSaved();
    } catch (e) {
      setError(e instanceof ApiError ? e : errorMessage(e));
      setBusy(false);
    }
  }

  async function remove() {
    if (!profile || !window.confirm(`Excluir o perfil “${profile.name}”?`)) return;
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
      <h1 className="text-2xl font-bold">{profile ? 'Editar perfil' : 'Novo perfil'}</h1>
      {error && <Alert tone="error">{typeof error === 'string' ? error : error.message}</Alert>}

      <fieldset>
        <legend className="mb-2 text-sm font-medium">Avatar</legend>
        <div className="flex flex-wrap gap-2">
          {AVATARS.map((a) => (
            <button
              key={a}
              type="button"
              aria-label={`Avatar ${a.slice(-2)}`}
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
        label="Nome"
        required
        maxLength={40}
        value={name}
        onChange={(e) => setName(e.target.value)}
        errors={fieldErrors('name')}
      />

      <Checkbox
        label="Perfil infantil"
        checked={isKids}
        onChange={(e) => setIsKids(e.target.checked)}
      />

      <SelectField
        label="Classificação indicativa máxima"
        value={rating}
        onChange={(e) => setRating(e.target.value)}
        hint={
          isKids
            ? 'Obrigatória para perfis infantis.'
            : 'Deixe sem limite para ver todo o catálogo.'
        }
      >
        <option value="">Sem limite</option>
        {ratings.map((r) => (
          <option key={r.id} value={r.id}>
            {r.code === 'L' ? 'Livre' : `${r.code} anos`} — {r.label}
          </option>
        ))}
      </SelectField>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">PIN do perfil</legend>
        <p className="text-xs text-muted">
          {profile?.hasPin
            ? 'Este perfil está protegido por PIN.'
            : 'Exige um PIN para abrir este perfil.'}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant={pinMode === 'keep' ? 'secondary' : 'ghost'}
            onClick={() => setPinMode('keep')}
          >
            {profile?.hasPin ? 'Manter PIN' : 'Sem PIN'}
          </Button>
          <Button
            variant={pinMode === 'set' ? 'secondary' : 'ghost'}
            onClick={() => setPinMode('set')}
          >
            {profile?.hasPin ? 'Trocar PIN' : 'Definir PIN'}
          </Button>
          {profile?.hasPin && (
            <Button
              variant={pinMode === 'remove' ? 'secondary' : 'ghost'}
              onClick={() => setPinMode('remove')}
            >
              Remover PIN
            </Button>
          )}
        </div>
        {pinMode === 'set' && (
          <TextField
            label="Novo PIN (4 a 6 dígitos)"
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
          Salvar
        </Button>
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          Cancelar
        </Button>
        {profile && canDelete && (
          <Button variant="danger" onClick={remove} disabled={busy} className="ml-auto">
            Excluir perfil
          </Button>
        )}
      </div>
    </form>
  );
}
