import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

const root = resolve(__dirname, '../..');
const server = resolve(root, 'apps/server');

/**
 * Prepara a stack para os testes:
 * - zera os contadores de limite de taxa no Valkey local, para que execuções seguidas
 *   não sejam barradas pela proteção anti-abuso (ex.: 5 cadastros/hora por IP);
 * - importa os títulos fictícios das fixtures do catálogo (sem chamar o TMDB). A indexação
 *   na busca é feita pelo worker, a partir da outbox.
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
}
