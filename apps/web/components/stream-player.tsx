'use client';

import 'shaka-player/dist/controls.css';
import { ApiError, unwrap, type Schemas } from '@openstream/api-client';
import { Alert } from '@openstream/ui';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { api, API_URL } from '@/lib/api';

export interface StreamPlayerProps {
  sessionId: string;
  token: string;
  heartbeatIntervalSeconds: number;
  /** DASH (vídeos) quando há MediaSource; o HLS atende o Safari do iPhone e os canais ao vivo. */
  manifests: { dash?: string; hls: string };
  startPositionSeconds?: number;
  textTracks?: Schemas['PlaybackTextTrackDto'][];
  posterUrl?: string | null;
  /** Ao vivo: sem posição salva, sem barra de progresso e com o selo AO VIVO. */
  live?: boolean;
  /** Nome mostrado pelo sistema (teclas de mídia, central de controle, tela de bloqueio). */
  mediaTitle?: string;
  mediaSubtitle?: string;
}

/**
 * Encerramentos adiados por sessão. Ao desmontar, o player agenda o encerramento para o próximo
 * ciclo; se a mesma sessão montar de novo logo em seguida (React em modo estrito, no
 * desenvolvimento), o encerramento é cancelado e a reprodução continua.
 */
const pendingStops = new Map<string, number>();

/**
 * Shaka Player com a interface padrão. O token das URLs vence em minutos: cada batimento traz um
 * novo, e um filtro de requisição o coloca em todos os pedidos seguintes.
 */
