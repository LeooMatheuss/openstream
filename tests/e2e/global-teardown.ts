import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

/**
 * Remove o que os testes deixaram no banco de desenvolvimento: contas `e2e-…`, canais, denúncias e
 * os títulos fictícios importados no setup (ADR 0033).
 */
export default function globalTeardown() {
  execFileSync('node', ['dist/cli.js', 'test:cleanup'], {
    cwd: resolve(__dirname, '../../apps/server'),
    stdio: 'inherit',
  });
}
