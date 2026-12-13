'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { Button, SelectField, TextField } from '@openstream/ui';
import { useEffect, useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { CATEGORY_LABELS } from './live-labels';

export type ChannelInput = Schemas['ChannelInputDto'];

export const EMPTY_CHANNEL: ChannelInput = {
  name: '',
  description: null,
  category: 'news',
  country: 'BR',
  language: 'pt-BR',
  maturityRatingId: null,
  sourceKind: 'push',
  sourceUrl: null,
  epgUrl: null,
  epgChannelId: null,
};

export function channelInputOf(c: Schemas['ChannelAdminDto']): ChannelInput {
  return {
    name: c.name,
    description: c.description,
    category: c.category as ChannelInput['category'],
    country: c.country,
    language: c.language,
    maturityRatingId: c.maturityRatingId,
    sourceKind: c.sourceKind as ChannelInput['sourceKind'],
    sourceUrl: c.sourceUrl,
    epgUrl: c.epgUrl,
    epgChannelId: c.epgChannelId,
  };
}

const blank = (v: string) => (v.trim() ? v.trim() : null);

/** Cadastro e edição de canal. A fonte é envio do parceiro (push) ou um HLS oficial (pull). */
export function ChannelForm({
  initial,
  busy,
  submitLabel,
  onSubmit,
  disabled = false,
}: {
  initial: ChannelInput;
  busy: boolean;
  submitLabel: string;
  onSubmit: (input: ChannelInput) => void;
  disabled?: boolean;
}) {
  const [v, setV] = useState<ChannelInput>(initial);
  const [ratings, setRatings] = useState<Schemas['MaturityRatingDto'][]>([]);
  useEffect(() => {
    unwrap(api.GET('/v1/maturity-ratings'))
      .then(setRatings)
      .catch(() => setRatings([]));
  }, []);
  const set = <K extends keyof ChannelInput>(key: K, value: ChannelInput[K]) =>
    setV((old) => ({ ...old, [key]: value }));

  function submit(e: FormEvent) {
    e.preventDefault();
    onSubmit({ ...v, sourceUrl: v.sourceKind === 'pull' ? v.sourceUrl : null });
  }

  return (
    <form onSubmit={submit} className="grid max-w-3xl gap-4 sm:grid-cols-2">
      <fieldset disabled={disabled || busy} className="contents">
        <TextField
          label="Nome"
          required
          maxLength={120}
          value={v.name}
          onChange={(e) => set('name', e.target.value)}
        />
        <SelectField
          label="Categoria"
          value={v.category}
          onChange={(e) => set('category', e.target.value as ChannelInput['category'])}
        >
          {Object.entries(CATEGORY_LABELS).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </SelectField>
        <label className="flex flex-col gap-1.5 text-sm sm:col-span-2">
          <span className="font-medium">Descrição</span>
          <textarea
            rows={3}
            maxLength={2000}
            value={v.description ?? ''}
            onChange={(e) => set('description', blank(e.target.value))}
            className="rounded-lg border border-border bg-surface-2 px-3 py-2"
          />
        </label>
        <TextField
          label="País (ISO)"
          required
          pattern="[A-Z]{2}"
          value={v.country}
          onChange={(e) => set('country', e.target.value.toUpperCase())}
        />
        <TextField
          label="Idioma"
          required
          hint="Ex.: pt-BR"
          value={v.language}
          onChange={(e) => set('language', e.target.value)}
        />
        <SelectField
          label="Classificação indicativa"
          value={v.maturityRatingId ?? ''}
          onChange={(e) => set('maturityRatingId', e.target.value || null)}
        >
          <option value="">Não informada (só perfis sem limite)</option>
          {ratings.map((r) => (
            <option key={r.id} value={r.id}>
              {r.id.replace('BR-', 'Classificação ')}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Fonte do sinal"
          value={v.sourceKind}
          onChange={(e) => set('sourceKind', e.target.value as ChannelInput['sourceKind'])}
        >
          <option value="push">O parceiro envia o sinal (SRT ou RTMP)</option>
          <option value="pull">Captar um HLS oficial (https)</option>
        </SelectField>
        {v.sourceKind === 'pull' && (
          <div className="sm:col-span-2">
            <TextField
              label="Endereço HLS oficial"
              type="url"
              required
              placeholder="https://"
              hint="Somente endereços públicos https, publicados pelo detentor dos direitos."
              value={v.sourceUrl ?? ''}
              onChange={(e) => set('sourceUrl', blank(e.target.value))}
            />
          </div>
        )}
        <TextField
          label="Guia XMLTV (endereço)"
          type="url"
          placeholder="https://"
          hint="Atualizado a cada 6 horas. Opcional: dá para enviar um arquivo."
          value={v.epgUrl ?? ''}
          onChange={(e) => set('epgUrl', blank(e.target.value))}
        />
        <TextField
          label="Identificador do canal no XMLTV"
          hint="Necessário quando o arquivo traz vários canais."
          value={v.epgChannelId ?? ''}
          onChange={(e) => set('epgChannelId', blank(e.target.value))}
        />
        {!disabled && (
          <div className="sm:col-span-2">
            <Button type="submit" disabled={busy}>
              {submitLabel}
            </Button>
          </div>
        )}
      </fieldset>
    </form>
  );
}
