/**
 * Faixas de áudio (Fase 14, ADR 0039): até 8 faixas do arquivo enviado, cada uma com idioma e rótulo.
 * O idioma vem da etiqueta do arquivo (ISO 639-2, como `por` ou `jpn`) e é guardado em ISO 639-1
 * (`pt`, `ja`) quando existe; sem etiqueta, fica `und` e o painel pede a correção.
 */
export const MAX_AUDIO_TRACKS = 8;
export const UNDETERMINED = 'und';

/** ISO 639-2 (bibliográfico e terminológico) → ISO 639-1, para os idiomas mais comuns em vídeo. */
const ISO639_2: Record<string, string> = {
  por: 'pt',
  eng: 'en',
  spa: 'es',
  jpn: 'ja',
  fre: 'fr',
  fra: 'fr',
  ger: 'de',
  deu: 'de',
  ita: 'it',
  kor: 'ko',
  chi: 'zh',
  zho: 'zh',
  rus: 'ru',
  ara: 'ar',
  hin: 'hi',
  tur: 'tr',
  pol: 'pl',
  dut: 'nl',
  nld: 'nl',
  swe: 'sv',
  nor: 'no',
  nob: 'nb',
  dan: 'da',
  fin: 'fi',
  gre: 'el',
  ell: 'el',
  heb: 'he',
  tha: 'th',
  vie: 'vi',
  ind: 'id',
  may: 'ms',
  msa: 'ms',
  ukr: 'uk',
  cze: 'cs',
  ces: 'cs',
  hun: 'hu',
  rum: 'ro',
  ron: 'ro',
  cat: 'ca',
  glg: 'gl',
  baq: 'eu',
  eus: 'eu',
  per: 'fa',
  fas: 'fa',
  tgl: 'tl',
  fil: 'tl',
  lat: 'la',
};

/** Normaliza a etiqueta de idioma do arquivo: `por` → `pt`, `pt-BR` → `pt`; inválida → `und`. */
export function normalizeLanguage(tag: string | undefined | null): string {
  const value = (tag ?? '').trim().toLowerCase().replace(/_/g, '-');
  const base = value.split('-')[0] ?? '';
  if (/^[a-z]{2}$/.test(base)) return base;
  if (/^[a-z]{3}$/.test(base)) {
    if (['und', 'mis', 'mul', 'zxx', 'qaa'].includes(base)) return UNDETERMINED;
    return ISO639_2[base] ?? base;
  }
  return UNDETERMINED;
}

export interface AudioTrack {
  /** Posição no pacote (0 = primeira faixa de áudio do manifesto). */
  position: number;
  /** Índice da faixa de áudio no arquivo original (`-map 0:a:N`). */
  sourceIndex: number;
  language: string;
  label: string | null;
  channels: number | null;
  isDefault: boolean;
}

export interface ProbeAudioStream {
  codec_type?: string;
  channels?: number;
  tags?: Record<string, string | undefined>;
  disposition?: { default?: number; comment?: number; visual_impaired?: number };
}

/** Nomes que os programas gravam por padrão no MP4 (`handler_name`) e que não descrevem a faixa. */
const GENERIC_HANDLER =
  /handler|core media|^(sound|audio|stereo|mono|surround)(\s|$)|^(mp4|iso|gpac|l-smash|bento4)\b/i;

/** Nome da faixa: `title` (MKV) ou, no MP4, `handler_name` quando não é um nome genérico. */
function trackName(title: string | undefined, handler: string | undefined): string | null {
  const name = title?.trim() || (handler && !GENERIC_HANDLER.test(handler) ? handler.trim() : '');
  return name ? name.slice(0, 60) : null;
}

