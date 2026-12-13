'use client';

import { ApiError, unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Spinner } from '@openstream/ui';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { LicenseNote, StreamPlayer } from '@/components/stream-player';
import { api } from '@/lib/api';
import { useErrorMessage } from '@/lib/use-error-message';

type Session = Schemas['PlaybackSessionDto'];

export default function WatchPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <Watch />
    </Suspense>
  );
}

function Watch() {
  const tr = useTranslations('watch');
  const errorMessage = useErrorMessage();
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  const season = params.get('temporada');
  const episode = params.get('episodio');
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setSession(null);
    setError(null);
    unwrap(
      api.POST('/v1/playback/sessions', {
        body: {
          titleId: id,
          seasonNumber: season === null ? undefined : Number(season),
          episodeNumber: episode === null ? undefined : Number(episode),
        },
      }),
    ).then(
      (s) => active && setSession(s),
      (e: unknown) => {
        if (!active) return;
        if (e instanceof ApiError && e.code === 'PROFILE_NOT_SELECTED') {
          const next = window.location.pathname + window.location.search;
          window.location.assign(`/perfis?next=${encodeURIComponent(next)}`);
          return;
        }
        setError(errorMessage(e));
      },
    );
    return () => {
      active = false;
    };
  }, [id, season, episode, errorMessage]);

  const back = (
    <Link href={`/titulo/${id}`} className="text-sm text-muted hover:text-fg">
      ← {tr('back')}
    </Link>
  );
  if (error) {
    return (
      <div className="space-y-4">
        {back}
        <Alert tone="error">{error}</Alert>
      </div>
    );
  }
  if (!session) return <Spinner label={tr('preparing')} />;

  const t = session.title;
  const heading =
    t.seasonNumber !== null && t.seasonNumber !== undefined
      ? `${t.name} · ${tr('episodeLabel', { season: t.seasonNumber, episode: t.episodeNumber ?? 0 })}${t.episodeName ? ` · ${t.episodeName}` : ''}`
      : t.name;

  return (
    <div className="space-y-4">
      {back}
      <h1 className="text-2xl font-bold">{heading}</h1>
      <StreamPlayer
        key={session.sessionId}
        sessionId={session.sessionId}
        token={session.token}
        heartbeatIntervalSeconds={session.heartbeatIntervalSeconds}
        manifests={session.manifests}
        startPositionSeconds={session.startPositionSeconds}
        textTracks={session.textTracks}
        posterUrl={session.posterUrl}
        mediaTitle={t.name}
        mediaSubtitle={heading === t.name ? undefined : heading.slice(t.name.length + 3)}
      />
      <LicenseNote license={session.license} />
    </div>
  );
}
