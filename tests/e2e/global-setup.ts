import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { resetRateLimits } from './admin';
import { CLIP_PATH, DUAL_AUDIO_CLIP_PATH, LONG_CLIP_PATH } from './media';

const root = resolve(__dirname, '../..');
const server = resolve(root, 'apps/server');

/**
 * Prepara a stack para os testes:
 * - zera os contadores de limite de taxa no Valkey local, para que execuções seguidas
 *   não sejam barradas pela proteção anti-abuso (ex.: 5 cadastros/hora por IP);
 * - importa os títulos fictícios das fixtures do catálogo (sem chamar o TMDB). A indexação
 *   na busca é feita pelo worker, a partir da outbox;
 * - gera com o FFmpeg os clipes sintéticos: o curto, enviado pelo painel no teste de reprodução, e o
 *   longo, que permite parar no meio ("Continuar assistindo" pede ao menos 30 s e menos de 90%).
 */
export default function globalSetup() {
  resetRateLimits();
  execFileSync(
    'node',
    ['dist/cli.js', 'catalog:seed-fixtures', 'src/modules/catalog/test/fixtures'],
    { cwd: server, stdio: 'inherit' },
  );
  clip(CLIP_PATH, 12);
  clip(LONG_CLIP_PATH, 90);
  dualAudioClip(DUAL_AUDIO_CLIP_PATH, 12);
}

function dualAudioClip(path: string, seconds: number) {
  execFileSync('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=640x360:rate=24',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:sample_rate=48000',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=660:sample_rate=48000',
    '-t',
    String(seconds),
    '-map',
    '0:v',
    '-map',
    '1:a',
    '-map',
    '2:a',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-metadata:s:a:0',
    'language=und',
    '-metadata:s:a:1',
    'language=jpn',
    '-metadata:s:a:1',
    'handler_name=Original',
    '-shortest',
    path,
  ]);
}

function clip(path: string, seconds: number) {
  execFileSync('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=640x360:rate=24',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:sample_rate=48000',
    '-t',
    String(seconds),
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-shortest',
    path,
  ]);
}
