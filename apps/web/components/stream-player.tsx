'use client';

import 'shaka-player/dist/controls.css';
import { ApiError, unwrap, type Schemas } from '@openstream/api-client';
import { Alert } from '@openstream/ui';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { api, API_URL } from '@/lib/api';
import {
  autoplayChain,
  baseLanguage,
  chooseTextLanguage,
  COUNTDOWN_SECONDS,
  MAX_AUTOPLAY_CHAIN,
  nextCardAt,
  skippableAt,
  trackOverride,
  type Marker,
} from '@/lib/player-preferences';
import { selectedProfile } from '@/lib/profile';

export interface StreamPlayerProps {
  sessionId: string;
  token: string;
  heartbeatIntervalSeconds: number;
  /** DASH quando há MediaSource; o HLS atende o Safari do iPhone. */
  manifests: { dash?: string; hls: string };
  startPositionSeconds?: number;
  textTracks?: Schemas['PlaybackTextTrackDto'][];
  posterUrl?: string | null;
  /** Nome mostrado pelo sistema (teclas de mídia, central de controle, tela de bloqueio). */
  mediaTitle?: string;
  mediaSubtitle?: string;
  /** Título (para lembrar a troca manual de áudio e legenda nos próximos episódios). */
  titleId?: string;
  /** Preferências do perfil já resolvidas pela API (Fase 14). */
  preferences?: Schemas['PlaybackPreferencesResolvedDto'];
  /** Abertura, recapitulação e créditos. */
  markers?: Marker[];
  /** Próximo episódio (séries): endereço e nome para o cartão com contagem. */
  next?: { href: string; label: string } | null;
  /** Para onde voltar no fim (filme ou último episódio). */
  backHref?: string;
}

