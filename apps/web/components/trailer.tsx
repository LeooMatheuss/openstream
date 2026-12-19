'use client';

import type { Schemas } from '@openstream/api-client';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

type Video = Schemas['TitleVideoDto'];

/** Endereço do player sem rastreamento: YouTube sem cookies e Vimeo com "do not track" (ADR 0036). */
export function trailerEmbedUrl(video: Pick<Video, 'site' | 'key'>): string | null {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(video.key)) return null;
  if (video.site === 'youtube') {
    return `https://www.youtube-nocookie.com/embed/${video.key}?autoplay=1&rel=0`;
  }
  if (video.site === 'vimeo') return `https://player.vimeo.com/video/${video.key}?autoplay=1&dnt=1`;
  return null;
}

const SITE_NAMES: Record<string, string> = { youtube: 'YouTube', vimeo: 'Vimeo' };

/**
 * Trailers do título. Nada do site do vídeo é carregado antes do clique: até lá aparece só um botão
 * com o fundo do próprio título.
 */
export function Trailers({
  videos,
  backdropUrl,
  onPlay,
}: {
  videos: Video[];
  backdropUrl?: string | null;
  /** Chamado quando a pessoa abre um trailer (sinal de navegação, com consentimento). */
  onPlay?: () => void;
}) {
  const t = useTranslations('trailer');
  const [selected, setSelected] = useState(0);
  const [playing, setPlaying] = useState(false);
  const video = videos[selected];
  if (!video) return null;
  const src = trailerEmbedUrl(video);
  const label = video.name ?? t(video.type === 'teaser' ? 'teaser' : 'trailer');

  return (
    <section aria-labelledby="trailers" className="space-y-3">
      <h2 id="trailers" className="text-lg font-semibold">
        {t('heading')}
      </h2>
      <div className="relative aspect-video w-full max-w-3xl overflow-hidden rounded-card border border-border bg-surface-2">
        {playing && src ? (
          <iframe
            src={src}
            title={label}
            className="absolute inset-0 h-full w-full"
            allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
          />
        ) : (
          <button
            type="button"
            onClick={() => {
              setPlaying(true);
              onPlay?.();
            }}
            className="group absolute inset-0 flex flex-col items-center justify-center gap-3 p-4 text-center"
          >
            {backdropUrl && (
              <img
                src={backdropUrl}
                alt=""
                className="absolute inset-0 h-full w-full object-cover opacity-30"
              />
            )}
            <span
              aria-hidden
              className="relative flex size-16 items-center justify-center rounded-full bg-accent text-2xl text-white group-hover:bg-accent-hover"
            >
              ▶
            </span>
            <span className="relative font-semibold">{t('play', { name: label })}</span>
            <span className="relative max-w-md text-xs text-muted">
              {t('privacy', { site: SITE_NAMES[video.site] ?? video.site })}
            </span>
          </button>
        )}
      </div>
      {videos.length > 1 && (
        <ul className="flex flex-wrap gap-2" aria-label={t('choose')}>
          {videos.map((v, index) => (
            <li key={`${v.site}:${v.key}`}>
              <button
                type="button"
                aria-pressed={index === selected}
                onClick={() => {
                  setSelected(index);
                  setPlaying(false);
                }}
                className="rounded-lg border border-border bg-surface px-3 py-1.5 text-sm hover:border-muted aria-pressed:border-accent aria-pressed:text-accent-hover"
              >
                {v.name ?? t(v.type === 'teaser' ? 'teaser' : 'trailer')}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
