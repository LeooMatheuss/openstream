'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Badge, Button, Card, Spinner, TextField } from '@openstream/ui';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useAdmin } from '@/components/admin-context';
import { TitleCuration } from '@/components/title-curation';
import { api, errorMessage, formatDate } from '@/lib/api';

type Detail = Schemas['AdminTitleDetailDto'];

const SOURCES: Record<string, string> = {
  tmdb: 'TMDB',
  imdb: 'IMDb',
  wikidata: 'Wikidata',
  internet_archive: 'Internet Archive',
};
const OFFERS: Record<string, string> = {
  flatrate: 'Assinatura',
  free: 'Grátis',
  ads: 'Com anúncios',
  rent: 'Aluguel',
  buy: 'Compra',
};

export default function TitleAdminPage() {
  const { id } = useParams<{ id: string }>();
  const admin = useAdmin();
  const [title, setTitle] = useState<Detail | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const load = useCallback(() => {
    unwrap(api.GET('/v1/admin/catalog/titles/{id}', { params: { path: { id } } }))
      .then(setTitle)
      .catch((e) => setMessage({ tone: 'error', text: errorMessage(e) }));
  }, [id]);
  useEffect(load, [load]);

  async function setStatus(status: 'published' | 'hidden', event?: FormEvent) {
    event?.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const updated = await unwrap(
        api.POST('/v1/admin/catalog/titles/{id}/status', {
          params: { path: { id } },
          body: status === 'hidden' ? { status, reason: reason.trim() } : { status },
        }),
      );
      setTitle(updated);
      setReason('');
      setMessage({
        tone: 'success',
        text: status === 'hidden' ? 'Título ocultado.' : 'Título publicado.',
      });
    } catch (e) {
      setMessage({ tone: 'error', text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  async function refresh(tmdbId: string) {
    setBusy(true);
    setMessage(null);
    try {
      await unwrap(api.POST('/v1/admin/catalog/import', { body: { tmdbId } }));
      load();
      setMessage({ tone: 'success', text: 'Dados atualizados a partir do TMDB.' });
    } catch (e) {
      setMessage({ tone: 'error', text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  if (!title) return message ? <Alert tone="error">{message.text}</Alert> : <Spinner />;
  const tmdb = title.externalIds.find((e) => e.source === 'tmdb');
  const manage = admin.can('catalog.manage');

  return (
    <div className="space-y-6">
      <Link href="/catalogo" className="text-sm text-muted hover:text-fg">
        ← Catálogo
      </Link>
      <div className="flex gap-6">
        {title.posterUrl && (
          // Pôster servido pela fonte (TMDB ou Internet Archive).
          <img src={title.posterUrl} alt="" className="w-32 rounded-card object-cover" />
        )}
        <div className="space-y-2">
          <h1 className="text-2xl font-bold">{title.title}</h1>
          <p className="text-sm text-muted">
            {[
              title.originalTitle,
              title.year,
              title.kind === 'series' ? 'Série' : 'Filme',
              title.maturityRatingId?.replace('BR-', 'Classificação '),
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {title.status === 'hidden' ? (
            <Badge tone="warning">Oculto</Badge>
          ) : (
            <Badge tone="success">Publicado</Badge>
          )}
          {title.hiddenReason && <p className="text-sm text-muted">Motivo: {title.hiddenReason}</p>}
          <p className="text-xs text-muted">
            Criado em {formatDate(title.createdAt)} · sincronizado em{' '}
            {formatDate(title.lastSyncedAt)}
          </p>
        </div>
      </div>

      {message && <Alert tone={message.tone}>{message.text}</Alert>}

      {manage && (
        <Card>
          <h2 className="font-semibold">Publicação</h2>
          {title.status === 'published' ? (
            <form
              onSubmit={(e) => setStatus('hidden', e)}
              className="mt-3 flex flex-wrap items-end gap-3"
            >
              <div className="w-96 max-w-full">
                <TextField
                  label="Motivo para ocultar (registrado na auditoria)"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  maxLength={500}
                  required
                />
              </div>
              <Button type="submit" variant="danger" disabled={busy || !reason.trim()}>
                Ocultar título
              </Button>
            </form>
          ) : null}
          <div className="mt-3 flex flex-wrap gap-3">
            {title.status === 'hidden' && (
              <Button onClick={() => setStatus('published')} disabled={busy}>
                Publicar novamente
              </Button>
            )}
            {tmdb && (
              <Button variant="secondary" onClick={() => refresh(tmdb.externalId)} disabled={busy}>
                Atualizar dados do TMDB
              </Button>
            )}
          </div>
        </Card>
      )}

      <TitleCuration titleId={title.id} manage={manage} />

      <Card>
        <h2 className="font-semibold">Licenças e vídeo</h2>
        <p className="mt-1 text-sm text-muted">
          Para reproduzir no Open Stream, o título precisa de vídeo pronto e de uma licença
          aprovada.
        </p>
        <div className="mt-3 flex flex-wrap gap-4 text-sm font-semibold">
          {admin.can('licenses.read') && (
            <Link
              href={`/licencas?titleId=${title.id}`}
              className="text-accent-hover hover:underline"
            >
              Ver licenças
            </Link>
          )}
          {admin.can('licenses.manage') && (
            <Link
              href={`/licencas/nova?titleId=${title.id}`}
              className="text-accent-hover hover:underline"
            >
              Nova licença
            </Link>
          )}
          <Link href={`/catalogo/${title.id}/midia`} className="text-accent-hover hover:underline">
            Vídeo
          </Link>
        </div>
      </Card>

      <Card>
        <h2 className="font-semibold">Identificadores externos</h2>
        <ul className="mt-3 space-y-1 text-sm">
          {title.externalIds.map((e) => (
            <li key={e.source + e.externalId}>
              <span className="text-muted">{SOURCES[e.source] ?? e.source}:</span>{' '}
              {e.url ? (
                <a href={e.url} target="_blank" rel="noreferrer" className="underline">
                  {e.externalId}
                </a>
              ) : (
                e.externalId
              )}
              {e.licenseUrl && (
                <>
                  {' · '}
                  <a
                    href={e.licenseUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-muted underline"
                  >
                    licença declarada
                  </a>
                </>
              )}
            </li>
          ))}
        </ul>
      </Card>

      <Card>
        <h2 className="font-semibold">Indícios de direitos (Wikidata)</h2>
        <p className="mt-1 text-xs text-muted">
          Apenas indício para a revisão humana de direitos. Não libera reprodução.
        </p>
        {title.copyrightHints.length === 0 ? (
          <p className="mt-3 text-sm text-muted">Sem informação.</p>
        ) : (
          <ul className="mt-3 flex flex-wrap gap-2">
            {title.copyrightHints.map((h) => (
              <li key={h.id}>
                <Badge>{h.label}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <h2 className="font-semibold">Onde assistir</h2>
        {title.offers.length === 0 ? (
          <p className="mt-3 text-sm text-muted">Nenhuma oferta conhecida.</p>
        ) : (
          <ul className="mt-3 space-y-1 text-sm">
            {title.offers.map((o) => (
              <li key={o.provider + o.type + o.link}>
                {o.provider} — {OFFERS[o.type] ?? o.type} ({o.region}){' '}
                <a href={o.link} target="_blank" rel="noreferrer" className="text-muted underline">
                  link
                </a>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
