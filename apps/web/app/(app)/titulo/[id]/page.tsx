'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Badge, Spinner } from '@openstream/ui';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { RatingBadge } from '@/components/rating-badge';
import { ReportButton } from '@/components/report-button';
import { Poster, TitleCard } from '@/components/title-card';
import { Trailers } from '@/components/trailer';
import { api } from '@/lib/api';
import { sendSignal } from '@/lib/recommendations';
import { useGenreName } from '@/lib/genres';
import { useErrorMessage } from '@/lib/use-error-message';
import { formatRuntime, useCatalog } from '@/lib/use-catalog';

type Detail = Schemas['TitleDetailDto'];

type Voice = Detail['voices'][number]['person'];

const SOURCE_LABELS: Record<string, string> = {
  tmdb: 'TMDB',
  imdb: 'IMDb',
  wikidata: 'Wikidata',
  internet_archive: 'Internet Archive',
  anilist: 'AniList',
  mal: 'MyAnimeList',
  kitsu: 'Kitsu',
};

export default function TitlePage() {
  const tr = useTranslations('title');
  const genreName = useGenreName();
  const { id } = useParams<{ id: string }>();
  const title = useCatalog(
    () => unwrap(api.GET('/v1/titles/{id}', { params: { path: { id } } })),
    [id],
  );
  // Abrir a página é um sinal de navegação (só com o consentimento do perfil).
  useEffect(() => {
    if (title.status === 'ready') sendSignal(id, 'view');
  }, [id, title.status]);

  if (title.status === 'loading') return <Spinner />;
  if (title.status === 'error') {
    return <Alert tone="error">{title.notFound ? tr('notFound') : title.message}</Alert>;
  }
  const t = title.data;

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
                <p className="mt-1 text-sm text-muted">
                  {tr('originalTitle', { title: t.originalTitle })}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3 text-sm text-muted">
              <RatingBadge id={t.maturityRating?.id} />
              {t.isAnime && <Badge>{tr('anime')}</Badge>}
              {t.anime?.season && t.anime.seasonYear && (
                <span>
                  {tr('animeSeason', {
                    season: tr(`animeSeasons.${t.anime.season}`),
                    year: t.anime.seasonYear,
                  })}
                </span>
              )}
              {t.format && t.format !== 'movie' && t.format !== 'tv' && (
                <span>{tr(`formats.${t.format}`)}</span>
              )}
              {t.year && <span>{t.year}</span>}
              {t.kind === 'series' && t.seasonCount ? (
                <span>{tr('seasonCount', { count: t.seasonCount })}</span>
              ) : (
                formatRuntime(t.runtimeMinutes) && <span>{formatRuntime(t.runtimeMinutes)}</span>
              )}
              {t.voteAverage !== null && t.voteAverage !== undefined && (
                <span aria-label={tr('voteAria', { vote: t.voteAverage })}>
                  ★ {t.voteAverage.toFixed(1)}
                </span>
              )}
            </div>
            {t.genres.length > 0 && (
              <ul className="flex flex-wrap gap-2" aria-label={tr('genres')}>
                {t.genres.map((g) => (
                  <li key={g.id}>
                    <Link href={`/buscar?genreId=${g.id}`}>
                      <Badge>{genreName(g.id, g.name)}</Badge>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {t.tagline && <p className="italic text-muted">{t.tagline}</p>}
            {t.overview ? (
              <p className="max-w-3xl leading-relaxed">{t.overview}</p>
            ) : (
              <p className="text-muted">{tr('noOverview')}</p>
            )}
            <div className="flex flex-wrap items-center gap-3">
              {t.kind === 'movie' && t.playback.available && (
                <PlayButton titleId={t.id} playback={t.playback} />
              )}
              <TitleActions titleId={t.id} />
              <ReportButton titleId={t.id} />
            </div>
            <CrewLines crew={t.crew} />
          </div>
        </div>
      </header>

      <WatchSection watch={t.watch} />
      {t.videos.length > 0 && (
        <Trailers
          videos={t.videos}
          backdropUrl={t.backdropUrl}
          onPlay={() => sendSignal(t.id, 'trailer')}
        />
      )}
      <Universe title={t} />
      {t.kind === 'series' && t.seasons.length > 0 && (
        <Seasons titleId={t.id} seasons={t.seasons} />
      )}

      {t.cast.length > 0 && (
        <section aria-labelledby="elenco" className="space-y-3">
          <h2 id="elenco" className="text-lg font-semibold">
            {tr('cast')}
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

      {t.voices.length > 0 && <Voices voices={t.voices} />}

      <Details title={t} />

      {t.externalLinks.length > 0 && (
        <section aria-labelledby="mais" className="space-y-2">
          <h2 id="mais" className="text-lg font-semibold">
            {tr('moreInfo')}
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

/** Direção, roteiro, obra original e criação, com link para a pessoa. */
const CREW_GROUPS = [
  ['createdBy', ['Creator']],
  ['directedBy', ['Director']],
  ['writtenBy', ['Screenplay', 'Writer']],
  ['basedOn', ['Novel']],
] as const;

function CrewLines({ crew }: { crew: Detail['crew'] }) {
  const tr = useTranslations('title');
  const lines = CREW_GROUPS.map(([label, jobs]) => {
    const seen = new Set<string>();
    const people = crew.filter(
      (c) =>
        (jobs as readonly string[]).includes(c.job) &&
        !seen.has(c.personId) &&
        seen.add(c.personId),
    );
    return { label, people };
  }).filter((l) => l.people.length > 0);
  if (!lines.length) return null;
  return (
    <dl className="space-y-1 text-sm text-muted">
      {lines.map(({ label, people }) => (
        <div key={label} className="flex flex-wrap gap-x-1">
          <dt>{tr(label)}:</dt>
          <dd>
            {people.map((d, i) => (
              <span key={d.personId}>
                {i > 0 && ', '}
                <Link className="text-fg hover:underline" href={`/pessoa/${d.personId}`}>
                  {d.name}
                </Link>
              </span>
            ))}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Coleção, franquias e títulos relacionados (sequências, prequelas, derivados…). */
function Universe({ title }: { title: Detail }) {
  const tr = useTranslations('title');
  const { collection, franchises, related } = title;
  if (!collection && franchises.length === 0 && related.length === 0) return null;
  return (
    <section aria-labelledby="universo" className="space-y-4">
      <h2 id="universo" className="text-lg font-semibold">
        {tr('universe')}
      </h2>
      {(collection || franchises.length > 0) && (
        <ul className="flex flex-wrap gap-3 text-sm">
          {collection && (
            <li>
              <Link
                href={`/colecao/${collection.id}`}
                className="inline-flex flex-col rounded-card border border-border bg-surface px-4 py-2 hover:bg-surface-2"
              >
                <span className="text-xs text-muted">{tr('partOfCollection')}</span>
                <span className="font-medium">{collection.name}</span>
              </Link>
            </li>
          )}
          {franchises.map((f) => (
            <li key={f.id}>
              <Link
                href={`/franquia/${f.id}`}
                className="inline-flex flex-col rounded-card border border-border bg-surface px-4 py-2 hover:bg-surface-2"
              >
                <span className="text-xs text-muted">
                  {tr('franchisePosition', { position: f.releaseOrder, total: f.total })}
                </span>
                <span className="font-medium">{f.name}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {related.length > 0 && (
        <div className="space-y-3">
          <h3 className="font-medium">{tr('related')}</h3>
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {related.map((r) => (
              <li key={r.title.id}>
                <TitleCard item={r.title} extra={tr(`relations.${r.relation}`)} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/** Ficha técnica: produtoras, países, idiomas e tags. */
function Details({ title }: { title: Detail }) {
  const tr = useTranslations('title');
  const locale = useLocale();
  const region = new Intl.DisplayNames([locale], { type: 'region' });
  const language = new Intl.DisplayNames([locale], { type: 'language' });
  const safe = (names: Intl.DisplayNames, code: string) => {
    try {
      return names.of(code) ?? code;
    } catch {
      return code;
    }
  };
  const countries = [...new Set([...title.productionCountries, ...title.originCountries])];
  const rows = [
    {
      key: 'companies',
      value: title.companies
        .filter((c) => c.role === 'production')
        .map((c) => c.name)
        .join(', '),
    },
    {
      key: 'studios',
      value: title.companies
        .filter((c) => c.role === 'animation_studio')
        .map((c) => c.name)
        .join(', '),
    },
    { key: 'countries', value: countries.map((c) => safe(region, c)).join(', ') },
    { key: 'languages', value: title.spokenLanguages.map((l) => safe(language, l)).join(', ') },
    { key: 'alsoKnownAs', value: (title.anime?.alternativeTitles ?? []).join(' · ') },
  ].filter((r) => r.value);
  if (!rows.length && title.tags.length === 0) return null;
  return (
    <section aria-labelledby="ficha" className="space-y-3">
      <h2 id="ficha" className="text-lg font-semibold">
        {tr('details')}
      </h2>
      {rows.length > 0 && (
        <dl className="grid max-w-3xl gap-x-6 gap-y-2 text-sm sm:grid-cols-[max-content_1fr]">
          {rows.map((r) => (
            <div key={r.key} className="contents">
              <dt className="text-muted">{tr(r.key)}</dt>
              <dd>{r.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {title.tags.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label={tr('tags')}>
          {title.tags.map((g) => (
            <li key={g.slug}>
              <Badge>{g.name}</Badge>
            </li>
          ))}
        </ul>
      )}
      {title.anime && (
        <p className="text-xs text-muted">
          {tr.rich('animeAttribution', {
            link: (chunks) => (
              <a
                href={title.anime!.sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="underline hover:text-fg"
              >
                {chunks}
              </a>
            ),
          })}
        </p>
      )}
    </section>
  );
}

/** Personagens com a voz original (japonês) e a dublagem em português, quando o AniList informa. */
function Voices({ voices }: { voices: Detail['voices'] }) {
  const tr = useTranslations('title');
  type Character = {
    name: string;
    native: string | null;
    role: string;
    ja?: Voice;
    pt?: Voice;
  };
  const characters = new Map<string, Character>();
  for (const v of voices) {
    const entry: Character = characters.get(v.character) ?? {
      name: v.character,
      native: v.characterNative ?? null,
      role: v.role,
    };
    if (v.language === 'ja' || v.language === 'pt') entry[v.language] ??= v.person;
    characters.set(v.character, entry);
  }
  return (
    <section aria-labelledby="vozes" className="space-y-3">
      <h2 id="vozes" className="text-lg font-semibold">
        {tr('voices')}
      </h2>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {[...characters.values()].map((c) => (
          <li key={c.name} className="space-y-2 rounded-card bg-surface p-3">
            <p className="text-sm">
              <span className="font-medium">{c.name}</span>
              {c.native && <span className="text-muted"> · {c.native}</span>}
              {c.role === 'main' && (
                <span className="ml-2 text-xs text-muted">{tr('mainCharacter')}</span>
              )}
            </p>
            <dl className="grid grid-cols-[max-content_1fr] items-center gap-x-3 gap-y-1 text-sm">
              {(['ja', 'pt'] as const).map((language) =>
                c[language] ? (
                  <div key={language} className="contents">
                    <dt className="text-xs text-muted">{tr(`voiceLanguages.${language}`)}</dt>
                    <dd className="min-w-0">
                      <Link
                        href={`/pessoa/${c[language]!.id}`}
                        className="flex items-center gap-2 hover:underline"
                      >
                        {c[language]!.profileUrl ? (
                          <img
                            src={c[language]!.profileUrl!}
                            alt=""
                            loading="lazy"
                            className="size-8 rounded-full object-cover"
                          />
                        ) : (
                          <span
                            aria-hidden
                            className="flex size-8 items-center justify-center rounded-full bg-surface-2 text-xs"
                          >
                            {c[language]!.name.slice(0, 1)}
                          </span>
                        )}
                        <span className="truncate">{c[language]!.name}</span>
                      </Link>
                    </dd>
                  </div>
                ) : null,
              )}
            </dl>
          </li>
        ))}
      </ul>
    </section>
  );
}

function PlayButton({ titleId, playback }: { titleId: string; playback: Detail['playback'] }) {
  const tr = useTranslations('title');
  const r = playback.resume;
  const resume =
    r && !r.completed && r.positionSeconds >= 30
      ? tr('resumeFrom', { minutes: Math.floor(r.positionSeconds / 60) })
      : null;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Link
        href={`/assistir/${titleId}`}
        className="inline-flex items-center gap-2 rounded-lg bg-accent px-5 py-2.5 font-semibold text-white hover:bg-accent-hover"
      >
        ▶ {resume ? tr('continue') : tr('watchHere')}
      </Link>
      {resume && <span className="text-sm text-muted">{resume}</span>}
    </div>
  );
}

/** Minha lista, avaliação e "não me interessa" do perfil (privados; alimentam as recomendações). */
function TitleActions({ titleId }: { titleId: string }) {
  const tr = useTranslations('title');
  const errorMessage = useErrorMessage();
  const [state, setState] = useState<Schemas['TitleStateDto'] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    unwrap(api.GET('/v1/me/titles/{titleId}', { params: { path: { titleId } } }))
      .then(setState)
      .catch(() => setState(null));
  }, [titleId]);

  async function run(
    next: Schemas['TitleStateDto'],
    call: () => Promise<{ response: Response; error?: unknown }>,
  ) {
    const previous = state;
    setState(next);
    setError(null);
    try {
      await unwrap(call() as Promise<{ data?: unknown; error?: unknown; response: Response }>);
    } catch (e) {
      setState(previous);
      setError(errorMessage(e));
    }
  }
  if (!state) return null;
  const path = { params: { path: { titleId } } };
  const toggleList = () =>
    run({ ...state, inMyList: !state.inMyList }, () =>
      state.inMyList
        ? api.DELETE('/v1/me/list/{titleId}', path)
        : api.PUT('/v1/me/list/{titleId}', path),
    );
  const rate = (rating: 'love' | 'like' | 'dislike') =>
    run({ ...state, rating: state.rating === rating ? null : rating }, () =>
      state.rating === rating
        ? api.DELETE('/v1/me/ratings/{titleId}', path)
        : api.PUT('/v1/me/ratings/{titleId}', { ...path, body: { rating } }),
    );
  const toggleNotInterested = () =>
    run({ ...state, notInterested: !state.notInterested }, () =>
      state.notInterested
        ? api.DELETE('/v1/me/not-interested/{titleId}', path)
        : api.PUT('/v1/me/not-interested/{titleId}', path),
    );
  const button =
    'inline-flex items-center gap-2 rounded-lg border border-border bg-surface-2 px-4 py-2.5 text-sm font-semibold hover:border-muted aria-pressed:border-accent aria-pressed:text-accent-hover';
  return (
    <>
      <button type="button" className={button} aria-pressed={state.inMyList} onClick={toggleList}>
        {state.inMyList ? `✓ ${tr('inMyList')}` : `+ ${tr('addToList')}`}
      </button>
      <span className="inline-flex gap-1" role="group" aria-label={tr('ratingGroup')}>
        <button
          type="button"
          className={button}
          aria-pressed={state.rating === 'love'}
          onClick={() => rate('love')}
          title={tr('love')}
        >
          ❤️ <span className="sr-only sm:not-sr-only">{tr('love')}</span>
        </button>
        <button
          type="button"
          className={button}
          aria-pressed={state.rating === 'like'}
          onClick={() => rate('like')}
          title={tr('like')}
        >
          👍 <span className="sr-only sm:not-sr-only">{tr('like')}</span>
        </button>
        <button
          type="button"
          className={button}
          aria-pressed={state.rating === 'dislike'}
          onClick={() => rate('dislike')}
          title={tr('dislike')}
        >
          👎 <span className="sr-only sm:not-sr-only">{tr('dislike')}</span>
        </button>
      </span>
      <button
        type="button"
        className={button}
        aria-pressed={state.notInterested}
        onClick={toggleNotInterested}
        title={tr('notInterestedHint')}
      >
        {state.notInterested ? `✓ ${tr('notInterested')}` : tr('notInterested')}
      </button>
      {error && <span className="text-sm text-danger">{error}</span>}
    </>
  );
}

function WatchSection({ watch }: { watch: Detail['watch'] }) {
  const tr = useTranslations('title');
  const format = useFormatter();
  const hasOffers = watch.providers.length > 0 || watch.archive.length > 0;
  const date = (value: string) => format.dateTime(new Date(value), { dateStyle: 'short' });
  return (
    <section aria-labelledby="onde-assistir" className="space-y-4">
      <h2 id="onde-assistir" className="text-lg font-semibold">
        {tr('whereToWatch')}
      </h2>
      {!hasOffers && <p className="text-sm text-muted">{tr('noOffers')}</p>}
      {watch.archive.length > 0 && (
        <div className="rounded-card border border-success/40 bg-success/10 p-4">
          <p className="font-medium">{tr('archiveFree')}</p>
          <p className="mt-1 text-sm text-muted">{tr('archiveNote')}</p>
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
                    {tr('licenseLink')}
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
                      {p.types
                        .map((type) => (tr.has(`offers.${type}`) ? tr(`offers.${type}`) : type))
                        .join(' · ')}
                    </span>
                    {p.state === 'unconfirmed' && (
                      <span className="block text-xs text-warning">
                        {tr('unconfirmed', { date: date(p.checkedAt) })}
                      </span>
                    )}
                  </span>
                </a>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted">
            {tr('offersNote')}
            {watch.checkedAt && <> {tr('checkedAt', { date: date(watch.checkedAt) })}</>}
          </p>
        </div>
      )}
      {watch.recentlyRemoved.length > 0 && (
        <ul className="space-y-1 text-sm text-muted" aria-label={tr('recentlyRemoved')}>
          {watch.recentlyRemoved.map((r) => (
            <li key={r.id}>{tr('leftProvider', { provider: r.name, date: date(r.removedAt) })}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Seasons({ titleId, seasons }: { titleId: string; seasons: Detail['seasons'] }) {
  const tr = useTranslations('title');
  const format = useFormatter();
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
          {tr('episodes')}
        </h2>
        <label className="sr-only" htmlFor="temporada">
          {tr('season')}
        </label>
        <select
          id="temporada"
          value={number}
          onChange={(e) => setNumber(Number(e.target.value))}
          className="rounded-lg border border-border bg-surface px-3 py-2 text-sm"
        >
          {seasons.map((s) => (
            <option key={s.number} value={s.number}>
              {s.name ?? tr('seasonN', { n: s.number })}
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
                  {e.number}. {e.name ?? tr('episodeN', { n: e.number })}
                </p>
                <p className="text-xs text-muted">
                  {[
                    e.airDate &&
                      format.dateTime(new Date(`${e.airDate}T12:00:00`), { dateStyle: 'short' }),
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
                      ? tr('watchAgain')
                      : e.progressSeconds && e.progressSeconds >= 30
                        ? tr('continue')
                        : tr('watch')}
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
