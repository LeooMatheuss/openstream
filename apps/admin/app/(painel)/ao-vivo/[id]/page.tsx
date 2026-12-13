'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Button, Card, Spinner, TextField } from '@openstream/ui';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { useAdmin } from '@/components/admin-context';
import { ChannelForm, channelInputOf, type ChannelInput } from '@/components/channel-form';
import { formatDay, LicenseStatus } from '@/components/license-labels';
import { CATEGORY_LABELS, ChannelHealth, ChannelStatus } from '@/components/live-labels';
import { api, errorMessage, formatDate, sendBinary } from '@/lib/api';

type Channel = Schemas['ChannelAdminDto'];
type Message = { tone: 'success' | 'error'; text: string } | null;

export default function ChannelPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { can } = useAdmin();
  const manage = can('live.manage');
  const [channel, setChannel] = useState<Channel | null>(null);
  const [message, setMessage] = useState<Message>(null);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  const [key, setKey] = useState<Schemas['StreamKeyDto'] | null>(null);

  const load = useCallback(() => {
    unwrap(api.GET('/v1/admin/live/channels/{id}', { params: { path: { id } } }))
      .then(setChannel)
      .catch((e) => setMessage({ tone: 'error', text: errorMessage(e) }));
  }, [id]);
  useEffect(load, [load]);
  // A saúde é lida pelo worker a cada 30 segundos.
  useEffect(() => {
    const timer = setInterval(load, 30_000);
    return () => clearInterval(timer);
  }, [load]);

  async function run(action: () => Promise<unknown>, success: string, reload = false) {
    setBusy(true);
    setMessage(null);
    try {
      const result = await action();
      if (reload) load();
      else setChannel(result as Channel);
      setMessage({ tone: 'success', text: success });
    } catch (e) {
      setMessage({ tone: 'error', text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  if (!channel) return message ? <Alert tone="error">{message.text}</Alert> : <Spinner />;
  const c = channel;
  const path = { params: { path: { id } } };

  const save = (input: ChannelInput) =>
    run(
      () => unwrap(api.PUT('/v1/admin/live/channels/{id}', { ...path, body: input })),
      'Alterações salvas.',
    );
  const rotate = async () => {
    if (
      c.hasStreamKey &&
      !window.confirm(
        'Gerar uma chave nova derruba o sinal atual. O encoder precisará da nova chave.',
      )
    )
      return;
    await run(
      async () => {
        const result = await unwrap(api.POST('/v1/admin/live/channels/{id}/stream-key', path));
        setKey(result);
        return result;
      },
      'Chave gerada. Copie agora: ela não será mostrada de novo.',
      true,
    );
  };
  const publish = () =>
    run(() => unwrap(api.POST('/v1/admin/live/channels/{id}/publish', path)), 'Canal publicado.');
  const suspend = (event: FormEvent) => {
    event.preventDefault();
    return run(
      () =>
        unwrap(
          api.POST('/v1/admin/live/channels/{id}/suspend', {
            ...path,
            body: { reason: reason.trim() },
          }),
        ),
      'Canal suspenso. O sinal foi derrubado e as reproduções, encerradas.',
    );
  };
  const remove = async () => {
    if (!window.confirm('Excluir este canal em rascunho?')) return;
    setBusy(true);
    try {
      await unwrap(api.DELETE('/v1/admin/live/channels/{id}', path));
      router.push('/ao-vivo');
    } catch (e) {
      setMessage({ tone: 'error', text: errorMessage(e) });
      setBusy(false);
    }
  };
  const upload = (kind: 'logo' | 'guide') => (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (kind === 'logo') {
      return run(
        () => sendBinary<Channel>('PUT', `/v1/admin/live/channels/${id}/logo`, file),
        'Logotipo atualizado.',
      );
    }
    return run(
      async () => {
        const r = await sendBinary<Schemas['GuideImportDto']>(
          'PUT',
          `/v1/admin/live/channels/${id}/guide`,
          file,
        );
        return r;
      },
      'Guia importado.',
      true,
    );
  };
  const syncGuide = () =>
    run(
      () => unwrap(api.POST('/v1/admin/live/channels/{id}/guide/sync', path)),
      'Guia atualizado.',
      true,
    );

  return (
    <div className="space-y-6">
      <Link href="/ao-vivo" className="text-sm text-muted hover:text-fg">
        ← Canais ao vivo
      </Link>
      <div className="flex flex-wrap items-center gap-4">
        {c.logoUrl && <img src={c.logoUrl} alt="" className="h-14 w-14 rounded object-contain" />}
        <h1 className="text-2xl font-bold">{c.name}</h1>
        <ChannelStatus status={c.status} />
        <ChannelHealth health={c.health} />
      </div>
      <p className="text-sm text-muted">
        {CATEGORY_LABELS[c.category] ?? c.category} · {c.country} · {c.language} ·{' '}
        {c.maturityRatingId?.replace('BR-', 'Classificação ') ?? 'Sem classificação'}
      </p>
      {message && <Alert tone={message.tone}>{message.text}</Alert>}

      {manage && (
        <div className="flex flex-wrap gap-3">
          {c.status !== 'published' && (
            <Button disabled={busy} onClick={publish}>
              Publicar
            </Button>
          )}
          {c.status === 'draft' && (
            <Button variant="danger" disabled={busy} onClick={remove}>
              Excluir rascunho
            </Button>
          )}
        </div>
      )}

      <Card>
        <h2 className="font-semibold">Autorização de distribuição</h2>
        <p className="mt-1 text-sm text-muted">
          O canal só aparece no app com uma licença aprovada (quatro olhos), vigente, com o Brasil
          entre os territórios e streaming autorizado.
        </p>
        <ul className="mt-3 divide-y divide-border text-sm">
          {c.licenses.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center gap-3 py-2">
              <Link href={`/licencas/${l.id}`} className="font-medium hover:underline">
                {l.licensor}
              </Link>
              <LicenseStatus status={l.status} />
              <span className="text-muted">
                {formatDay(l.validFrom)} – {l.validUntil ? formatDay(l.validUntil) : 'sem fim'}
              </span>
            </li>
          ))}
          {c.licenses.length === 0 && <li className="py-2 text-muted">Nenhuma licença.</li>}
        </ul>
        {can('licenses.manage') && (
          <Link
            href={`/licencas/nova?channelId=${c.id}`}
            className="mt-3 inline-block text-sm font-semibold text-accent-hover hover:underline"
          >
            Nova licença
          </Link>
        )}
      </Card>

      <Card>
        <h2 className="font-semibold">Fonte do sinal</h2>
        {c.sourceKind === 'push' ? (
          <div className="mt-2 space-y-3 text-sm">
            <p className="text-muted">
              O parceiro envia H.264/AAC por SRT ou RTMP com a chave do canal. Guardamos só o hash
              da chave; ela é mostrada uma única vez.
            </p>
            {c.ingest && (
              <dl className="grid gap-1 font-mono text-xs">
                <dt className="font-sans text-muted">SRT</dt>
                <dd className="break-all">{c.ingest.srt}</dd>
                <dt className="font-sans text-muted">RTMP</dt>
                <dd className="break-all">{c.ingest.rtmp}</dd>
              </dl>
            )}
            <p>
              {c.hasStreamKey
                ? `Chave gerada em ${formatDate(c.streamKeyRotatedAt)}.`
                : 'Nenhuma chave gerada ainda.'}
            </p>
            {key && (
              <Alert tone="success">
                <p className="font-semibold">Chave (copie agora)</p>
                <p className="mt-1 break-all font-mono text-xs" data-testid="stream-key">
                  {key.streamKey}
                </p>
                <p className="mt-2 break-all font-mono text-xs" data-testid="srt-url">
                  {key.srtUrl}
                </p>
                <p className="mt-1 break-all font-mono text-xs">{key.rtmpUrl}</p>
              </Alert>
            )}
            {manage && c.status !== 'suspended' && (
              <Button variant="secondary" disabled={busy} onClick={rotate}>
                {c.hasStreamKey ? 'Trocar chave' : 'Gerar chave de envio'}
              </Button>
            )}
          </div>
        ) : (
          <p className="mt-2 break-all text-sm">
            HLS oficial: <span className="font-mono text-xs">{c.sourceUrl}</span>
          </p>
        )}
      </Card>

      <Card>
        <h2 className="font-semibold">Saúde</h2>
        <p className="mt-1 text-sm text-muted">
          Última leitura {formatDate(c.healthCheckedAt)}
          {c.healthChangedAt && ` · estado desde ${formatDate(c.healthChangedAt)}`}
          {c.videoCodec && ` · ${c.videoCodec}`}
          {c.width && c.height && ` ${c.width}×${c.height}`}
          {c.bitrateKbps !== null && ` · ${c.bitrateKbps} kbps`}
        </p>
        {c.recentChecks.length > 0 && (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-muted">
                <tr>
                  <th className="py-1 pr-4">Quando</th>
                  <th className="py-1 pr-4">Estado</th>
                  <th className="py-1 pr-4">Taxa</th>
                  <th className="py-1 pr-4">Resolução</th>
                  <th className="py-1">Detalhe</th>
                </tr>
              </thead>
              <tbody>
                {c.recentChecks.map((h) => (
                  <tr key={h.checkedAt}>
                    <td className="py-1 pr-4">{formatDate(h.checkedAt)}</td>
                    <td className="py-1 pr-4">
                      <ChannelHealth health={h.health} />
                    </td>
                    <td className="py-1 pr-4">{h.bitrateKbps ?? '—'} kbps</td>
                    <td className="py-1 pr-4">{h.width ? `${h.width}×${h.height}` : '—'}</td>
                    <td className="py-1 text-muted">{h.detail ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card>
        <h2 className="font-semibold">Guia de programação</h2>
        <p className="mt-1 text-sm text-muted">
          {c.epgSyncedAt ? `Atualizado em ${formatDate(c.epgSyncedAt)}.` : 'Ainda sem guia.'}
          {c.epgUrl && ' O endereço configurado é lido a cada 6 horas.'}
        </p>
        {c.epgError && (
          <div className="mt-2">
            <Alert tone="warning">Última atualização falhou: {c.epgError}</Alert>
          </div>
        )}
        <ul className="mt-3 divide-y divide-border text-sm">
          {c.upcoming.map((p) => (
            <li key={p.startsAt} className="py-1.5">
              <span className="text-muted">{formatDate(p.startsAt)}</span> · {p.title}
            </li>
          ))}
        </ul>
        {manage && (
          <div className="mt-3 flex flex-wrap items-center gap-4">
            <label className="cursor-pointer text-sm font-semibold text-accent-hover hover:underline">
              Enviar arquivo XMLTV
              <input
                type="file"
                accept=".xml,application/xml,text/xml,application/gzip,.gz"
                className="sr-only"
                disabled={busy}
                onChange={upload('guide')}
              />
            </label>
            {c.epgUrl && (
              <Button variant="secondary" disabled={busy} onClick={syncGuide}>
                Atualizar agora
              </Button>
            )}
          </div>
        )}
      </Card>

      <Card>
        <h2 className="font-semibold">Dados do canal</h2>
        {manage && (
          <label className="mt-2 inline-block cursor-pointer text-sm font-semibold text-accent-hover hover:underline">
            Enviar logotipo (PNG, JPEG ou WebP, até 1 MB)
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              disabled={busy}
              onChange={upload('logo')}
            />
          </label>
        )}
        <div className="mt-4">
          <ChannelForm
            key={c.updatedAt}
            initial={channelInputOf(c)}
            busy={busy}
            disabled={!manage}
            submitLabel="Salvar alterações"
            onSubmit={save}
          />
        </div>
      </Card>

      {manage && c.status === 'published' && (
        <Card>
          <h2 className="font-semibold">Suspender</h2>
          <p className="mt-1 text-sm text-muted">
            Tira o canal do app, derruba o sinal e encerra quem estiver assistindo.
          </p>
          <form onSubmit={suspend} className="mt-4 max-w-xl space-y-3">
            <TextField
              label="Motivo"
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <Button type="submit" variant="danger" disabled={busy || !reason.trim()}>
              Suspender canal
            </Button>
          </form>
        </Card>
      )}
    </div>
  );
}