export function StreamPlayer(props: StreamPlayerProps) {
  const tr = useTranslations('watch');
  const locale = useLocale();
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [ended, setEnded] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  // Atalhos de teclado (computador e app instalado): espaço/K, F, M e setas.
  const live = props.live;

  // Media Session: as teclas de mídia do teclado e os controles do sistema operacional comandam o
  // player, e o sistema mostra o nome do título ou canal.
  const { mediaTitle, mediaSubtitle, posterUrl } = props;
  useEffect(() => {
    if (!('mediaSession' in navigator) || !mediaTitle) return;
    const video = videoRef.current!;
    const session = navigator.mediaSession;
    session.metadata = new MediaMetadata({
      title: mediaTitle,
      artist: mediaSubtitle ?? 'Open Stream',
      album: 'Open Stream',
      artwork: posterUrl ? [{ src: posterUrl }] : [{ src: '/icon-512.png', sizes: '512x512' }],
    });
    const seek = (delta: number) => {
      video.currentTime = Math.max(0, video.currentTime + delta);
    };
    const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
      ['play', () => void video.play()],
      ['pause', () => video.pause()],
      ...(live
        ? []
        : ([
            ['seekbackward', (d) => seek(-(d.seekOffset ?? 10))],
            ['seekforward', (d) => seek(d.seekOffset ?? 10)],
            [
              'seekto',
              (d) => {
                if (d.seekTime !== undefined) video.currentTime = d.seekTime;
              },
            ],
          ] as [MediaSessionAction, MediaSessionActionHandler][])),
    ];
    for (const [action, handler] of handlers) {
      try {
        session.setActionHandler(action, handler);
      } catch {
        // Navegador sem suporte a esta ação: segue sem ela.
      }
    }
    return () => {
      session.metadata = null;
      for (const [action] of handlers) {
        try {
          session.setActionHandler(action, null);
        } catch {
          // idem
        }
      }
    };
  }, [mediaTitle, mediaSubtitle, posterUrl, live]);
  useEffect(() => {
    const video = videoRef.current!;
    const container = containerRef.current!;
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      // Botões dos controles já tratam espaço e Enter por conta própria.
      if (event.key === ' ' && target?.closest('button')) return;
      switch (event.key.toLowerCase()) {
        case ' ':
        case 'k':
          if (video.paused) void video.play();
          else video.pause();
          break;
        case 'f':
          if (document.fullscreenElement) void document.exitFullscreen();
          else void container.requestFullscreen();
          break;
        case 'm':
          video.muted = !video.muted;
          break;
        case 'arrowleft':
        case 'arrowright':
          if (live) return;
          video.currentTime = Math.max(
            0,
            video.currentTime + (event.key === 'ArrowLeft' ? -10 : 10),
          );
          break;
        default:
          return;
      }
      event.preventDefault();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [live]);

  useEffect(() => {
    const video = videoRef.current!;
    const container = containerRef.current!;
    const { sessionId, live } = props;
    let token = props.token;
    let stopped = false;
    const pendingStop = pendingStops.get(sessionId);
    if (pendingStop !== undefined) {
      window.clearTimeout(pendingStop);
      pendingStops.delete(sessionId);
    }
    let destroy: (() => Promise<unknown>) | undefined;
    // Qualidade medida aqui e enviada nos batimentos (ADR 0025). Nada identifica o aparelho.
    const loadStarted = performance.now();
    const quality: {
      startupMs?: number;
      rebufferCount: number;
      rebufferMs: number;
      bitrateKbps?: number;
      height?: number;
      errorCode?: string;
    } = { rebufferCount: 0, rebufferMs: 0 };
    let bufferingSince: number | null = null;
    let readStats: () => void = () => undefined;
    const snapshot = () => {
      readStats();
      const stalled = bufferingSince === null ? 0 : performance.now() - bufferingSince;
      return { ...quality, rebufferMs: Math.round(quality.rebufferMs + stalled) };
    };
    const onPlaying = () => {
      quality.startupMs ??= Math.round(performance.now() - loadStarted);
    };
    video.addEventListener('playing', onPlaying);
    const position = () => (!live && Number.isFinite(video.currentTime) ? video.currentTime : 0);

    // Posição e qualidade lidas na hora: depois de destruir o Shaka o vídeo volta a zero.
    const finalReport = () =>
      JSON.stringify(
        live ? { quality: snapshot() } : { positionSeconds: position(), quality: snapshot() },
      );
    const stop = (body = finalReport()) => {
      if (stopped) return;
      stopped = true;
      // keepalive: o pedido sobrevive ao fechamento da aba e libera a tela na hora.
      void fetch(`${API_URL}/v1/playback/sessions/${sessionId}/stop`, {
        method: 'POST',
        credentials: 'include',
        keepalive: true,
        headers: { 'content-type': 'application/json' },
        body,
      }).catch(() => undefined);
    };
    const onPageHide = () => stop();

    const heartbeat = window.setInterval(async () => {
      if (stopped) return;
      try {
        const renewed = await unwrap(
          api.POST('/v1/playback/sessions/{id}/heartbeat', {
            params: { path: { id: sessionId } },
            body: { positionSeconds: position(), quality: snapshot() },
          }),
        );
        token = renewed.token;
      } catch (e) {
        if (e instanceof ApiError && e.status === 410) {
          stopped = true;
          video.pause();
          await destroy?.();
          setEnded(
            e.code === 'PLAYBACK_REVOKED'
              ? tr(live ? 'liveRevoked' : 'revoked')
              : tr(live ? 'liveEnded' : 'ended'),
          );
        }
      }
    }, props.heartbeatIntervalSeconds * 1000);

    void (async () => {
      const { default: shaka } = await import('shaka-player/dist/shaka-player.ui');
      shaka.polyfill.installAll();
      if (!shaka.Player.isBrowserSupported()) {
        setFailure(tr('unsupported'));
        return;
      }
      const player = new shaka.Player();
      const ui = new shaka.ui.Overlay(player, container, video);
      destroy = () => ui.destroy();
      // Controles do player no idioma da interface.
      ui.getControls()?.getLocalization()?.changeLocale([locale, 'en']);
      ui.configure(
        live
          ? { overflowMenuButtons: ['quality', 'language'] }
          : { overflowMenuButtons: ['captions', 'quality', 'language', 'playback_rate'] },
      );
      player.getNetworkingEngine()!.registerRequestFilter((_type, request) => {
        request.uris = request.uris.map((uri) =>
          uri.replace(/\/v1\/(stream|live-stream)\/[^/]+\//, `/v1/$1/${token}/`),
        );
      });
      readStats = () => {
        const stats = player.getStats();
        if (stats.streamBandwidth > 0)
          quality.bitrateKbps = Math.round(stats.streamBandwidth / 1000);
        if (stats.height > 0) quality.height = stats.height;
      };
      player.addEventListener('buffering', (event) => {
        const buffering = (event as unknown as { buffering: boolean }).buffering;
        // O carregamento inicial não conta como travamento.
        if (quality.startupMs === undefined) return;
        if (buffering && bufferingSince === null) {
          bufferingSince = performance.now();
          quality.rebufferCount++;
        } else if (!buffering && bufferingSince !== null) {
          quality.rebufferMs += performance.now() - bufferingSince;
          bufferingSince = null;
        }
      });
      player.addEventListener('error', (event) => {
        const code = (event as unknown as { detail?: { code?: number } }).detail?.code;
        quality.errorCode = `shaka.${code ?? 'unknown'}`;
      });
      await player.attach(video);
      try {
        const manifest =
          props.manifests.dash && window.MediaSource ? props.manifests.dash : props.manifests.hls;
        await player.load(manifest, live ? null : props.startPositionSeconds || null);
        for (const track of props.textTracks ?? []) {
          await player.addTextTrackAsync(
            track.url,
            track.language,
            'subtitles',
            'text/vtt',
            undefined,
            track.label,
          );
        }
      } catch (error) {
        const code = (error as { code?: number }).code;
        quality.errorCode = `shaka.${code ?? 'load'}`;
        if (!stopped) setFailure(tr(live ? 'liveLoadFailed' : 'loadFailed'));
      }
    })();

    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.clearInterval(heartbeat);
      window.removeEventListener('pagehide', onPageHide);
      video.removeEventListener('playing', onPlaying);
      const report = finalReport();
      pendingStops.set(
        sessionId,
        window.setTimeout(() => {
          pendingStops.delete(sessionId);
          stop(report);
        }, 0),
      );
      void destroy?.();
    };
    // Só a sessão reinicia o player; idioma e textos são lidos na montagem.
  }, [props.sessionId]);

  if (ended) return <Alert tone="info">{ended}</Alert>;
  return (
    <div className="space-y-3">
      {failure && <Alert tone="error">{failure}</Alert>}
      <div
        ref={containerRef}
        className="relative overflow-hidden rounded-card bg-black"
        data-shaka-player-container
      >
        {props.live && (
          <span
            className="pointer-events-none absolute left-3 top-3 z-10 rounded bg-danger px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-white"
            data-testid="live-badge"
          >
            {tr('liveBadge')}
          </span>
        )}
        <video
          ref={videoRef}
          className="aspect-video w-full"
          poster={props.posterUrl ?? undefined}
          playsInline
          autoPlay
          data-testid="player"
        />
      </div>
      <p className="hidden text-xs text-muted md:block">
        {props.live ? tr('shortcutsLive') : tr('shortcuts')}
      </p>
    </div>
  );
}

/** Crédito e fonte da licença que autoriza a reprodução. */
export function LicenseNote({ license }: { license: Schemas['PlaybackLicenseDto'] }) {
  const t = useTranslations('license');
  const kind = t.has(`kinds.${license.kind}`) ? t(`kinds.${license.kind}`) : license.kind;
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
          {t('source')}
        </a>
      )}
    </aside>
  );
}
