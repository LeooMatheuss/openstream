'use client';

import 'shaka-player/dist/controls.css';
import { ApiError, unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Spinner } from '@openstream/ui';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { api, API_URL, errorMessage } from '@/lib/api';

type Session = Schemas['PlaybackSessionDto'];

const LICENSE_LABELS: Record<string, string> = {
  public_domain: 'Domínio público',
  creative_commons: 'Creative Commons',
  contract: 'Licenciado por contrato',
  own_production: 'Produção própria',
};

const ENDED_MESSAGES: Record<string, string> = {
  PLAYBACK_REVOKED: 'A licença deste título deixou de valer. A reprodução foi interrompida.',
  PLAYBACK_ENDED: 'Esta reprodução foi encerrada, talvez por ter sido aberta em outra tela.',
};

export default function WatchPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <Watch />
    </Suspense>
  );
}

function Watch() {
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
  }, [id, season, episode]);

  const back = (
    <Link href={`/titulo/${id}`} className="text-sm text-muted hover:text-fg">
      ← Voltar ao título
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
  if (!session) return <Spinner label="Preparando o vídeo…" />;

  const t = session.title;
  const heading =
    t.seasonNumber !== null && t.seasonNumber !== undefined
      ? `${t.name} · T${t.seasonNumber} E${t.episodeNumber}${t.episodeName ? ` · ${t.episodeName}` : ''}`
      : t.name;

  return (
    <div className="space-y-4">
      {back}
      <h1 className="text-2xl font-bold">{heading}</h1>
      <Player key={session.sessionId} session={session} />
      <LicenseNote license={session.license} />
    </div>
  );
}

/**
 * Shaka Player com a interface padrão. O token das URLs de vídeo vence em minutos: cada batimento
 * traz um novo, e um filtro de requisição o coloca em todos os pedidos seguintes.
 */
function Player({ session }: { session: Session }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [ended, setEnded] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    const video = videoRef.current!;
    const container = containerRef.current!;
    let token = session.token;
    let stopped = false;
    let destroy: (() => Promise<unknown>) | undefined;
    const position = () => (Number.isFinite(video.currentTime) ? video.currentTime : 0);

    const stop = () => {
      if (stopped) return;
      stopped = true;
      // keepalive: o pedido sobrevive ao fechamento da aba e libera a tela na hora.
      void fetch(`${API_URL}/v1/playback/sessions/${session.sessionId}/stop`, {
        method: 'POST',
        credentials: 'include',
        keepalive: true,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ positionSeconds: position() }),
      }).catch(() => undefined);
    };

    const heartbeat = window.setInterval(async () => {
      if (stopped) return;
      try {
        const renewed = await unwrap(
          api.POST('/v1/playback/sessions/{id}/heartbeat', {
            params: { path: { id: session.sessionId } },
            body: { positionSeconds: position() },
          }),
        );
        token = renewed.token;
      } catch (e) {
        if (e instanceof ApiError && e.status === 410) {
          stopped = true;
          video.pause();
          await destroy?.();
          setEnded(ENDED_MESSAGES[e.code ?? ''] ?? ENDED_MESSAGES.PLAYBACK_ENDED!);
        }
      }
    }, session.heartbeatIntervalSeconds * 1000);

    void (async () => {
      const { default: shaka } = await import('shaka-player/dist/shaka-player.ui');
      shaka.polyfill.installAll();
      if (!shaka.Player.isBrowserSupported()) {
        setFailure('Este navegador não consegue reproduzir o vídeo. Atualize-o ou use outro.');
        return;
      }
      const player = new shaka.Player();
      const ui = new shaka.ui.Overlay(player, container, video);
      destroy = () => ui.destroy();
      ui.configure({
        overflowMenuButtons: ['captions', 'quality', 'language', 'playback_rate'],
      });
      player.getNetworkingEngine()!.registerRequestFilter((_type, request) => {
        request.uris = request.uris.map((uri) =>
          uri.replace(/\/v1\/stream\/[^/]+\//, `/v1/stream/${token}/`),
        );
      });
      await player.attach(video);
      try {
        // DASH onde há MediaSource; o HLS do mesmo pacote atende o Safari do iPhone.
        const manifest =
          shaka.Player.isBrowserSupported() && window.MediaSource
            ? session.manifests.dash
            : session.manifests.hls;
        await player.load(manifest, session.startPositionSeconds || null);
        for (const track of session.textTracks) {
          await player.addTextTrackAsync(
            track.url,
            track.language,
            'subtitles',
            'text/vtt',
            undefined,
            track.label,
          );
        }
      } catch {
        if (!stopped)
          setFailure('Não foi possível carregar o vídeo. Tente novamente em instantes.');
      }
    })();

    window.addEventListener('pagehide', stop);
    return () => {
      window.clearInterval(heartbeat);
      window.removeEventListener('pagehide', stop);
      stop();
      void destroy?.();
    };
  }, [session]);

  if (ended) return <Alert tone="info">{ended}</Alert>;
  return (
    <div className="space-y-3">
      {failure && <Alert tone="error">{failure}</Alert>}
      <div
        ref={containerRef}
        className="overflow-hidden rounded-card bg-black"
        data-shaka-player-container
      >
        <video
          ref={videoRef}
          className="aspect-video w-full"
          poster={session.posterUrl ?? undefined}
          playsInline
          autoPlay
          data-testid="player"
        />
      </div>
    </div>
  );
}

function LicenseNote({ license }: { license: Session['license'] }) {
  const kind = LICENSE_LABELS[license.kind] ?? license.kind;
  const variant = license.ccVariant ? ` (${license.ccVariant.toUpperCase()})` : '';
  return (
    <aside className="rounded-card border border-border bg-surface p-4 text-sm text-muted">
      <p>
        <span className="font-medium text-fg">
          {kind}
          {variant}
        </span>
        {license.attribution && <> · {license.attribution}</>}
      </p>
      {license.sourceUrl && (
        <a href={license.sourceUrl} target="_blank" rel="noreferrer" className="underline">
          Fonte da obra
        </a>
      )}
    </aside>
  );
}
