'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Badge, Button, Card, Spinner, TextField } from '@openstream/ui';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { useAdmin } from '@/components/admin-context';
import { LicenseForm, type LicenseInput } from '@/components/license-form';
import {
  CC_LABELS,
  EffectiveStatus,
  formatDay,
  KIND_LABELS,
  PERMISSION_LABELS,
  PROBLEM_LABELS,
} from '@/components/license-labels';
import { API_URL, api, errorMessage, formatBytes, formatDate, sendBinary } from '@/lib/api';

type License = Schemas['LicenseDetailDto'];
type Message = { tone: 'success' | 'error'; text: string } | null;

export default function LicensePage() {
  const { id } = useParams<{ id: string }>();
  const admin = useAdmin();
  const [license, setLicense] = useState<License | null>(null);
  const [message, setMessage] = useState<Message>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const [suspendReason, setSuspendReason] = useState('');

  const load = useCallback(() => {
    unwrap(api.GET('/v1/admin/licenses/{id}', { params: { path: { id } } }))
      .then(setLicense)
      .catch((e) => setMessage({ tone: 'error', text: errorMessage(e) }));
  }, [id]);
  useEffect(load, [load]);

  async function run(action: () => Promise<License>, success: string) {
    setBusy(true);
    setMessage(null);
    try {
      setLicense(await action());
      setMessage({ tone: 'success', text: success });
    } catch (e) {
      setMessage({ tone: 'error', text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  if (!license) return message ? <Alert tone="error">{message.text}</Alert> : <Spinner />;
  const l = license;
  const editable =
    admin.can('licenses.manage') && (l.status === 'draft' || l.status === 'rejected');
  const path = { params: { path: { id } } };

  const save = (input: LicenseInput) =>
    run(
      () => unwrap(api.PUT('/v1/admin/licenses/{id}', { ...path, body: input })),
      'Alterações salvas.',
    );
  const submit = () =>
    run(() => unwrap(api.POST('/v1/admin/licenses/{id}/submit', path)), 'Enviada para revisão.');
  const review = (decision: 'approve' | 'reject', event?: FormEvent) => {
    event?.preventDefault();
    return run(
      () =>
        unwrap(
          api.POST('/v1/admin/licenses/{id}/review', {
            ...path,
            body: { decision, ...(note.trim() ? { note: note.trim() } : {}) },
          }),
        ),
      decision === 'approve' ? 'Licença aprovada.' : 'Licença recusada.',
    );
  };
  const revoke = (event: FormEvent) => {
    event.preventDefault();
    return run(
      () =>
        unwrap(
          api.POST('/v1/admin/licenses/{id}/revoke', { ...path, body: { reason: reason.trim() } }),
        ),
      'Licença revogada. As reproduções em andamento foram encerradas.',
    );
  };
  const suspend = (event: FormEvent) => {
    event.preventDefault();
    return run(
      () =>
        unwrap(
          api.POST('/v1/admin/licenses/{id}/suspend', {
            ...path,
            body: { reason: suspendReason.trim() },
          }),
        ),
      'Licença suspensa. As reproduções em andamento foram encerradas.',
    );
  };
  const reinstate = () =>
    run(
      () => unwrap(api.POST('/v1/admin/licenses/{id}/reinstate', { ...path, body: {} })),
      'Suspensão desfeita.',
    );
  const upload = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    return run(
      () =>
        sendBinary<License>(
          'POST',
          `/v1/admin/licenses/${id}/documents?fileName=${encodeURIComponent(file.name)}`,
          file,
        ),
      'Documento anexado.',
    );
  };
  const removeDocument = (documentId: string) =>
    run(
      () =>
        unwrap(
          api.DELETE('/v1/admin/licenses/{id}/documents/{documentId}', {
            params: { path: { id, documentId } },
          }),
        ),
      'Documento removido.',
    );

  return (
    <div className="space-y-6">
      <Link href="/licencas" className="text-sm text-muted hover:text-fg">
        ← Licenças
      </Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">
          {l.title ? (
            <Link href={`/catalogo/${l.title.id}`} className="hover:underline">
              {l.title.name}
            </Link>
          ) : (
            l.channel && (
              <Link href={`/ao-vivo/${l.channel.id}`} className="hover:underline">
                {l.channel.name}
              </Link>
            )
          )}
          {l.title?.year && <span className="text-muted"> ({l.title.year})</span>}
        </h1>
        <EffectiveStatus status={l.effectiveStatus} />
        {l.playable ? (
          <Badge tone="success">Autoriza reprodução agora</Badge>
        ) : (
          l.playabilityProblem && (
            <Badge tone="warning">
              Não reproduz: {PROBLEM_LABELS[l.playabilityProblem] ?? l.playabilityProblem}
            </Badge>
          )
        )}
      </div>
      {message && <Alert tone={message.tone}>{message.text}</Alert>}

      {editable ? (
        <Card>
          <h2 className="mb-4 font-semibold">Dados da licença</h2>
          <LicenseForm
            key={l.updatedAt}
            initial={{
              kind: l.kind as LicenseInput['kind'],
              ccVariant: (l.ccVariant ?? undefined) as LicenseInput['ccVariant'],
              licensor: l.licensor,
              territories: l.territories,
              validFrom: l.validFrom,
              validUntil: l.validUntil,
              allowsStreaming: l.allowsStreaming,
              allowsHosting: l.allowsHosting,
              allowsRedistribution: l.allowsRedistribution,
              allowsPublicPerformance: l.allowsPublicPerformance,
              allowsCommercialUse: l.allowsCommercialUse,
              excludedTerritories: l.excludedTerritories,
              restrictions: l.restrictions,
              reviewDueOn: l.reviewDueOn,
              attribution: l.attribution,
              sourceUrl: l.sourceUrl,
              notes: l.notes,
            }}
            busy={busy}
            submitLabel="Salvar alterações"
            onSubmit={save}
          />
        </Card>
      ) : (
        <Card>
          <h2 className="font-semibold">Dados da licença</h2>
          <dl className="mt-3 grid gap-x-8 gap-y-2 text-sm sm:grid-cols-[180px_1fr]">
            <dt className="text-muted">Tipo</dt>
            <dd>
              {KIND_LABELS[l.kind] ?? l.kind}
              {l.ccVariant && ` · ${CC_LABELS[l.ccVariant] ?? l.ccVariant}`}
            </dd>
            <dt className="text-muted">Licenciante</dt>
            <dd>{l.licensor}</dd>
            <dt className="text-muted">Territórios</dt>
            <dd>
              {l.territories.join(', ')}
              {l.excludedTerritories.length > 0 && (
                <span className="text-muted"> · exceto {l.excludedTerritories.join(', ')}</span>
              )}
            </dd>
            <dt className="text-muted">Vigência</dt>
            <dd>
              {formatDay(l.validFrom)} – {l.validUntil ? formatDay(l.validUntil) : 'sem fim'}
            </dd>
            <dt className="text-muted">Próxima revisão</dt>
            <dd>{formatDay(l.reviewDueOn)}</dd>
            <dt className="text-muted">Permissões</dt>
            <dd>
              <ul>
                {(Object.keys(PERMISSION_LABELS) as (keyof typeof PERMISSION_LABELS)[]).map((k) => (
                  <li key={k}>
                    {l[k] ? '✓' : '✗'} {PERMISSION_LABELS[k]}
                  </li>
                ))}
              </ul>
            </dd>
            <dt className="text-muted">Restrições</dt>
            <dd className="whitespace-pre-wrap">{l.restrictions ?? '—'}</dd>
            <dt className="text-muted">Atribuição</dt>
            <dd>{l.attribution ?? '—'}</dd>
            <dt className="text-muted">Fonte</dt>
            <dd>
              {l.sourceUrl ? (
                <a href={l.sourceUrl} target="_blank" rel="noreferrer" className="underline">
                  {l.sourceUrl}
                </a>
              ) : (
                '—'
              )}
            </dd>
            <dt className="text-muted">Observações</dt>
            <dd className="whitespace-pre-wrap">{l.notes ?? '—'}</dd>
          </dl>
        </Card>
      )}

      <Card>
        <h2 className="font-semibold">Documentos</h2>
        <p className="mt-1 text-sm text-muted">
          PDF, PNG, JPEG ou WebP, até 20 MB. O tipo é conferido pelo conteúdo. Ficam guardados por 5
          anos depois que a licença deixa de valer.
        </p>
        {l.documentsPurgedAt && (
          <p className="mt-2 text-sm">
            Documentos expurgados pela política de retenção em {formatDate(l.documentsPurgedAt)}.
          </p>
        )}
        <ul className="mt-3 divide-y divide-border text-sm">
          {l.documents.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-3 py-2">
              <a
                href={`${API_URL}/v1/admin/licenses/${id}/documents/${d.id}`}
                className="font-medium underline"
              >
                {d.fileName}
              </a>
              <span className="text-muted">
                {formatBytes(d.sizeBytes)} · {formatDate(d.createdAt)}
              </span>
              <code className="text-xs text-muted" title="SHA-256">
                {d.sha256.slice(0, 16)}…
              </code>
              {editable && (
                <Button variant="ghost" disabled={busy} onClick={() => removeDocument(d.id)}>
                  Remover
                </Button>
              )}
            </li>
          ))}
          {l.documents.length === 0 && <li className="py-2 text-muted">Nenhum documento.</li>}
        </ul>
        {editable && (
          <label className="mt-3 inline-block cursor-pointer text-sm font-semibold text-accent-hover hover:underline">
            Anexar documento
            <input
              type="file"
              accept="application/pdf,image/png,image/jpeg,image/webp"
              className="sr-only"
              disabled={busy}
              onChange={upload}
            />
          </label>
        )}
      </Card>

      <Card>
        <h2 className="font-semibold">Indícios das fontes</h2>
        <p className="mt-1 text-sm text-muted">
          Só referência para a análise: nada aqui aprova a licença.
        </p>
        <ul className="mt-3 space-y-1 text-sm">
          {l.hints.archive.map((a) => (
            <li key={a.identifier}>
              Internet Archive:{' '}
              <a href={a.url} target="_blank" rel="noreferrer" className="underline">
                {a.identifier}
              </a>
              {a.licenseUrl && (
                <>
                  {' '}
                  · licença declarada:{' '}
                  <a href={a.licenseUrl} target="_blank" rel="noreferrer" className="underline">
                    {a.licenseUrl}
                  </a>
                </>
              )}
            </li>
          ))}
          {l.hints.copyright.map((c) => (
            <li key={c.id}>
              Wikidata (situação de direitos):{' '}
              <a
                href={`https://www.wikidata.org/wiki/${c.id}`}
                target="_blank"
                rel="noreferrer"
                className="underline"
              >
                {c.label}
              </a>
            </li>
          ))}
          {l.hints.archive.length + l.hints.copyright.length === 0 && (
            <li className="text-muted">Nenhum indício nas fontes ligadas ao título.</li>
          )}
        </ul>
      </Card>

      <Card>
        <h2 className="font-semibold">Revisão</h2>
        <dl className="mt-3 grid gap-x-8 gap-y-2 text-sm sm:grid-cols-[180px_1fr]">
          <dt className="text-muted">Criada por</dt>
          <dd>
            {l.createdBy?.name ?? '—'} · {formatDate(l.createdAt)}
          </dd>
          <dt className="text-muted">Enviada por</dt>
          <dd>{l.submittedBy ? `${l.submittedBy.name} · ${formatDate(l.submittedAt)}` : '—'}</dd>
          <dt className="text-muted">Revisada por</dt>
          <dd>
            {l.reviewedBy ? `${l.reviewedBy.name} · ${formatDate(l.reviewedAt)}` : '—'}
            {l.reviewNote && <p className="text-muted">“{l.reviewNote}”</p>}
          </dd>
          {l.suspendedAt && (
            <>
              <dt className="text-muted">Suspensa por</dt>
              <dd>
                {l.suspendedBy?.name ?? '—'} · {formatDate(l.suspendedAt)}
                {l.suspendReason && <p className="text-muted">“{l.suspendReason}”</p>}
              </dd>
            </>
          )}
          {l.revokedAt && (
            <>
              <dt className="text-muted">Revogada por</dt>
              <dd>
                {l.revokedBy?.name ?? '—'} · {formatDate(l.revokedAt)}
                {l.revokeReason && <p className="text-muted">“{l.revokeReason}”</p>}
              </dd>
            </>
          )}
        </dl>

        {editable && (
          <div className="mt-4">
            <Button disabled={busy} onClick={submit}>
              Enviar para revisão
            </Button>
          </div>
        )}

        {l.status === 'in_review' && admin.can('licenses.approve') && (
          <form onSubmit={(e) => review('approve', e)} className="mt-4 max-w-xl space-y-3">
            <TextField
              label="Nota da revisão"
              hint="Obrigatória ao recusar"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={2000}
            />
            <div className="flex gap-3">
              <Button type="submit" disabled={busy}>
                Aprovar
              </Button>
              <Button
                type="button"
                variant="danger"
                disabled={busy}
                onClick={() => review('reject')}
              >
                Recusar
              </Button>
            </div>
          </form>
        )}

        {l.status === 'approved' && admin.can('licenses.approve') && (
          <form onSubmit={suspend} className="mt-4 max-w-xl space-y-3">
            <TextField
              label="Motivo da suspensão"
              hint="Temporária e reversível: para as reproduções até a situação ser esclarecida"
              value={suspendReason}
              onChange={(e) => setSuspendReason(e.target.value)}
              required
              minLength={3}
              maxLength={2000}
            />
            <Button type="submit" variant="ghost" disabled={busy}>
              Suspender licença
            </Button>
          </form>
        )}

        {l.status === 'suspended' && admin.can('licenses.approve') && (
          <div className="mt-4">
            <Button disabled={busy} onClick={reinstate}>
              Desfazer suspensão
            </Button>
          </div>
        )}

        {(l.status === 'approved' || l.status === 'suspended') && admin.can('licenses.approve') && (
          <form onSubmit={revoke} className="mt-4 max-w-xl space-y-3">
            <TextField
              label="Motivo da revogação"
              hint="Encerra na hora as reproduções em andamento deste título"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required
              minLength={3}
              maxLength={2000}
            />
            <Button type="submit" variant="danger" disabled={busy}>
              Revogar licença
            </Button>
          </form>
        )}
      </Card>
    </div>
  );
}
