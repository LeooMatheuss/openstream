'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Badge, Button, Card, SelectField, Spinner, TextField } from '@openstream/ui';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useAdmin } from '@/components/admin-context';
import {
  ANILIST_FORMAT_LABELS,
  ANILIST_RELATION_LABELS,
  animeSeasonLabel,
  LINK_METHOD_LABELS,
} from '@/components/catalog-labels';
import { api, errorMessage, formatDate } from '@/lib/api';

type Detail = Schemas['AnimeDetailDto'];

const OUTCOME_LABELS: Record<string, string> = {
  linked: 'Título ligado ao AniList.',
  updated: 'Dados do AniList atualizados.',
  review: 'Encontramos possíveis correspondências: veja as sugestões em revisão.',
  unmatched: 'Nenhuma obra do AniList corresponde a este título. Ligue pelo id, se souber.',
  conflict: 'A obra encontrada já está em outro título: veja a sugestão em revisão.',
  skipped: 'Nada a fazer: o título não está marcado como anime.',
};

/** Ligação de um título ao AniList: obras e temporadas, revisão e obras relacionadas que faltam. */
export default function AnimeDetailPage() {
  const { id } = useParams<{ id: string }>();
  const admin = useAdmin();
  const manage = admin.can('catalog.manage');
  const [detail, setDetail] = useState<Detail | null>(null);
  const [message, setMessage] = useState<{
    tone: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const path = { params: { path: { titleId: id } } };

  const load = useCallback(() => {
    unwrap(api.GET('/v1/admin/catalog/anime/{titleId}', { params: { path: { titleId: id } } }))
      .then(setDetail)
      .catch((e) => setMessage({ tone: 'error', text: errorMessage(e) }));
  }, [id]);
  useEffect(load, [load]);

  async function run(call: () => Promise<Detail>, success: string) {
    setBusy(true);
    setMessage(null);
    try {
      setDetail(await call());
      setMessage({ tone: 'success', text: success });
    } catch (e) {
      setMessage({ tone: 'error', text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  async function refresh() {
    setBusy(true);
    setMessage(null);
    try {
      const r = await unwrap(api.POST('/v1/admin/catalog/anime/{titleId}/refresh', path));
      setDetail(r.detail);
      setMessage({
        tone: r.outcome === 'unmatched' || r.outcome === 'skipped' ? 'info' : 'success',
        text: OUTCOME_LABELS[r.outcome] ?? r.outcome,
      });
    } catch (e) {
      setMessage({ tone: 'error', text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  if (!detail) return message ? <Alert tone="error">{message.text}</Alert> : <Spinner />;
  const series = detail.title.kind === 'series';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/animes" className="text-sm text-muted hover:underline">
            ← Animes
          </Link>
          <h1 className="mt-1 text-2xl font-bold">{detail.title.title}</h1>
          <p className="text-sm text-muted">
            {[
              series ? 'Série' : 'Filme',
              detail.title.year,
              animeSeasonLabel(detail.season, detail.seasonYear),
              `verificado em ${formatDate(detail.checkedAt)}`,
            ]
              .filter(Boolean)
              .join(' · ')}{' '}
            ·{' '}
            <Link href={`/catalogo/${detail.title.id}`} className="underline">
              ver no catálogo
            </Link>
          </p>
        </div>
        {manage && detail.enabled && (
          <Button variant="secondary" loading={busy} disabled={busy} onClick={refresh}>
            {detail.media.length ? 'Atualizar agora' : 'Procurar no AniList agora'}
          </Button>
        )}
      </div>
      {!detail.enabled && (
        <Alert tone="warning">
          A fonte AniList está desligada nesta instância (<code>ANILIST_ENABLED=false</code>).
        </Alert>
      )}
      {!detail.isAnime && (
        <Alert tone="info">
          Este título não está marcado como anime. Ligar uma obra do AniList marca o título como
          anime (se a curadoria não tiver decidido o contrário).
        </Alert>
      )}
      {message && <Alert tone={message.tone}>{message.text}</Alert>}

      <LinkedMedia
        detail={detail}
        manage={manage}
        busy={busy}
        onSeason={(anilistId, seasonNumber) =>
          run(
            () =>
              unwrap(
                api.PATCH('/v1/admin/catalog/anime/{titleId}/links/{anilistId}', {
                  params: { path: { titleId: id, anilistId } },
                  body: { seasonNumber },
                }),
              ),
            'Temporada salva.',
          )
        }
        onUnlink={(anilistId) =>
          run(
            () =>
              unwrap(
                api.DELETE('/v1/admin/catalog/anime/{titleId}/links/{anilistId}', {
                  params: { path: { titleId: id, anilistId } },
                }),
              ),
            'Obra desligada. A ligação automática não vai trazê-la de volta para este título.',
          )
        }
      />

      <Candidates
        detail={detail}
        manage={manage}
        busy={busy}
        onResolve={(candidateId, action) =>
          run(
            () =>
              unwrap(
                api.POST('/v1/admin/catalog/anime/candidates/{id}/resolve', {
                  params: { path: { id: candidateId } },
                  body: { action },
                }),
              ),
            action === 'accept' ? 'Obra ligada.' : 'Sugestão recusada.',
          )
        }
      />

      {manage && detail.enabled && (
        <LinkById
          series={series}
          seasons={detail.seasonNumbers}
          busy={busy}
          onLink={(anilistId, seasonNumber) =>
            run(
              () =>
                unwrap(
                  api.POST('/v1/admin/catalog/anime/{titleId}/links', {
                    ...path,
                    body: { anilistId, ...(seasonNumber !== undefined ? { seasonNumber } : {}) },
                  }),
                ),
              'Obra ligada.',
            )
          }
        />
      )}

      <Missing detail={detail} />
    </div>
  );
}

function LinkedMedia({
  detail,
  manage,
  busy,
  onSeason,
  onUnlink,
}: {
  detail: Detail;
  manage: boolean;
  busy: boolean;
  onSeason: (anilistId: number, seasonNumber: number | null) => void;
  onUnlink: (anilistId: number) => void;
}) {
  const series = detail.title.kind === 'series';
  return (
    <Card>
      <h2 className="font-semibold">Obras do AniList ligadas</h2>
      {detail.media.length === 0 ? (
        <p className="mt-2 text-sm text-muted">Nenhuma obra ligada.</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-muted">
              <tr>
                <th className="py-2 pr-4">Obra</th>
                <th className="py-2 pr-4">Formato</th>
                <th className="py-2 pr-4">Lançamento</th>
                <th className="py-2 pr-4">Episódios</th>
                {series && <th className="py-2 pr-4">Temporada</th>}
                <th className="py-2 pr-4">Ligação</th>
                <th />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {detail.media.map((m) => (
                <tr key={m.anilistId}>
                  <td className="py-2 pr-4">
                    <a
                      href={m.url}
                      target="_blank"
                      rel="noreferrer"
                      className="font-medium underline"
                    >
                      {m.name}
                    </a>
                    {m.isMain && (
                      <span className="ml-2">
                        <Badge tone="info">Principal</Badge>
                      </span>
                    )}
                    {m.nativeName && <div className="text-xs text-muted">{m.nativeName}</div>}
                  </td>
                  <td className="py-2 pr-4 text-muted">
                    {ANILIST_FORMAT_LABELS[m.format] ?? m.format}
                  </td>
                  <td className="py-2 pr-4 text-muted">
                    {animeSeasonLabel(m.season, m.seasonYear) ?? m.startDate ?? '—'}
                  </td>
                  <td className="py-2 pr-4 text-muted">{m.episodes ?? '—'}</td>
                  {series && (
                    <td className="py-2 pr-4">
                      {manage ? (
                        <select
                          aria-label={`Temporada de ${m.name}`}
                          className="rounded-lg border border-border bg-surface px-2 py-1"
                          value={
                            m.seasonNumber === null || m.seasonNumber === undefined
                              ? ''
                              : String(m.seasonNumber)
                          }
                          disabled={busy}
                          onChange={(e) =>
                            onSeason(
                              m.anilistId,
                              e.target.value === '' ? null : Number(e.target.value),
                            )
                          }
                        >
                          <option value="">—</option>
                          {detail.seasonNumbers.map((n) => (
                            <option key={n} value={n}>
                              {n === 0 ? 'Especiais' : `Temporada ${n}`}
                            </option>
                          ))}
                        </select>
                      ) : (
                        (m.seasonNumber ?? '—')
                      )}
                    </td>
                  )}
                  <td className="py-2 pr-4 text-xs text-muted">
                    {LINK_METHOD_LABELS[m.linkMethod] ?? m.linkMethod}
                    {m.score !== null &&
                      m.score !== undefined &&
                      ` (${Math.round(m.score * 100)}%)`}
                  </td>
                  <td className="py-2 text-right">
                    {manage && (
                      <Button
                        variant="ghost"
                        disabled={busy}
                        aria-label={`Desligar ${m.name}`}
                        onClick={() => {
                          if (window.confirm(`Desligar "${m.name}" deste título?`))
                            onUnlink(m.anilistId);
                        }}
                      >
                        Desligar
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function Candidates({
  detail,
  manage,
  busy,
  onResolve,
}: {
  detail: Detail;
  manage: boolean;
  busy: boolean;
  onResolve: (candidateId: string, action: 'accept' | 'reject') => void;
}) {
  if (!detail.candidates.length) return null;
  return (
    <Card>
      <h2 className="font-semibold">Sugestões em revisão</h2>
      <p className="mt-1 text-sm text-muted">
        A busca no AniList encontrou obras parecidas, mas sem confiança para ligar sozinha.
      </p>
      <ul className="mt-3 divide-y divide-border">
        {detail.candidates.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="text-sm">
              <a href={c.url} target="_blank" rel="noreferrer" className="font-medium underline">
                {c.name}
              </a>
              <div className="text-xs text-muted">
                {[
                  c.englishName,
                  c.nativeName,
                  ANILIST_FORMAT_LABELS[c.format] ?? c.format,
                  c.year,
                  c.episodes ? `${c.episodes} episódio(s)` : null,
                  c.score !== null && c.score !== undefined
                    ? `confiança ${Math.round(c.score * 100)}%`
                    : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
              {c.conflictTitle && (
                <p className="mt-1 text-xs text-warning">
                  Já ligada a{' '}
                  <Link href={`/animes/${c.conflictTitle.id}`} className="underline">
                    {c.conflictTitle.title}
                  </Link>
                  : possível duplicata no catálogo.
                </p>
              )}
            </div>
            {manage && (
              <div className="flex gap-2">
                <Button
                  disabled={busy || !!c.conflictTitle}
                  aria-label={`Ligar ${c.name}`}
                  onClick={() => onResolve(c.id, 'accept')}
                >
                  Ligar
                </Button>
                <Button
                  variant="secondary"
                  disabled={busy}
                  aria-label={`Recusar ${c.name}`}
                  onClick={() => onResolve(c.id, 'reject')}
                >
                  Recusar
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function LinkById({
  series,
  seasons,
  busy,
  onLink,
}: {
  series: boolean;
  seasons: number[];
  busy: boolean;
  onLink: (anilistId: number, seasonNumber?: number | null) => void;
}) {
  const [value, setValue] = useState('');
  const [season, setSeason] = useState('auto');
  const anilistId = Number(value.match(/(\d+)\/?$/)?.[1] ?? NaN);
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!Number.isSafeInteger(anilistId) || anilistId < 1) return;
    onLink(anilistId, season === 'auto' ? undefined : season === '' ? null : Number(season));
  }
  return (
    <Card>
      <h2 className="font-semibold">Ligar por id do AniList</h2>
      <form onSubmit={submit} className="mt-3 flex flex-wrap items-end gap-3">
        <div className="w-80">
          <TextField
            label="Id ou endereço da obra"
            hint="Ex.: 1 ou https://anilist.co/anime/1"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </div>
        {series && (
          <div className="w-48">
            <SelectField
              label="Temporada"
              value={season}
              onChange={(e) => setSeason(e.target.value)}
            >
              <option value="auto">Pela data de estreia</option>
              <option value="">Nenhuma</option>
              {seasons.map((n) => (
                <option key={n} value={n}>
                  {n === 0 ? 'Especiais' : `Temporada ${n}`}
                </option>
              ))}
            </SelectField>
          </div>
        )}
        <Button type="submit" disabled={busy || !Number.isSafeInteger(anilistId) || anilistId < 1}>
          Ligar obra
        </Button>
      </form>
    </Card>
  );
}

function Missing({ detail }: { detail: Detail }) {
  if (!detail.missing.length) return null;
  return (
    <Card>
      <h2 className="font-semibold">Obras relacionadas que não estão no catálogo</h2>
      <p className="mt-1 text-sm text-muted">
        O AniList relaciona estas obras às ligadas aqui, mas nenhuma está em um título do catálogo.
        Se o TMDB tiver a obra, importe-a no Catálogo; se for parte deste título (uma temporada, por
        exemplo), ligue-a pelo id.
      </p>
      <ul className="mt-3 space-y-1 text-sm">
        {detail.missing.map((m) => (
          <li key={m.anilistId}>
            <Badge>{ANILIST_RELATION_LABELS[m.relation] ?? m.relation}</Badge>{' '}
            <a href={m.url} target="_blank" rel="noreferrer" className="underline">
              {m.name}
            </a>{' '}
            <span className="text-muted">
              · {ANILIST_FORMAT_LABELS[m.format] ?? m.format}
              {m.year ? ` · ${m.year}` : ''} · id {m.anilistId}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
