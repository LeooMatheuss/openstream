'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Badge, Button, Card, SelectField, Spinner, TextField } from '@openstream/ui';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useAdmin } from '@/components/admin-context';
import { AudioTracksEditor, MarkersEditor } from '@/components/media-tracks';
import {
  API_URL,
  api,
  errorMessage,
  formatBytes,
  formatDate,
  formatDuration,
  sendBinary,
} from '@/lib/api';

type Asset = Schemas['MediaAssetDto'];
type Title = Schemas['AdminTitleDetailDto'];
type Message = { tone: 'success' | 'error'; text: string } | null;

const STATUS = {
  uploading: { tone: 'info', label: 'Recebendo arquivo' },
  queued: { tone: 'info', label: 'Na fila' },
  processing: { tone: 'warning', label: 'Processando' },
  ready: { tone: 'success', label: 'Pronto' },
  failed: { tone: 'error', label: 'Falhou' },
  archived: { tone: 'info', label: 'Substituído' },
} as const;
const BUSY = new Set(['uploading', 'queued', 'processing']);
const LANGUAGES = [
  ['pt-BR', 'Português'],
  ['en', 'English'],
  ['es', 'Español'],
  ['fr', 'Français'],
] as const;

export default function TitleMediaPage() {
  const { id } = useParams<{ id: string }>();
  const admin = useAdmin();
  const canManage = admin.can('media.manage');
  const [title, setTitle] = useState<Title | null>(null);
  const [assets, setAssets] = useState<Asset[] | null>(null);
  const [message, setMessage] = useState<Message>(null);

  const load = useCallback(
    () =>
      unwrap(api.GET('/v1/admin/media', { params: { query: { titleId: id } } }))
        .then(setAssets)
        .catch((e) => setMessage({ tone: 'error', text: errorMessage(e) })),
    [id],
  );
  useEffect(() => {
    unwrap(api.GET('/v1/admin/catalog/titles/{id}', { params: { path: { id } } }))
      .then(setTitle)
      .catch((e) => setMessage({ tone: 'error', text: errorMessage(e) }));
    void load();
  }, [id, load]);

  // Enquanto algo estiver em andamento, acompanha o progresso.
  const pending = assets?.some((a) => BUSY.has(a.status)) ?? false;
  useEffect(() => {
    if (!pending) return;
    const timer = window.setInterval(load, 3000);
    return () => window.clearInterval(timer);
  }, [pending, load]);

  if (!title || !assets) return message ? <Alert tone="error">{message.text}</Alert> : <Spinner />;
  const series = title.kind === 'series';
  const archiveItems = title.externalIds.filter((e) => e.source === 'internet_archive');

  return (
    <div className="space-y-6">
      <Link href={`/catalogo/${id}`} className="text-sm text-muted hover:text-fg">
        ← {title.title}
      </Link>
      <h1 className="text-2xl font-bold">Vídeo: {title.title}</h1>
      <p className="max-w-3xl text-sm text-muted">
        O arquivo original é convertido em 360p a 1080p (H.264 + AAC), com manifestos DASH e HLS.
        Ele só fica disponível para quem assiste quando há também uma licença aprovada e vigente.
      </p>
      {message && <Alert tone={message.tone}>{message.text}</Alert>}

      {canManage && (
        <div className="grid gap-6 lg:grid-cols-2">
          <UploadCard titleId={id} series={series} onDone={load} onMessage={setMessage} />
          <ArchiveCard
            titleId={id}
            series={series}
            items={archiveItems.map((e) => e.externalId)}
            onDone={load}
            onMessage={setMessage}
          />
        </div>
      )}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Arquivos</h2>
        {assets.length === 0 && <p className="text-sm text-muted">Nenhum vídeo enviado.</p>}
        {assets.map((a) => (
          <AssetCard
            key={a.id}
            asset={a}
            canManage={canManage}
            onChange={load}
            onMessage={setMessage}
          />
        ))}
      </section>
    </div>
  );
}

