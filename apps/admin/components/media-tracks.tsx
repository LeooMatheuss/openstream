'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { Button, TextField } from '@openstream/ui';
import { useState } from 'react';
import { api } from '@/lib/api';

type Asset = Schemas['MediaAssetDto'];
type MarkerKind = Schemas['MarkerDto']['kind'];

/** Idiomas mais comuns para as faixas de áudio (ISO 639-1). */
export const AUDIO_LANGUAGES: [string, string][] = [
  ['pt', 'Português'],
  ['en', 'Inglês'],
  ['es', 'Espanhol'],
  ['ja', 'Japonês'],
  ['fr', 'Francês'],
  ['de', 'Alemão'],
  ['it', 'Italiano'],
  ['ko', 'Coreano'],
  ['zh', 'Chinês'],
];

export const MARKER_LABELS: Record<MarkerKind, string> = {
  recap: 'Recapitulação',
  intro: 'Abertura',
  credits: 'Créditos',
};
const INPUT = 'w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm';
const MARKER_ORDER: MarkerKind[] = ['recap', 'intro', 'credits'];

/** `83.5` → `1:23.5`; `3725` → `1:02:05`. */
export function formatTime(seconds: number): string {
  const whole = Math.floor(seconds);
  const fraction = Math.round((seconds - whole) * 10);
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = whole % 60;
  const ss = `${String(s).padStart(2, '0')}${fraction ? `.${fraction}` : ''}`;
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** Lê `1:23`, `1:02:05` ou `83.5` (segundos). `null` se não for um tempo válido. */
export function parseTime(value: string): number | null {
  const text = value.trim().replace(',', '.');
  if (!/^\d+(:\d{1,2}){0,2}(\.\d{1,3})?$/.test(text)) return null;
  const parts = text.split(':').map(Number);
  if (parts.slice(1).some((p) => p >= 60)) return null;
  return parts.reduce((total, p) => total * 60 + p, 0);
}

interface Props {
  asset: Asset;
  canManage: boolean;
  run: (action: () => Promise<unknown>, success: string) => Promise<void>;
  busy: boolean;
}

/** Faixas de áudio do vídeo: idioma, rótulo e a principal (ADR 0039). */
export function AudioTracksEditor({ asset, canManage, run, busy }: Props) {
  const [tracks, setTracks] = useState(() =>
    asset.audioTracks.map((t) => ({ ...t, label: t.label ?? '' })),
  );
  if (!asset.audioTracks.length) {
    return (
      <div className="space-y-1 pt-2">
        <p className="font-medium">Áudio</p>
        <p className="text-muted">Este vídeo não tem áudio.</p>
      </div>
    );
  }
  const undetermined = tracks.some((t) => t.language === 'und');
  const update = (position: number, change: Partial<(typeof tracks)[number]>) =>
    setTracks((list) =>
      list.map((t) =>
        t.position === position
          ? { ...t, ...change }
          : change.isDefault
            ? { ...t, isDefault: false }
            : t,
      ),
    );
  const options = (current: string) =>
    AUDIO_LANGUAGES.some(([code]) => code === current) || current === 'und'
      ? AUDIO_LANGUAGES
      : [[current, current] as [string, string], ...AUDIO_LANGUAGES];

  return (
    <div className="space-y-2 pt-2">
      <p className="font-medium">Áudio</p>
      {undetermined && (
        <p className="text-warning">
          O arquivo não informou o idioma de alguma faixa. Escolha o idioma para que o player
          respeite a preferência de cada perfil.
        </p>
      )}
      <table className="w-full text-left">
        <caption className="sr-only">Faixas de áudio</caption>
        <thead className="text-xs text-muted">
          <tr>
            <th className="py-1 pr-3 font-medium">Faixa</th>
            <th className="py-1 pr-3 font-medium">Idioma</th>
            <th className="py-1 pr-3 font-medium">Rótulo</th>
            <th className="py-1 font-medium">Principal</th>
          </tr>
        </thead>
        <tbody>
          {tracks.map((t) => (
            <tr key={t.position} className="border-t border-border">
              <td className="py-2 pr-3">
                {t.position + 1}
                {t.channels ? <span className="text-muted"> · {t.channels} canais</span> : null}
              </td>
              <td className="py-2 pr-3">
                <select
                  aria-label={`Idioma da faixa ${t.position + 1}`}
                  className={INPUT}
                  value={t.language}
                  disabled={!canManage}
                  onChange={(e) => update(t.position, { language: e.target.value })}
                >
                  <option value="und">Não informado</option>
                  {options(t.language).map(([code, name]) => (
                    <option key={code} value={code}>
                      {name}
                    </option>
                  ))}
                </select>
              </td>
              <td className="py-2 pr-3">
                <input
                  aria-label={`Rótulo da faixa ${t.position + 1}`}
                  className={INPUT}
                  maxLength={60}
                  placeholder="Ex.: Dublado"
                  value={t.label}
                  disabled={!canManage}
                  onChange={(e) => update(t.position, { label: e.target.value })}
                />
              </td>
              <td className="py-2">
                <input
                  type="radio"
                  name={`principal-${asset.id}`}
                  aria-label={`Faixa ${t.position + 1} é a principal`}
                  checked={t.isDefault}
                  disabled={!canManage}
                  onChange={() => update(t.position, { isDefault: true })}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {canManage && (
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() =>
            run(
              () =>
                unwrap(
                  api.PUT('/v1/admin/media/{id}/audio-tracks', {
                    params: { path: { id: asset.id } },
                    body: {
                      tracks: tracks.map((t) => ({
                        position: t.position,
                        language: t.language,
                        label: t.label.trim() || null,
                        isDefault: t.isDefault,
                      })),
                    },
                  }),
                ),
              'Faixas de áudio salvas.',
            )
          }
        >
          Salvar áudio
        </Button>
      )}
    </div>
  );
}

/** Abertura, recapitulação e créditos, em minutos e segundos (ADR 0039). */
export function MarkersEditor({ asset, canManage, run, busy }: Props) {
  const initial = Object.fromEntries(
    MARKER_ORDER.map((kind) => {
      const m = asset.markers.find((x) => x.kind === kind);
      return [
        kind,
        { start: m ? formatTime(m.startSeconds) : '', end: m ? formatTime(m.endSeconds) : '' },
      ];
    }),
  ) as Record<MarkerKind, { start: string; end: string }>;
  const [values, setValues] = useState(initial);
  const [error, setError] = useState<string | null>(null);

  const save = () => {
    const markers: Schemas['MarkerInputDto'][] = [];
    for (const kind of MARKER_ORDER) {
      const { start, end } = values[kind];
      if (!start.trim() && !end.trim()) continue;
      const startSeconds = parseTime(start);
      const endSeconds = parseTime(end);
      if (startSeconds === null || endSeconds === null) {
        setError(`${MARKER_LABELS[kind]}: use o formato minutos:segundos (ex.: 1:30).`);
        return;
      }
      markers.push({ kind, startSeconds, endSeconds });
    }
    setError(null);
    void run(
      () =>
        unwrap(
          api.PUT('/v1/admin/media/{id}/markers', {
            params: { path: { id: asset.id } },
            body: { markers },
          }),
        ),
      'Marcações salvas.',
    );
  };

  return (
    <fieldset className="space-y-2 pt-2">
      <legend className="font-medium">Marcações</legend>
      <p className="text-xs text-muted">
        O player mostra &quot;Pular abertura&quot; e &quot;Pular recapitulação&quot; nesses trechos,
        e o próximo episódio no início dos créditos. Deixe em branco o que o vídeo não tem. Um vídeo
        novo para o mesmo episódio não herda as marcações.
      </p>
      {MARKER_ORDER.map((kind) => (
        <div key={kind} className="flex flex-wrap items-end gap-3">
          <span className="w-32 pb-2">{MARKER_LABELS[kind]}</span>
          <div className="w-28">
            <TextField
              label={`${MARKER_LABELS[kind]}: início`}
              placeholder="0:00"
              inputMode="decimal"
              value={values[kind].start}
              disabled={!canManage}
              onChange={(e) =>
                setValues((v) => ({ ...v, [kind]: { ...v[kind], start: e.target.value } }))
              }
            />
          </div>
          <div className="w-28">
            <TextField
              label={`${MARKER_LABELS[kind]}: fim`}
              placeholder="0:00"
              inputMode="decimal"
              value={values[kind].end}
              disabled={!canManage}
              onChange={(e) =>
                setValues((v) => ({ ...v, [kind]: { ...v[kind], end: e.target.value } }))
              }
            />
          </div>
        </div>
      ))}
      {error && <p className="text-error">{error}</p>}
      {canManage && (
        <Button variant="secondary" disabled={busy} onClick={save}>
          Salvar marcações
        </Button>
      )}
    </fieldset>
  );
}
