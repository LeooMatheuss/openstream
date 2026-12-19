import type { MediaRendition } from '../../../platform/database/schema.js';
import { audioTracksFromProbe, type AudioTrack, type ProbeAudioStream } from './audio.js';

/** Escada de qualidades (H.264 + AAC). Nunca aumenta a resolução do original. */
export const LADDER = [
  { height: 360, videoBitrate: 800_000 },
  { height: 540, videoBitrate: 1_800_000 },
  { height: 720, videoBitrate: 3_000_000 },
  { height: 1080, videoBitrate: 5_500_000 },
] as const;

export const SEGMENT_SECONDS = 4;
export const AUDIO_BITRATE = 128_000;
export const MAX_DURATION_SECONDS = 6 * 3600;
export const MAX_DIMENSION = 8192;

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

export function selectRenditions(width: number, height: number): MediaRendition[] {
  // Tolerância de 5%: um original de 1070 linhas ainda gera 1080p sem perda perceptível.
  const rungs = LADDER.filter((r) => r.height <= height * 1.05);
  if (!rungs.length) {
    // Originais menores que 360p geram uma única qualidade, na resolução original.
    return [{ height: even(height), width: even(width), videoBitrate: 600_000 }];
  }
  return rungs.map((r) => {
    const h = Math.min(r.height, even(height));
    return { height: h, width: even((width * h) / height), videoBitrate: r.videoBitrate };
  });
}

export interface ProbeResult {
  durationSeconds: number;
  width: number;
  height: number;
  hasAudio: boolean;
  /** Faixas de áudio que entram no pacote (até 8), na ordem do arquivo. */
  audioTracks: AudioTrack[];
  videoCodec: string;
}

interface FfprobeJson {
  format?: { duration?: string; format_name?: string };
  streams?: (ProbeAudioStream & {
    codec_type?: string;
    codec_name?: string;
    width?: number;
    height?: number;
    duration?: string;
    disposition?: { attached_pic?: number; default?: number };
  })[];
}

/** Interpreta a saída JSON do ffprobe. Lança erro legível se o arquivo não é um vídeo utilizável. */
export function parseProbe(json: FfprobeJson): ProbeResult {
  const video = json.streams?.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  if (!video?.width || !video.height) throw new Error('O arquivo não contém uma faixa de vídeo.');
  const duration = Number(json.format?.duration ?? video.duration);
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new Error('Não foi possível determinar a duração do vídeo.');
  }
  if (duration > MAX_DURATION_SECONDS) throw new Error('O vídeo passa de 6 horas.');
  if (video.width > MAX_DIMENSION || video.height > MAX_DIMENSION) {
    throw new Error('Resolução acima do suportado (8192 pixels).');
  }
  return {
    durationSeconds: duration,
    width: video.width,
    height: video.height,
    hasAudio: Boolean(json.streams?.some((s) => s.codec_type === 'audio')),
    audioTracks: audioTracksFromProbe(json.streams),
    videoCodec: video.codec_name ?? 'desconhecido',
  };
}

/**
 * Argumentos do FFmpeg que geram, numa única passada, todas as qualidades em CMAF (fMP4) com
 * manifestos DASH (`manifest.mpd`) e HLS (`master.m3u8`) apontando para os mesmos segmentos.
 * Sem DRM (ADR 0016): o conteúdo é de domínio público, aberto ou licenciado para streaming livre.
 */
export function packagingArgs(options: {
  input: string;
  outputDir: string;
  renditions: MediaRendition[];
  /** Faixas de áudio do arquivo; cada uma vira um conjunto de adaptação (DASH) e um grupo (HLS). */
  audioTracks: AudioTrack[];
  preset: string;
}): string[] {
  const { renditions } = options;
  const split = renditions.length;
  const filter = [
    `[0:v:0]split=${split}${renditions.map((_, i) => `[s${i}]`).join('')}`,
    ...renditions.map(
      (r, i) => `[s${i}]scale=${r.width}:${r.height}:flags=bicubic,setsar=1[v${i}]`,
    ),
  ].join(';');

  const args = ['-hide_banner', '-nostdin', '-y', '-i', options.input, '-filter_complex', filter];
  renditions.forEach((r, i) => {
    args.push(
      '-map',
      `[v${i}]`,
      `-b:v:${i}`,
      String(r.videoBitrate),
      `-maxrate:v:${i}`,
      String(Math.round(r.videoBitrate * 1.07)),
      `-bufsize:v:${i}`,
      String(Math.round(r.videoBitrate * 1.5)),
    );
  });
  args.push(
    '-c:v',
    'libx264',
    '-preset',
    options.preset,
    '-profile:v',
    'high',
    '-pix_fmt',
    'yuv420p',
    // Quadros-chave alinhados a cada segmento em todas as qualidades: troca de qualidade sem saltos.
    '-sc_threshold',
    '0',
    '-force_key_frames',
    `expr:gte(t,n_forced*${SEGMENT_SECONDS})`,
  );
  const audio = options.audioTracks;
  for (const track of audio) args.push('-map', `0:a:${track.sourceIndex}`);
  if (audio.length) args.push('-c:a', 'aac', '-b:a', String(AUDIO_BITRATE), '-ac', '2');
  // Um conjunto de adaptação por idioma: faixas de idiomas diferentes não são qualidades da mesma.
  const audioSets = audio.map((_, i) => `id=${i + 1},streams=${renditions.length + i}`);
  args.push(
    '-dn',
    '-sn',
    '-map_metadata',
    '-1',
    '-map_chapters',
    '-1',
    '-f',
    'dash',
    '-seg_duration',
    String(SEGMENT_SECONDS),
    '-use_template',
    '1',
    '-use_timeline',
    '1',
    '-hls_playlist',
    '1',
    '-hls_master_name',
    'master.m3u8',
    '-adaptation_sets',
    ['id=0,streams=v', ...audioSets].join(' '),
    '-init_seg_name',
    'init-$RepresentationID$.m4s',
    '-media_seg_name',
    'seg-$RepresentationID$-$Number%05d$.m4s',
    '-progress',
    'pipe:1',
    '-stats_period',
    '2',
    `${options.outputDir}/manifest.mpd`,
  );
  return args;
}

export function posterArgs(input: string, output: string, durationSeconds: number): string[] {
  const at = Math.min(durationSeconds * 0.1, 60).toFixed(2);
  return [
    '-hide_banner',
    '-nostdin',
    '-y',
    '-ss',
    at,
    '-i',
    input,
    '-frames:v',
    '1',
    '-vf',
    'scale=640:-2',
    '-q:v',
    '3',
    output,
  ];
}

/** Lê a posição (segundos) de uma linha do `-progress` do FFmpeg, ou `null`. */
export function progressSeconds(line: string): number | null {
  const match = /^out_time_us=(\d+)$/.exec(line.trim());
  return match ? Number(match[1]) / 1_000_000 : null;
}

const CONTENT_TYPES: Record<string, string> = {
  mpd: 'application/dash+xml',
  m3u8: 'application/vnd.apple.mpegurl',
  m4s: 'video/iso.segment',
  mp4: 'video/mp4',
  vtt: 'text/vtt; charset=utf-8',
  jpg: 'image/jpeg',
};

export function contentTypeOf(fileName: string): string {
  return CONTENT_TYPES[fileName.split('.').pop()!.toLowerCase()] ?? 'application/octet-stream';
}

/** Arquivos que podem ser entregues de um pacote: nome simples, sem caminhos. */
export const PACKAGE_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}\.(mpd|m3u8|m4s|vtt|jpg)$/;