function EpisodeFields({
  value,
  onChange,
}: {
  value: { season: string; episode: string };
  onChange: (v: { season: string; episode: string }) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <TextField
        label="Temporada"
        type="number"
        min={0}
        required
        value={value.season}
        onChange={(e) => onChange({ ...value, season: e.target.value })}
      />
      <TextField
        label="Episódio"
        type="number"
        min={0}
        required
        value={value.episode}
        onChange={(e) => onChange({ ...value, episode: e.target.value })}
      />
    </div>
  );
}

const target = (titleId: string, series: boolean, ep: { season: string; episode: string }) => ({
  titleId,
  ...(series ? { seasonNumber: Number(ep.season), episodeNumber: Number(ep.episode) } : {}),
});

/** Envio em partes: cada parte é conferida pela API e gravada direto no armazenamento S3. */
function UploadCard({
  titleId,
  series,
  onDone,
  onMessage,
}: {
  titleId: string;
  series: boolean;
  onDone: () => Promise<unknown>;
  onMessage: (m: Message) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [ep, setEp] = useState({ season: '1', episode: '1' });
  const [progress, setProgress] = useState<number | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  async function upload(event: FormEvent) {
    event.preventDefault();
    if (!file) return;
    onMessage(null);
    abort.current = new AbortController();
    setProgress(0);
    try {
      const { asset, partSize } = await unwrap(
        api.POST('/v1/admin/media/uploads', {
          body: { ...target(titleId, series, ep), fileName: file.name, sizeBytes: file.size },
        }),
      );
      await onDone();
      const parts = Math.max(1, Math.ceil(file.size / partSize));
      for (let part = 1; part <= parts; part++) {
        const chunk = file.slice((part - 1) * partSize, part * partSize);
        await sendBinary(
          'PUT',
          `/v1/admin/media/${asset.id}/parts/${part}`,
          chunk,
          abort.current.signal,
        );
        setProgress(Math.round((part / parts) * 100));
      }
      await unwrap(
        api.POST('/v1/admin/media/{id}/complete', { params: { path: { id: asset.id } } }),
      );
      onMessage({
        tone: 'success',
        text: 'Arquivo recebido. O processamento começa em instantes.',
      });
      setFile(null);
    } catch (e) {
      if (!abort.current.signal.aborted) onMessage({ tone: 'error', text: errorMessage(e) });
    } finally {
      setProgress(null);
      await onDone();
    }
  }

  return (
    <Card>
      <h2 className="font-semibold">Enviar arquivo</h2>
      <form onSubmit={upload} className="mt-3 space-y-3">
        {series && <EpisodeFields value={ep} onChange={setEp} />}
        <input
          type="file"
          accept="video/*,.mkv,.ts"
          required
          disabled={progress !== null}
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          className="block w-full text-sm"
        />
        {file && <p className="text-xs text-muted">{formatBytes(file.size)}</p>}
        {progress !== null && (
          <div>
            <progress max={100} value={progress} className="w-full" aria-label="Envio do arquivo" />
            <p className="text-xs text-muted">
              Enviando… {progress}%. Mantenha esta página aberta.
            </p>
          </div>
        )}
        <Button type="submit" disabled={!file || progress !== null}>
          Enviar
        </Button>
      </form>
    </Card>
  );
}

function ArchiveCard({
  titleId,
  series,
  items,
  onDone,
  onMessage,
}: {
  titleId: string;
  series: boolean;
  items: string[];
  onDone: () => Promise<unknown>;
  onMessage: (m: Message) => void;
}) {
  const [identifier, setIdentifier] = useState(items[0] ?? '');
  const [ep, setEp] = useState({ season: '1', episode: '1' });
  const [busy, setBusy] = useState(false);

  async function importItem(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    onMessage(null);
    try {
      await unwrap(
        api.POST('/v1/admin/media/archive-imports', {
          body: { ...target(titleId, series, ep), identifier },
        }),
      );
      onMessage({
        tone: 'success',
        text: 'Importação iniciada. O vídeo é baixado e processado pelo worker.',
      });
      await onDone();
    } catch (e) {
      onMessage({ tone: 'error', text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <h2 className="font-semibold">Importar do Internet Archive</h2>
      {items.length === 0 ? (
        <p className="mt-3 text-sm text-muted">
          Nenhum item do acervo está ligado a este título. Ligue um em Revisão do acervo.
        </p>
      ) : (
        <form onSubmit={importItem} className="mt-3 space-y-3">
          {series && <EpisodeFields value={ep} onChange={setEp} />}
          <SelectField
            label="Item do acervo"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
          >
            {items.map((i) => (
              <option key={i} value={i}>
                {i}
              </option>
            ))}
          </SelectField>
          <p className="text-xs text-muted">
            Só importe o que tiver licença aprovada ou for confirmadamente de domínio público.
          </p>
          <Button type="submit" disabled={busy || !identifier}>
            Importar vídeo
          </Button>
        </form>
      )}
    </Card>
  );
}

function AssetCard({
  asset: a,
  canManage,
  onChange,
  onMessage,
}: {
  asset: Asset;
  canManage: boolean;
  onChange: () => Promise<unknown>;
  onMessage: (m: Message) => void;
}) {
  const [language, setLanguage] = useState<string>('pt-BR');
  const [busy, setBusy] = useState(false);
  const status = STATUS[a.status as keyof typeof STATUS] ?? {
    tone: 'info' as const,
    label: a.status,
  };

  async function act(action: () => Promise<unknown>, success: string) {
    setBusy(true);
    onMessage(null);
    try {
      await action();
      onMessage({ tone: 'success', text: success });
      await onChange();
    } catch (e) {
      onMessage({ tone: 'error', text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  const addSubtitle = (file: File) => {
    const label = LANGUAGES.find(([code]) => code === language)?.[1] ?? language;
    return act(
      () =>
        sendBinary(
          'POST',
          `/v1/admin/media/${a.id}/text-tracks?language=${encodeURIComponent(language)}&label=${encodeURIComponent(label)}`,
          file,
        ),
      'Legenda adicionada.',
    );
  };

  const where =
    a.seasonNumber !== null && a.seasonNumber !== undefined
      ? `T${a.seasonNumber} E${a.episodeNumber}`
      : 'do filme';
  return (
    <Card>
      <article aria-label={`Vídeo ${where} (${status.label})`} className="flex flex-wrap gap-6">
        {a.hasPoster && (
          <img
            src={`${API_URL}/v1/admin/media/${a.id}/poster`}
            alt=""
            className="aspect-video w-48 rounded-lg object-cover"
          />
        )}
        <div className="min-w-0 flex-1 space-y-2 text-sm">
          <div className="flex flex-wrap items-center gap-3">
            {a.seasonNumber !== null && a.seasonNumber !== undefined && (
              <span className="font-semibold">
                T{a.seasonNumber} E{a.episodeNumber}
              </span>
            )}
            <Badge tone={status.tone}>{status.label}</Badge>
            <span className="text-muted">
              {a.source === 'internet_archive'
                ? `Internet Archive · ${a.sourceRef}`
                : 'Envio direto'}
            </span>
          </div>
          <p className="text-muted">
            {a.originalFilename ?? '—'} · {formatBytes(a.sizeBytes)} · duração{' '}
            {formatDuration(a.durationSeconds)}
            {a.width && ` · original ${a.width}×${a.height}`}
          </p>
          {a.status === 'uploading' && a.sizeBytes ? (
            <progress
              max={a.sizeBytes}
              value={a.uploadedBytes}
              className="w-full"
              aria-label="Recebimento"
            />
          ) : null}
          {a.status === 'processing' && (
            <progress max={100} value={a.progress} className="w-full" aria-label="Processamento" />
          )}
          {a.error && <p className="text-error">{a.error}</p>}
          {a.renditions.length > 0 && (
            <p className="text-muted">
              Qualidades: {a.renditions.map((r) => `${r.height}p`).join(', ')}
            </p>
          )}
          <p className="text-xs text-muted">
            Criado {formatDate(a.createdAt)}
            {a.readyAt && ` · pronto ${formatDate(a.readyAt)}`}
          </p>

          {a.status === 'ready' && (
            <AudioTracksEditor
              key={`audio-${a.updatedAt}`}
              asset={a}
              canManage={canManage}
              run={act}
              busy={busy}
            />
          )}
          {(a.status === 'ready' || a.status === 'queued') && (
            <MarkersEditor
              key={`markers-${a.updatedAt}-${a.markers.length}`}
              asset={a}
              canManage={canManage && a.status === 'ready'}
              run={act}
              busy={busy}
            />
          )}

          {a.status === 'ready' && (
            <div className="space-y-2 pt-2">
              <p className="font-medium">Legendas</p>
              <ul className="space-y-1">
                {a.textTracks.map((t) => (
                  <li key={t.id} className="flex items-center gap-3">
                    <span>
                      {t.label} ({t.language})
                    </span>
                    {canManage && (
                      <Button
                        variant="ghost"
                        disabled={busy}
                        onClick={() =>
                          act(
                            () =>
                              unwrap(
                                api.DELETE('/v1/admin/media/{id}/text-tracks/{trackId}', {
                                  params: { path: { id: a.id, trackId: t.id } },
                                }),
                              ),
                            'Legenda removida.',
                          )
                        }
                      >
                        Remover
                      </Button>
                    )}
                  </li>
                ))}
                {a.textTracks.length === 0 && <li className="text-muted">Nenhuma.</li>}
              </ul>
              {canManage && (
                <div className="flex flex-wrap items-end gap-3">
                  <div className="w-40">
                    <SelectField
                      label="Idioma"
                      value={language}
                      onChange={(e) => setLanguage(e.target.value)}
                    >
                      {LANGUAGES.map(([code, label]) => (
                        <option key={code} value={code}>
                          {label}
                        </option>
                      ))}
                    </SelectField>
                  </div>
                  <label className="cursor-pointer pb-2 font-semibold text-accent-hover hover:underline">
                    Enviar legenda (.srt ou .vtt)
                    <input
                      type="file"
                      accept=".srt,.vtt,text/vtt"
                      className="sr-only"
                      disabled={busy}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (file) void addSubtitle(file);
                      }}
                    />
                  </label>
                </div>
              )}
            </div>
          )}

          {canManage && a.status !== 'processing' ? (
            <div className="flex flex-wrap gap-3 pt-2">
              {a.canReprocess && (
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => {
                    if (
                      window.confirm(
                        'Processar de novo a partir do original? Uma versão nova é gerada com todas as faixas de áudio do arquivo, as mesmas legendas e marcações, e substitui esta quando ficar pronta.',
                      )
                    ) {
                      void act(
                        () =>
                          unwrap(
                            api.POST('/v1/admin/media/{id}/reprocess', {
                              params: { path: { id: a.id } },
                            }),
                          ),
                        'Reprocessamento na fila.',
                      );
                    }
                  }}
                >
                  Reprocessar
                </Button>
              )}
              <Button
                variant="danger"
                disabled={busy}
                onClick={() => {
                  if (window.confirm('Excluir este vídeo e todos os arquivos dele?')) {
                    void act(
                      () =>
                        unwrap(
                          api.DELETE('/v1/admin/media/{id}', { params: { path: { id: a.id } } }),
                        ),
                      'Vídeo excluído.',
                    );
                  }
                }}
              >
                Excluir
              </Button>
            </div>
          ) : null}
        </div>
      </article>
    </Card>
  );
}
