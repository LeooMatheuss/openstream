import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

/**
 * Zera os contadores de limite de taxa no Valkey local, para que execuções seguidas
 * dos testes não sejam barradas pela proteção anti-abuso (ex.: 5 cadastros/hora por IP).
 */
export default function globalSetup() {
  const compose = resolve(__dirname, '../../infra/compose/docker-compose.yml');
  execFileSync(
    'docker',
    [
      'compose',
      '-f',
      compose,
      'exec',
      '-T',
      'valkey',
      'sh',
      '-c',
      "valkey-cli --scan --pattern 'rl:*' | xargs -r valkey-cli del; valkey-cli --scan --pattern 'auth:login-fail:*' | xargs -r valkey-cli del",
    ],
    { stdio: 'inherit' },
  );
}