type NextCard = 'countdown' | 'manual' | 'still';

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
  const router = useRouter();
  const [skip, setSkip] = useState<Marker | null>(null);
  const [card, setCard] = useState<NextCard | null>(null);
  const [countdown, setCountdown] = useState(COUNTDOWN_SECONDS);
  const [finished, setFinished] = useState(false);
  const dismissed = useRef(false);

  const goNext = (automatic: boolean) => {
    if (!props.next) return;
    if (automatic) autoplayChain.increment();
    else autoplayChain.reset();
    router.push(props.next.href);
  };

  // Qualquer clique ou tecla de quem assiste zera a sequência de episódios automáticos (ADR 0039).
  useEffect(() => {
    const reset = (event: Event) => {
      if (event.isTrusted) autoplayChain.reset();
    };
    document.addEventListener('pointerdown', reset);
    document.addEventListener('keydown', reset);
    return () => {
      document.removeEventListener('pointerdown', reset);
      document.removeEventListener('keydown', reset);
    };
  }, []);

  // Marcações e cartão do próximo episódio acompanham o tempo do vídeo.
  const { markers, next, preferences } = props;
  useEffect(() => {
    const video = videoRef.current!;
    const list = markers ?? [];
    const onTime = () => {
      const time = video.currentTime;
      setSkip(skippableAt(list, time));
      const duration = Number.isFinite(video.duration) ? video.duration : 0;
      // Fim do vídeo: muitos arquivos têm o áudio um pouco mais longo que a imagem, e o navegador
      // para a poucos milissegundos do fim sem disparar "ended".
      if (!next && duration && time >= duration - 0.5) setFinished(true);
      if (!next || !duration) return;
      if (time >= nextCardAt(list, duration)) {
        if (dismissed.current) return;
        setCard((current) => {
          if (current) return current;
          setCountdown(COUNTDOWN_SECONDS);
          if (!preferences?.autoplayNext) return 'manual';
          return autoplayChain.get() >= MAX_AUTOPLAY_CHAIN ? 'still' : 'countdown';
        });
      } else {
        // Voltou para antes do fim: o cartão some e pode aparecer de novo.
        dismissed.current = false;
        setCard(null);
      }
    };
    const onEnded = () => {
      if (!next) setFinished(true);
    };
    // Travado a menos de 2 s do fim, tocando e sem avançar: o vídeo acabou (a última imagem pode
    // terminar antes do áudio, e o navegador espera dados que não vêm).
    let last = -1;
    const stallCheck = window.setInterval(() => {
      const duration = Number.isFinite(video.duration) ? video.duration : 0;
      const time = video.currentTime;
      if (!next && duration && !video.paused && time === last && duration - time < 2) {
        setFinished(true);
      }
      last = time;
    }, 1000);
    video.addEventListener('timeupdate', onTime);
    video.addEventListener('ended', onEnded);
    return () => {
      window.clearInterval(stallCheck);
      video.removeEventListener('timeupdate', onTime);
      video.removeEventListener('ended', onEnded);
    };
  }, [markers, next, preferences]);

  // Contagem regressiva do próximo episódio.
  useEffect(() => {
    if (card !== 'countdown') return;
    if (countdown <= 0) {
      goNext(true);
      return;
    }
    const timer = window.setTimeout(() => setCountdown((s) => s - 1), 1000);
    return () => window.clearTimeout(timer);
    // goNext lê as props atuais; a contagem só depende do cartão e do número.
  }, [card, countdown]);

  // Media Session: as teclas de mídia do teclado e os controles do sistema operacional comandam o
  // player, e o sistema mostra o nome do título.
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
      ['seekbackward', (d) => seek(-(d.seekOffset ?? 10))],
      ['seekforward', (d) => seek(d.seekOffset ?? 10)],
      [
        'seekto',
        (d) => {
          if (d.seekTime !== undefined) video.currentTime = d.seekTime;
        },
      ],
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
  }, [mediaTitle, mediaSubtitle, posterUrl]);

  // Atalhos de teclado (computador e app instalado): espaço/K, F, M e setas.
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
  }, []);

  useEffect(() => {
    const video = videoRef.current!;
    const container = containerRef.current!;
    const { sessionId } = props;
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
    const position = () => (Number.isFinite(video.currentTime) ? video.currentTime : 0);

    // Posição e qualidade lidas na hora: depois de destruir o Shaka o vídeo volta a zero.
    const finalReport = () => JSON.stringify({ positionSeconds: position(), quality: snapshot() });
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
          setEnded(e.code === 'PLAYBACK_REVOKED' ? tr('revoked') : tr('ended'));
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
      ui.configure({ overflowMenuButtons: ['captions', 'quality', 'language', 'playback_rate'] });
      player.getNetworkingEngine()!.registerRequestFilter((_type, request) => {
        request.uris = request.uris.map((uri) =>
          uri.replace(/\/v1\/stream\/[^/]+\//, `/v1/stream/${token}/`),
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
        const profileId = selectedProfile.get();
        const override = props.titleId ? trackOverride.get(profileId, props.titleId) : {};
        const wantedAudio = override.audio ?? props.preferences?.audioLanguage ?? null;
        if (wantedAudio) {
          // Escolhe o áudio antes de carregar: começa no idioma certo, sem trocar no meio.
          player.configure('preferredAudio', [{ language: wantedAudio }] as never);
        }
        await player.load(manifest, props.startPositionSeconds || null);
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
        if (props.preferences) {
          let applying = true;
          const audios = player.getAudioTracks();
          const audio =
            (wantedAudio &&
              audios.find((a) => baseLanguage(a.language) === baseLanguage(wantedAudio))) ||
            audios.find((a) => a.active);
          if (audio && !audio.active) player.selectAudioTrack(audio);
          const textLanguage = chooseTextLanguage({
            mode: props.preferences.subtitleMode,
            subtitleLanguage: props.preferences.subtitleLanguage,
            audioLanguage: audio?.language ?? null,
            override: override.text,
          });
          const text =
            textLanguage &&
            player
              .getTextTracks()
              .find((t) => baseLanguage(t.language) === baseLanguage(textLanguage));
          player.selectTextTrack(text || null);
          // Faixas em uso, expostas no contêiner (leitura por testes e ferramentas de acessibilidade).
          const mark = () => {
            const a = player.getAudioTracks().find((x) => x.active);
            const t = player.getTextTracks().find((x) => x.active);
            container.dataset.audioLanguage = a?.language ?? '';
            container.dataset.textLanguage = t ? t.language : 'off';
          };
          mark();
          player.addEventListener('audiotrackchanged', mark);
          player.addEventListener('textchanged', mark);
          // Os eventos das escolhas acima chegam depois; só as trocas seguintes são manuais.
          window.setTimeout(() => {
            applying = false;
          }, 1000);
          const titleId = props.titleId;
          if (titleId) {
            player.addEventListener('audiotrackchanged', () => {
              const active = player.getAudioTracks().find((a) => a.active);
              if (!applying && active) {
                trackOverride.save(profileId, titleId, { audio: baseLanguage(active.language) });
              }
            });
            player.addEventListener('textchanged', () => {
              if (applying) return;
              const active = player.getTextTracks().find((t) => t.active);
              trackOverride.save(profileId, titleId, {
                text: active ? baseLanguage(active.language) : 'off',
              });
            });
          }
        }
      } catch (error) {
        const code = (error as { code?: number }).code;
        quality.errorCode = `shaka.${code ?? 'load'}`;
        if (!stopped) setFailure(tr('loadFailed'));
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
        <video
          ref={videoRef}
          className="aspect-video w-full"
          poster={props.posterUrl ?? undefined}
          playsInline
          autoPlay
          data-testid="player"
        />
        <div className="pointer-events-none absolute inset-x-4 bottom-20 z-10 flex flex-col items-end gap-3">
          {skip && (
            <button
              type="button"
              className="pointer-events-auto rounded-lg border border-white/60 bg-black/70 px-4 py-2 text-sm font-semibold text-white hover:bg-black/90"
              onClick={() => {
                videoRef.current!.currentTime = skip.endSeconds;
                setSkip(null);
              }}
            >
              {skip.kind === 'intro' ? tr('skipIntro') : tr('skipRecap')}
            </button>
          )}
          {card && props.next && (
            <section
              aria-label={tr('nextEpisode')}
              className="pointer-events-auto w-full max-w-sm rounded-card bg-black/85 p-4 text-white shadow-lg"
            >
              {card === 'still' ? (
                <p className="font-semibold">{tr('stillWatching')}</p>
              ) : (
                <p className="text-sm text-white/80" aria-live="polite">
                  {card === 'countdown' ? tr('nextIn', { seconds: countdown }) : tr('nextEpisode')}
                </p>
              )}
              <p className="mt-1 truncate font-medium">{props.next.label}</p>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  className="rounded-lg bg-white px-3 py-1.5 text-sm font-semibold text-black"
                  onClick={() => goNext(false)}
                >
                  {card === 'still' ? tr('keepWatching') : tr('playNow')}
                </button>
                <button
                  type="button"
                  className="rounded-lg border border-white/60 px-3 py-1.5 text-sm"
                  onClick={() => {
                    dismissed.current = true;
                    setCard(null);
                    if (card === 'still') videoRef.current!.pause();
                  }}
                >
                  {card === 'still' ? tr('stopWatching') : tr('cancel')}
                </button>
              </div>
            </section>
          )}
          {finished && props.backHref && (
            <Link
              href={props.backHref}
              className="pointer-events-auto rounded-lg bg-white px-4 py-2 text-sm font-semibold text-black"
            >
              {tr('back')}
            </Link>
          )}
        </div>
      </div>
      <p className="hidden text-xs text-muted md:block">{tr('shortcuts')}</p>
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
