'use client';

import type { Schemas } from '@openstream/api-client';
import { Button, Checkbox, SelectField, TextField } from '@openstream/ui';
import { useState, type FormEvent } from 'react';
import { CC_LABELS, KIND_LABELS } from './license-labels';

export type LicenseInput = Schemas['LicenseInputDto'];

export const EMPTY_LICENSE: LicenseInput = {
  kind: 'public_domain',
  licensor: '',
  territories: ['BR'],
  // Data local (YYYY-MM-DD): em UTC, depois das 21h no Brasil, já seria "amanhã".
  validFrom: new Date().toLocaleDateString('sv-SE'),
  allowsStreaming: true,
};

/** Formulário de licença (criação e edição de rascunhos ou recusadas). */
export function LicenseForm({
  initial,
  busy,
  submitLabel,
  onSubmit,
}: {
  initial: LicenseInput;
  busy: boolean;
  submitLabel: string;
  onSubmit: (input: LicenseInput) => void;
}) {
  const [form, setForm] = useState({
    ...initial,
    territories: initial.territories.join(', '),
    validUntil: initial.validUntil ?? '',
    attribution: initial.attribution ?? '',
    sourceUrl: initial.sourceUrl ?? '',
    notes: initial.notes ?? '',
    ccVariant: initial.ccVariant ?? '',
  });
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  function submit(event: FormEvent) {
    event.preventDefault();
    onSubmit({
      kind: form.kind,
      licensor: form.licensor.trim(),
      territories: form.territories
        .split(/[,\s]+/)
        .map((t) => t.trim().toUpperCase())
        .filter(Boolean),
      validFrom: form.validFrom,
      validUntil: form.validUntil || null,
      allowsStreaming: form.allowsStreaming,
      ccVariant:
        form.kind === 'creative_commons'
          ? (form.ccVariant as LicenseInput['ccVariant'])
          : undefined,
      attribution: form.attribution.trim() || null,
      sourceUrl: form.sourceUrl.trim() || null,
      notes: form.notes.trim() || null,
    });
  }

  return (
    <form onSubmit={submit} className="grid max-w-3xl gap-4 sm:grid-cols-2">
      <SelectField
        label="Tipo"
        value={form.kind}
        onChange={(e) => set({ kind: e.target.value as LicenseInput['kind'] })}
      >
        {Object.entries(KIND_LABELS).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </SelectField>
      {form.kind === 'creative_commons' ? (
        <SelectField
          label="Variante Creative Commons"
          value={form.ccVariant}
          onChange={(e) => set({ ccVariant: e.target.value })}
          required
        >
          <option value="">Escolha…</option>
          {Object.entries(CC_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
      ) : (
        <div />
      )}
      <TextField
        label="Licenciante"
        hint="Quem concede o direito (ou “Domínio público”)"
        value={form.licensor}
        onChange={(e) => set({ licensor: e.target.value })}
        required
        maxLength={200}
      />
      <TextField
        label="Territórios"
        hint="Códigos ISO de país separados por vírgula, ou WW para mundial"
        value={form.territories}
        onChange={(e) => set({ territories: e.target.value })}
        required
      />
      <TextField
        label="Início da vigência"
        type="date"
        value={form.validFrom}
        onChange={(e) => set({ validFrom: e.target.value })}
        required
      />
      <TextField
        label="Fim da vigência"
        hint="Em branco: sem prazo"
        type="date"
        value={form.validUntil}
        onChange={(e) => set({ validUntil: e.target.value })}
      />
      <div className="sm:col-span-2">
        <TextField
          label="Atribuição"
          hint="Crédito exibido junto do player. Obrigatório em Creative Commons, exceto CC0."
          value={form.attribution}
          onChange={(e) => set({ attribution: e.target.value })}
          maxLength={1000}
        />
      </div>
      <div className="sm:col-span-2">
        <TextField
          label="Fonte (URL https)"
          hint="Onde a licença ou o domínio público pode ser conferido"
          type="url"
          value={form.sourceUrl}
          onChange={(e) => set({ sourceUrl: e.target.value })}
        />
      </div>
      <div className="sm:col-span-2">
        <TextField
          label="Observações internas"
          value={form.notes}
          onChange={(e) => set({ notes: e.target.value })}
          maxLength={5000}
        />
      </div>
      <div className="sm:col-span-2">
        <Checkbox
          label="Autoriza streaming nesta plataforma"
          checked={form.allowsStreaming}
          onChange={(e) => set({ allowsStreaming: e.target.checked })}
        />
      </div>
      <div className="sm:col-span-2">
        <Button type="submit" disabled={busy}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
