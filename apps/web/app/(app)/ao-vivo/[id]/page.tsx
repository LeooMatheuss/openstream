'use client';

import { ApiError, unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Button, Spinner } from '@openstream/ui';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { ChannelLogo, HealthDot, NowPlaying, useTimeFormat } from '@/components/live-channel';
import { ReportButton } from '@/components/report-button';
import { LicenseNote, StreamPlayer } from '@/components/stream-player';
import { api } from '@/lib/api';
import { useCatalog } from '@/lib/use-catalog';
import { useErrorMessage } from '@/lib/use-error-message';

type Session = Schemas['LivePlaybackSessionDto'];

export default function LiveChannelPage() {
  const t = useTranslations('live');
  const tw = useTranslations('watch');
  const { id } = useParams<{ id: string }>();
  const time = useTimeFormat();
  const errorMessage = useErrorMessage();
  const detail = useCatalog(
    () => unwrap(api.GET('/v1/live/channels/{id}', { params: { path: { id } } })),
    [id],
  );
  const [favorite, setFavorite] = useState<boolean | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [playError, setPlayError] = useState<string | null>(null);
  // Pedido em andamento: uma remontagem imediata (modo estrito) reaproveita em vez de abrir outra
  // sessão, que substituiria esta no mesmo aparelho.
  const starting = useRef<{ key: string; promise: Promise<Session> } | null>(null);

  useEffect(() => {
    let active = true;
    setSession(null);
    setPlayError(null);
    if (starting.current?.key !== id) {
      starting.current = {
        key: id,
        promise: unwrap(api.POST('/v1/playback/sessions/live', { body: { channelId: id } })),
      };
    }
    starting.current.promise.then(
      (s) => active && setSession(s),
      (e: unknown) => {
        if (!active) return;
        // Sem perfil, useCatalog já leva à escolha de perfil.
        if (e instanceof ApiError && e.code === 'PROFILE_NOT_SELECTED') return;
        setPlayError(errorMessage(e));
      },
    );
    return () => {
      active = false;
    };
  }, [id, errorMessage]);

  const back = (
    <Link href="/ao-vivo" className="text-sm text-muted hover:text-fg">
      ← {t('back')}
    </Link>
  );
  if (detail.status === 'loading') return <Spinner />;
  if (detail.status === 'error') {
    return (
      <div className="space-y-4">
        {back}
        <Alert tone="error">{detail.notFound ? t('notFound') : detail.message}</Alert>
      </div>
    );
  }
  const c = detail.data;
  const isFavorite = favorite ?? c.favorite;

  async function toggleFavorite() {
    const next = !isFavorite;
    setFavorite(next);
    const path = { params: { path: { channelId: id } } };
    const res = next
      ? await api.PUT('/v1/me/favorite-channels/{channelId}', path)
      : await api.DELETE('/v1/me/favorite-channels/{channelId}', path);
    if (res.error) setFavorite(!next);
  }

  return (
    <div className="space-y-6">
      {back}
      <div className="flex flex-wrap items-center gap-4">
        <ChannelLogo channel={c} size="lg" />
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold">{c.name}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted">
            {t(`category.${c.category}`)} · {c.language} · <HealthDot health={c.health} />
          </p>
        </div>
        <Button variant="secondary" onClick={toggleFavorite} aria-pressed={isFavorite}>
          {isFavorite ? `★ ${t('unfavorite')}` : `☆ ${t('addFavorite')}`}
        </Button>
        <ReportButton channelId={c.id} />
      </div>

      {playError ? (
        <Alert tone="error">{playError}</Alert>
      ) : !session ? (
        <Spinner label={t('preparing')} />
      ) : (
        <StreamPlayer
          key={session.sessionId}
          live
          sessionId={session.sessionId}
          token={session.token}
          heartbeatIntervalSeconds={session.heartbeatIntervalSeconds}
          manifests={session.manifests}
          mediaTitle={session.channel.name}
          mediaSubtitle={tw('liveBadge')}
        />
      )}

      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <section className="space-y-3" aria-labelledby="agora">
          <h2 id="agora" className="text-lg font-semibold">
            {t('onNow')}
          </h2>
          {c.now ? (
            <div className="rounded-card border border-border bg-surface p-4">
              <p className="font-medium" data-testid="now-title">
                {c.now.title}
              </p>
              {c.now.subtitle && <p className="text-sm text-muted">{c.now.subtitle}</p>}
              {c.now.description && <p className="mt-2 text-sm text-muted">{c.now.description}</p>}
              <div className="mt-3">
                <NowPlaying program={c.now} compact />
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted">{t('noGuide')}</p>
          )}
          {c.description && <p className="text-sm text-muted">{c.description}</p>}
          <LicenseNote license={c.license} />
        </section>
        <section className="space-y-3" aria-labelledby="programacao">
          <h2 id="programacao" className="text-lg font-semibold">
            {t('schedule')}
          </h2>
          {c.schedule.length ? (
            <ol className="divide-y divide-border rounded-card border border-border">
              {c.schedule.map((p) => (
                <li key={p.startsAt} className="flex gap-3 px-4 py-2 text-sm">
                  <time dateTime={p.startsAt} className="w-14 shrink-0 text-muted">
                    {time.format(new Date(p.startsAt))}
                  </time>
                  <span className="min-w-0 truncate">{p.title}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-muted">{t('noGuide')}</p>
          )}
        </section>
      </div>
    </div>
  );
}
