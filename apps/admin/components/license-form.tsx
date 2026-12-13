'use client';

import type { Schemas } from '@openstream/api-client';
import { Button, Checkbox, SelectField, TextField } from '@openstream/ui';
import { useState, type FormEvent } from 'react';
import { CC_LABELS, KIND_LABELS, PERMISSION_LABELS } from './license-labels';

export type LicenseInput = Schemas['LicenseInputDto'];

/** Licença em branco. A data inicial é "hoje" no fuso da instância, vinda da API (não do navegador). */
export function emptyLicense(today: string, region: string): LicenseInput {
  return {
    kind: 'public_domain',
    licensor: '',
    territories: [region],
    validFrom: today,
    allowsStreaming: true,
    allowsHosting: true,
    allowsRedistribution: false,
    allowsPublicPerformance: false,
    allowsCommercialUse: false,
    excludedTerritories: [],
  };
}

const codes = (value: string) =>
  value
    .split(/[,\s]+/)
    .map((t) => t.trim().toUpperCase())
    .filter(Boolean);

type Flag = keyof typeof PERMISSION_LABELS;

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
    excludedTerritories: (initial.excludedTerritories ?? []).join(', '),
    allowsHosting: initial.allowsHosting ?? true,
    allowsRedistribution: initial.allowsRedistribution ?? false,
    allowsPublicPerformance: initial.allowsPublicPerformance ?? false,
    allowsCommercialUse: initial.allowsCommercialUse ?? false,
    restrictions: initial.restrictions ?? '',
    reviewDueOn: initial.reviewDueOn ?? '',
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
      territories: codes(form.territories),
      excludedTerritories: codes(form.excludedTerritories),
      validFrom: form.validFrom,
      validUntil: form.validUntil || null,
      reviewDueOn: form.reviewDueOn || null,
      restrictions: form.restrictions.trim() || null,
      allowsStreaming: form.allowsStreaming,
      allowsHosting: form.allowsHosting,
      allowsRedistribution: form.allowsRedistribution,
      allowsPublicPerformance: form.allowsPublicPerformance,
      allowsCommercialUse: form.allowsCommercialUse,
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
        label="Territórios excluídos"
        hint="Países fora da licença mesmo com WW (ex.: US, CA)"
        value={form.excludedTerritories}
        onChange={(e) => set({ excludedTerritories: e.target.value })}
      />
      <TextField
        label="Próxima revisão"
        hint="Data para conferir de novo a licença"
        type="date"
        value={form.reviewDueOn}
        onChange={(e) => set({ reviewDueOn: e.target.value })}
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
          label="Restrições de uso"
          hint="Ex.: sem uso em publicidade; exibir só com legenda. Com restrições, a licença aparece como “Aprovada com restrições”."
          value={form.restrictions}
          onChange={(e) => set({ restrictions: e.target.value })}
          maxLength={2000}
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
      <fieldset className="grid gap-2 sm:col-span-2 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-medium">Permissões concedidas</legend>
        {(Object.keys(PERMISSION_LABELS) as Flag[]).map((flag) => (
          <Checkbox
            key={flag}
            label={PERMISSION_LABELS[flag]}
            checked={form[flag]}
            onChange={(e) => set({ [flag]: e.target.checked })}
          />
        ))}
        <p className="text-xs text-muted sm:col-span-2">
          Para reproduzir vídeos é preciso streaming e hospedagem; canais ao vivo exigem só
          streaming.
        </p>
      </fieldset>
      <div className="sm:col-span-2">
        <Button type="submit" disabled={busy}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
