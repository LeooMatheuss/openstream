'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Badge, Spinner } from '@openstream/ui';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { RatingBadge } from '@/components/rating-badge';
import { Poster } from '@/components/title-card';
import { api } from '@/lib/api';
import { formatRuntime, OFFER_LABELS, useCatalog } from '@/lib/use-catalog';

type Detail = Schemas['TitleDetailDto'];

const SOURCE_LABELS: Record<string, string> = {
  tmdb: 'TMDB',
  imdb: 'IMDb',
  wikidata: 'Wikidata',
  internet_archive: 'Internet Archive',
};

export default function TitlePage() {
  const { id } = useParams<{ id: string }>();
  const title = useCatalog(
    () => unwrap(api.GET('/v1/titles/{id}', { params: { path: { id } } })),
    [id],
  );

  if (title.status === 'loading') return <Spinner />;
  if (title.status === 'error') {
    return (
      <Alert tone="error">
        {title.notFound ? 'Título não encontrado ou indisponível para este perfil.' : title.message}
      </Alert>
    );
  }
  const t = title.data;
  const directors = t.crew.filter((c) => c.job === 'Director' || c.job === 'Creator');

  return (
    <article className="space-y-10">
      <header className="relative overflow-hidden rounded-card border border-border">
        {t.backdropUrl && (
          <img
            src={t.backdropUrl}
            alt=""
            className="absolute inset-0 h-full w-full object-cover opacity-25"
          />
        )}
        <div className="relative grid gap-8 p-6 sm:grid-cols-[200px_1fr] sm:p-10">
          <div className="w-40 sm:w-full">
            <Poster url={t.posterUrl} title={t.title} />
          </div>
          <div className="space-y-4">
            <div>
              <h1 className="text-3xl font-bold sm:text-4xl">{t.title}</h1>
              {t.originalTitle !== t.title && (
                <p className="mt-1 text-sm text-muted">Título original: {t.originalTitle}</p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3 text-sm text-muted">
              <RatingBadge id={t.maturityRating?.id} />
              {t.year && <span>{t.year}</span>}
              {t.kind === 'series' && t.seasonCount ? (
                <span>
                  {t.seasonCount} {t.seasonCount === 1 ? 'temporada' : 'temporadas'}
                </span>
              ) : (
                formatRuntime(t.runtimeMinutes) && <span>{formatRuntime(t.runtimeMinutes)}</span>
              )}
              {t.voteAverage !== null && t.voteAverage !== undefined && (
                <span aria-label={`Nota média ${t.voteAverage} de 10 no TMDB`}>
                  ★ {t.voteAverage.toFixed(1)}
                </span>
              )}
            </div>
            {t.genres.length > 0 && (
              <ul className="flex flex-wrap gap-2" aria-label="Gêneros">
                {t.genres.map((g) => (
                  <li key={g.id}>
                    <Link href={`/buscar?genreId=${g.id}`}>
                      <Badge>{g.name}</Badge>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {t.tagline && <p className="italic text-muted">{t.tagline}</p>}
            {t.overview ? (
              <p className="max-w-3xl leading-relaxed">{t.overview}</p>
            ) : (
              <p className="text-muted">Sinopse não disponível.</p>
            )}
            {t.kind === 'movie' && t.playback.available && (
              <PlayButton titleId={t.id} playback={t.playback} />
            )}
            {directors.length > 0 && (
              <p className="text-sm text-muted">
                {t.kind === 'series' ? 'Criação' : 'Direção'}:{' '}
                {directors.map((d, i) => (
                  <span key={d.personId}>
                    {i > 0 && ', '}
                    <Link className="text-fg hover:underline" href={`/pessoa/${d.personId}`}>
                      {d.name}
                    </Link>
                  </span>
                ))}
              </p>
            )}
          </div>
        </div>
      </header>

      <WatchSection watch={t.watch} />
      {t.kind === 'series' && t.seasons.length > 0 && (
        <Seasons titleId={t.id} seasons={t.seasons} />
      )}

      {t.cast.length > 0 && (
        <section aria-labelledby="elenco" className="space-y-3">
          <h2 id="elenco" className="text-lg font-semibold">
            Elenco
          </h2>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {t.cast.map((c) => (
              <li key={c.personId + (c.character ?? '')}>
                <Link
                  href={`/pessoa/${c.personId}`}
                  className="flex items-center gap-3 rounded-card bg-surface p-2 hover:bg-surface-2"
                >
                  {c.profileUrl ? (
                    <img
                      src={c.profileUrl}
                      alt=""
                      loading="lazy"
                      className="size-12 rounded-full object-cover"
                    />
                  ) : (
                    <span
                      aria-hidden
                      className="flex size-12 items-center justify-center rounded-full bg-surface-2 text-sm"
                    >
                      {c.name.slice(0, 1)}
                    </span>
                  )}
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{c.name}</span>
                    {c.character && (
                      <span className="block truncate text-xs text-muted">{c.character}</span>
                    )}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {t.externalLinks.length > 0 && (
        <section aria-labelledby="mais" className="space-y-2">
          <h2 id="mais" className="text-lg font-semibold">
            Mais informações
          </h2>
          <ul className="flex flex-wrap gap-3 text-sm">
            {t.externalLinks
              .filter((l) => l.source !== 'internet_archive')
              .map((l) => (
                <li key={l.url}>
                  <a
                    href={l.url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-muted underline hover:text-fg"
                  >
                    {SOURCE_LABELS[l.source] ?? l.source}
                  </a>
                </li>
              ))}
          </ul>
        </section>
      )}
    </article>
  );
}

function resumeLabel(resume: Detail['playback']['resume']) {
  if (!resume || resume.completed || resume.positionSeconds < 30) return null;
  const minutes = Math.floor(resume.positionSeconds / 60);
  return `Continuar de ${minutes} min`;
}

function PlayButton({ titleId, playback }: { titleId: string; playback: Detail['playback'] }) {
  const resume = resumeLabel(playback.resume);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Link
        href={`/assistir/${titleId}`}
        className="inline-flex items-center gap-2 rounded-lg bg-accent px-5 py-2.5 font-semibold text-white hover:bg-accent-hover"
      >
        ▶ {resume ? 'Continuar' : 'Assistir no Open Stream'}
      </Link>
      {resume && <span className="text-sm text-muted">{resume}</span>}
    </div>
  );
}

function WatchSection({ watch }: { watch: Detail['watch'] }) {
  const hasOffers = watch.providers.length > 0 || watch.archive.length > 0;
  return (
    <section aria-labelledby="onde-assistir" className="space-y-4">
      <h2 id="onde-assistir" className="text-lg font-semibold">
        Onde assistir
      </h2>
      {!hasOffers && (
        <p className="text-sm text-muted">Nenhuma opção conhecida para o Brasil no momento.</p>
      )}
      {watch.archive.length > 0 && (
        <div className="rounded-card border border-success/40 bg-success/10 p-4">
          <p className="font-medium">Grátis no Internet Archive</p>
          <p className="mt-1 text-sm text-muted">
            Acervo aberto. A licença declarada pelo acervo está indicada em cada cópia.
          </p>
          <ul className="mt-3 space-y-2 text-sm">
            {watch.archive.map((a) => (
              <li key={a.identifier} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <a href={a.url} target="_blank" rel="noreferrer" className="font-medium underline">
                  {a.title ?? a.identifier}
                </a>
                {a.licenseUrl && (
                  <a
                    href={a.licenseUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs text-muted underline"
                  >
                    licença
                  </a>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {watch.providers.length > 0 && (
        <div className="space-y-3">
          <ul className="flex flex-wrap gap-3">
            {watch.providers.map((p) => (
              <li key={p.id}>
                <a
                  href={watch.link ?? '#'}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-3 rounded-card border border-border bg-surface px-3 py-2 hover:bg-surface-2"
                >
                  {p.logoUrl && <img src={p.logoUrl} alt="" className="size-9 rounded-lg" />}
                  <span>
                    <span className="block text-sm font-medium">{p.name}</span>
                    <span className="block text-xs text-muted">
                      {p.types.map((type) => OFFER_LABELS[type] ?? type).join(' · ')}
                    </span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted">
            Disponibilidade no Brasil segundo a JustWatch, via TMDB. Os links abrem a página do
            título no TMDB com acesso a cada serviço.
          </p>
        </div>
      )}
    </section>
  );
}

function Seasons({ titleId, seasons }: { titleId: string; seasons: Detail['seasons'] }) {
  const [number, setNumber] = useState(
    seasons.find((s) => s.number > 0)?.number ?? seasons[0]!.number,
  );
  const season = useCatalog(
    () =>
      unwrap(
        api.GET('/v1/titles/{id}/seasons/{number}', { params: { path: { id: titleId, number } } }),
      ),
    [titleId, number],
  );
  return (
    <section aria-labelledby="temporadas" className="space-y-4">
      <div className="flex flex-wrap items-center gap-4">
        <h2 id="temporadas" className="text-lg font-semibold">
          Episódios
        </h2>
        <label className="sr-only" htmlFor="temporada">
          Temporada
        </label>
        <select
          id="temporada"
          value={number}
          onChange={(e) => setNumber(Number(e.target.value))}
          className="rounded-lg border border-border bg-surface px-3 py-2 text-sm"
        >
          {seasons.map((s) => (
            <option key={s.number} value={s.number}>
              {s.name ?? `Temporada ${s.number}`}
            </option>
          ))}
        </select>
      </div>
      {season.status === 'loading' && <Spinner />}
      {season.status === 'error' && <Alert tone="error">{season.message}</Alert>}
      {season.status === 'ready' && (
        <ol className="space-y-3">
          {season.data.episodes.map((e) => (
            <li key={e.number} className="flex gap-4 rounded-card bg-surface p-3">
              {e.stillUrl ? (
                <img
                  src={e.stillUrl}
                  alt=""
                  loading="lazy"
                  className="hidden aspect-video w-40 rounded-lg object-cover sm:block"
                />
              ) : null}
              <div className="min-w-0">
                <p className="font-medium">
                  {e.number}. {e.name ?? `Episódio ${e.number}`}
                </p>
                <p className="text-xs text-muted">
                  {[
                    e.airDate && new Date(`${e.airDate}T12:00:00`).toLocaleDateString('pt-BR'),
                    formatRuntime(e.runtimeMinutes),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                {e.overview && <p className="mt-1 line-clamp-3 text-sm text-muted">{e.overview}</p>}
                {e.playable && (
                  <Link
                    href={`/assistir/${titleId}?temporada=${number}&episodio=${e.number}`}
                    className="mt-2 inline-flex items-center gap-2 rounded-lg bg-accent px-3 py-1.5 text-sm font-semibold text-white hover:bg-accent-hover"
                  >
                    ▶{' '}
                    {e.completed
                      ? 'Assistir de novo'
                      : e.progressSeconds && e.progressSeconds >= 30
                        ? 'Continuar'
                        : 'Assistir'}
                  </Link>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
