import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

/** Remove os títulos fictícios importados no setup, para não ficarem no banco de desenvolvimento. */
export default function globalTeardown() {
  execFileSync('node', ['dist/cli.js', 'catalog:remove-fixtures'], {
    cwd: resolve(__dirname, '../../apps/server'),
    stdio: 'inherit',
  });
}
