'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  SelectField,
  Spinner,
  TextField,
} from '@openstream/ui';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useAdmin } from '@/components/admin-context';
import {
  ACTION_LABELS,
  EVENT_LABELS,
  KIND_LABELS,
  ModerationStatus,
  REASON_LABELS,
} from '@/components/moderation-labels';
import { api, errorMessage, formatDate } from '@/lib/api';

type Report = Schemas['ModerationDetailDto'];
type Action = Schemas['ApplyActionDto']['action'];
type Message = { tone: 'success' | 'error'; text: string } | null;

export default function ModerationReportPage() {
  const { id } = useParams<{ id: string }>();
  const admin = useAdmin();
  const [report, setReport] = useState<Report | null>(null);
  const [message, setMessage] = useState<Message>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [action, setAction] = useState<Action | ''>('');
  const [actionReason, setActionReason] = useState('');
  const [interim, setInterim] = useState(true);
  const [decision, setDecision] = useState<'upheld' | 'dismissed'>('upheld');
  const [resolution, setResolution] = useState('');

  const load = useCallback(() => {
    unwrap(api.GET('/v1/admin/moderation/reports/{id}', { params: { path: { id } } }))
      .then(setReport)
      .catch((e) => setMessage({ tone: 'error', text: errorMessage(e) }));
  }, [id]);
  useEffect(load, [load]);

  async function run(fn: () => Promise<Report>, success: string) {
    setBusy(true);
    setMessage(null);
    try {
      setReport(await fn());
      setMessage({ tone: 'success', text: success });
      return true;
    } catch (e) {
      setMessage({ tone: 'error', text: errorMessage(e) });
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (!report) return message ? <Alert tone="error">{message.text}</Alert> : <Spinner />;
  const r = report;
  const path = { params: { path: { id } } };
  const open = r.status === 'open' || r.status === 'in_review';
  const manage = admin.can('moderation.manage');
  const actions: Action[] =
    r.subject.kind === 'title'
      ? ['title_hidden', 'license_suspended']
      : ['channel_suspended', 'license_suspended'];
  const subjectHref =
    r.subject.kind === 'title' ? `/catalogo/${r.subject.id}` : `/ao-vivo/${r.subject.id}`;

  const claim = () =>
    run(
      () => unwrap(api.POST('/v1/admin/moderation/reports/{id}/claim', path)),
      'Análise assumida.',
    );
  const addNote = async (e: FormEvent) => {
    e.preventDefault();
    if (
      await run(
        () =>
          unwrap(
            api.POST('/v1/admin/moderation/reports/{id}/notes', { ...path, body: { body: note } }),
          ),
        'Anotação registrada.',
      )
    )
      setNote('');
  };
  const apply = async (e: FormEvent) => {
    e.preventDefault();
    if (!action) return;
    await run(
      () =>
        unwrap(
          api.POST('/v1/admin/moderation/reports/{id}/action', {
            ...path,
            body: { action, reason: actionReason, interim },
          }),
        ),
      'Conteúdo retirado do ar. Quem estava assistindo foi interrompido.',
    );
  };
  const lift = () =>
    run(
      () => unwrap(api.POST('/v1/admin/moderation/reports/{id}/lift', { ...path, body: {} })),
      'Retirada desfeita.',
    );
  const resolve = async (e: FormEvent) => {
    e.preventDefault();
    await run(
      () =>
        unwrap(
          api.POST('/v1/admin/moderation/reports/{id}/resolve', {
            ...path,
            body: { decision, note: resolution },
          }),
        ),
      'Análise concluída. Quem denunciou foi avisado por e-mail.',
    );
  };

  return (
    <div className="space-y-6">
      <Link href="/moderacao" className="text-sm text-muted hover:text-fg">
        ← Moderação
      </Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">
          {KIND_LABELS[r.kind]}:{' '}
          <Link href={subjectHref} className="hover:underline">
            {r.subject.name}
          </Link>
        </h1>
        <ModerationStatus status={r.status} />
        {r.action && (
          <Badge tone="warning">
            {ACTION_LABELS[r.action]}
            {r.interim && ' (cautelar)'}
          </Badge>
        )}
      </div>
      {message && <Alert tone={message.tone}>{message.text}</Alert>}

      <Card>
        <h2 className="font-semibold">Denúncia</h2>
        <dl className="mt-3 grid gap-x-8 gap-y-2 text-sm sm:grid-cols-[200px_1fr]">
          <dt className="text-muted">Motivo</dt>
          <dd>{REASON_LABELS[r.reason] ?? r.reason}</dd>
          <dt className="text-muted">Conteúdo</dt>
          <dd>
            {r.subject.kind === 'title' ? 'Título' : 'Canal ao vivo'} · situação atual:{' '}
            {r.subject.status}
            {r.subject.playableLicenseId ? (
              <>
                {' '}
                ·{' '}
                <Link href={`/licencas/${r.subject.playableLicenseId}`} className="underline">
                  licença valendo
                </Link>
              </>
            ) : (
              ' · sem licença valendo agora'
            )}
          </dd>
          <dt className="text-muted">Recebida</dt>
          <dd>{formatDate(r.createdAt)}</dd>
          <dt className="text-muted">Prazo</dt>
          <dd>{formatDate(r.dueAt)}</dd>
          <dt className="text-muted">Responsável</dt>
          <dd>{r.assignedTo?.name ?? '—'}</dd>
          {r.reporter && (
            <>
              <dt className="text-muted">Quem denunciou</dt>
              <dd>{r.reporter.name}</dd>
            </>
          )}
          {r.claimant && (
            <>
              <dt className="text-muted">Titular</dt>
              <dd>
                {r.claimant.name}
                {r.claimant.organization && ` · ${r.claimant.organization}`} ·{' '}
                <a href={`mailto:${r.claimant.email}`} className="underline">
                  {r.claimant.email}
                </a>
                <div className="text-xs text-muted">
                  E-mail confirmado em {formatDate(r.claimant.confirmedAt)}
                </div>
              </dd>
              <dt className="text-muted">Obra e direito</dt>
              <dd className="whitespace-pre-wrap">{r.claimant.workDescription}</dd>
              <dt className="text-muted">Comprovação</dt>
              <dd>
                {r.claimant.evidenceUrl ? (
                  <a
                    href={r.claimant.evidenceUrl}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="underline"
                  >
                    {r.claimant.evidenceUrl}
                  </a>
                ) : (
                  '—'
                )}
              </dd>
            </>
          )}
          <dt className="text-muted">Detalhes</dt>
          <dd className="whitespace-pre-wrap">{r.details ?? '—'}</dd>
          {r.otherOpenReports > 0 && (
            <>
              <dt className="text-muted">Outras em aberto</dt>
              <dd>{r.otherOpenReports} sobre o mesmo conteúdo</dd>
            </>
          )}
          {r.resolvedAt && (
            <>
              <dt className="text-muted">Decisão</dt>
              <dd>
                {r.resolvedBy?.name ?? '—'} · {formatDate(r.resolvedAt)}
                {r.resolutionNote && <p className="text-muted">“{r.resolutionNote}”</p>}
              </dd>
            </>
          )}
        </dl>
        {open && manage && !r.assignedTo && (
          <div className="mt-4">
            <Button disabled={busy} onClick={claim}>
              Assumir a análise
            </Button>
          </div>
        )}
      </Card>

      {open && manage && (
        <Card>
          <h2 className="font-semibold">Retirada do ar</h2>
          {r.action ? (
            <div className="mt-3 space-y-3 text-sm">
              <p>
                Aplicada: {ACTION_LABELS[r.action]}
                {r.interim && ' (cautelar, enquanto a análise não termina)'}.
              </p>
              <Button variant="ghost" disabled={busy} onClick={lift}>
                Desfazer a retirada
              </Button>
            </div>
          ) : (
            <form onSubmit={apply} className="mt-3 max-w-xl space-y-3">
              <SelectField
                label="Ação"
                value={action}
                onChange={(e) => setAction(e.target.value as Action)}
                required
              >
                <option value="">Escolha…</option>
                {actions.map((a) => (
                  <option key={a} value={a}>
                    {ACTION_LABELS[a]}
                  </option>
                ))}
              </SelectField>
              <TextField
                label="Motivo"
                hint="Fica no histórico do conteúdo e na auditoria"
                value={actionReason}
                onChange={(e) => setActionReason(e.target.value)}
                required
                minLength={3}
                maxLength={2000}
              />
              <Checkbox
                label="Cautelar (enquanto a análise não termina)"
                checked={interim}
                onChange={(e) => setInterim(e.target.checked)}
              />
              <Button type="submit" variant="danger" disabled={busy}>
                Retirar do ar
              </Button>
            </form>
          )}
        </Card>
      )}

      {open && manage && (
        <Card>
          <h2 className="font-semibold">Concluir</h2>
          <form onSubmit={resolve} className="mt-3 max-w-xl space-y-3">
            <SelectField
              label="Decisão"
              value={decision}
              onChange={(e) => setDecision(e.target.value as 'upheld' | 'dismissed')}
            >
              <option value="upheld">Procedente</option>
              <option value="dismissed">Improcedente</option>
            </SelectField>
            <TextField
              label="Explicação"
              hint="Enviada por e-mail para quem denunciou"
              value={resolution}
              onChange={(e) => setResolution(e.target.value)}
              required
              minLength={3}
              maxLength={4000}
            />
            {decision === 'dismissed' && r.action && (
              <p className="text-sm text-warning">
                Desfaça a retirada antes de concluir como improcedente.
              </p>
            )}
            <Button type="submit" disabled={busy}>
              Concluir análise
            </Button>
          </form>
        </Card>
      )}

      <Card>
        <h2 className="font-semibold">Histórico</h2>
        <ol className="mt-3 space-y-2 text-sm">
          {r.events.map((e) => (
            <li key={e.id}>
              <span className="text-muted">{formatDate(e.createdAt)}</span> ·{' '}
              {EVENT_LABELS[e.kind] ?? e.kind}
              {e.actor && ` · ${e.actor.name}`}
              {e.body && <p className="whitespace-pre-wrap text-muted">{e.body}</p>}
            </li>
          ))}
        </ol>
        {manage && (
          <form onSubmit={addNote} className="mt-4 flex max-w-xl items-end gap-3">
            <div className="flex-1">
              <TextField
                label="Anotação interna"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                required
                maxLength={4000}
              />
            </div>
            <Button type="submit" variant="ghost" disabled={busy}>
              Anotar
            </Button>
          </form>
        )}
      </Card>
    </div>
  );
}
