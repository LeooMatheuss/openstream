import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { CLIP_PATH } from './media';

const root = resolve(__dirname, '../..');
const server = resolve(root, 'apps/server');

/**
 * Prepara a stack para os testes:
 * - zera os contadores de limite de taxa no Valkey local, para que execuções seguidas
 *   não sejam barradas pela proteção anti-abuso (ex.: 5 cadastros/hora por IP);
 * - importa os títulos fictícios das fixtures do catálogo (sem chamar o TMDB). A indexação
 *   na busca é feita pelo worker, a partir da outbox;
 * - gera com o FFmpeg o clipe sintético enviado pelo painel no teste de reprodução.
 */
export default function globalSetup() {
  execFileSync(
    'docker',
    [
      'compose',
      '-f',
      resolve(root, 'infra/compose/docker-compose.yml'),
      'exec',
      '-T',
      'valkey',
      'sh',
      '-c',
      "valkey-cli --scan --pattern 'rl:*' | xargs -r valkey-cli del; valkey-cli --scan --pattern 'auth:login-fail:*' | xargs -r valkey-cli del",
    ],
    { stdio: 'inherit' },
  );
  execFileSync(
    'node',
    ['dist/cli.js', 'catalog:seed-fixtures', 'src/modules/catalog/test/fixtures'],
    { cwd: server, stdio: 'inherit' },
  );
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
    '12',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-shortest',
    CLIP_PATH,
  ]);
}