/** Faixas de áudio do ffprobe, na ordem do arquivo, até `MAX_AUDIO_TRACKS`. Uma só é a principal. */
export function audioTracksFromProbe(streams: ProbeAudioStream[] | undefined): AudioTrack[] {
  const audio = (streams ?? []).filter((s) => s.codec_type === 'audio').slice(0, MAX_AUDIO_TRACKS);
  const tracks = audio.map((s, i) => {
    const tags = Object.fromEntries(
      Object.entries(s.tags ?? {}).map(([k, v]) => [k.toLowerCase(), v]),
    );
    const title = trackName(tags.title, tags.handler_name);
    return {
      position: i,
      sourceIndex: i,
      language: normalizeLanguage(tags.language),
      label: title,
      channels: typeof s.channels === 'number' ? s.channels : null,
      isDefault: s.disposition?.default === 1,
    };
  });
  const main = tracks.findIndex((t) => t.isDefault);
  return tracks.map((t, i) => ({ ...t, isDefault: i === (main === -1 ? 0 : main) }));
}

export interface ManifestAudio {
  language: string;
  label: string | null;
  isDefault: boolean;
}

const escapeXml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const escapeHlsAttr = (value: string) => value.replace(/["\r\n]/g, "'");

/**
 * Escreve idioma, rótulo e faixa principal nos conjuntos de áudio do DASH, na ordem do manifesto.
 * Idempotente: pode ser aplicada de novo quando o painel corrige um idioma.
 */
export function rewriteMpdAudio(mpd: string, tracks: ManifestAudio[]): string {
  let index = 0;
  return mpd.replace(
    /<AdaptationSet\b([^>]*\bcontentType="audio"[^>]*)>([\s\S]*?)<\/AdaptationSet>/g,
    (whole, attrs: string, body: string) => {
      const track = tracks[index++];
      if (!track) return whole;
      let open = attrs.replace(/\s+lang="[^"]*"/, '');
      if (track.language !== UNDETERMINED) open += ` lang="${escapeXml(track.language)}"`;
      const inner = body
        .replace(/\s*<Label>[^<]*<\/Label>/g, '')
        .replace(/\s*<Role schemeIdUri="urn:mpeg:dash:role:2011"[^>]*\/>/g, '');
      const extras = [
        track.label ? `<Label>${escapeXml(track.label)}</Label>` : null,
        `<Role schemeIdUri="urn:mpeg:dash:role:2011" value="${track.isDefault ? 'main' : 'alternate'}"/>`,
      ]
        .filter(Boolean)
        .map((e) => `\n\t\t\t${e}`)
        .join('');
      return `<AdaptationSet${open}>${extras}${inner}</AdaptationSet>`;
    },
  );
}

/** O mesmo para o HLS: `NAME`, `LANGUAGE`, `DEFAULT` e `AUTOSELECT` das linhas `EXT-X-MEDIA` de áudio. */
export function rewriteHlsAudio(m3u8: string, tracks: ManifestAudio[]): string {
  let index = 0;
  return m3u8
    .split('\n')
    .map((line) => {
      if (!line.startsWith('#EXT-X-MEDIA:') || !line.includes('TYPE=AUDIO')) return line;
      const track = tracks[index++];
      if (!track) return line;
      const attrs = line
        .slice('#EXT-X-MEDIA:'.length)
        .match(/[A-Z0-9-]+=("[^"]*"|[^,]*)/g)!
        .filter((a) => !/^(NAME|LANGUAGE|DEFAULT|AUTOSELECT)=/.test(a));
      const name =
        track.label ?? (track.language === UNDETERMINED ? `Áudio ${index}` : track.language);
      const extra = [
        `NAME="${escapeHlsAttr(name)}"`,
        ...(track.language !== UNDETERMINED ? [`LANGUAGE="${track.language}"`] : []),
        `DEFAULT=${track.isDefault ? 'YES' : 'NO'}`,
        'AUTOSELECT=YES',
      ];
      const [type, group, ...rest] = attrs;
      return `#EXT-X-MEDIA:${[type, group, ...extra, ...rest].join(',')}`;
    })
    .join('\n');
}
