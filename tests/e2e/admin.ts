import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { expect, type Browser } from '@playwright/test';
import { waitForMailLink } from './mailpit';

export const API = 'http://localhost:4000';
export const ADMIN = 'http://localhost:3001';
export const password = 'luar sobre o rio doce';
const root = resolve(__dirname, '../..');
const server = resolve(root, 'apps/server');

/**
 * Zera os contadores de limite de taxa no Valkey local. Os testes cadastram mais contas, do mesmo
 * IP, do que a proteção anti-abuso permite por hora (5 cadastros).
 */
export function resetRateLimits() {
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
}

/** Conta confirmada por e-mail, com a função dada pela CLI (padrão: admin) e conectada ao painel. */
export async function adminAccount(browser: Browser, name: string, prefix: string, role = 'admin') {
  resetRateLimits();
  const email = `e2e-${prefix}-${name.toLowerCase()}-${Date.now()}@exemplo.org`;
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.request.post(`${API}/v1/auth/register`, {
    data: { email, password, displayName: name },
  });
  await page.goto(await waitForMailLink(email, 'Confirme seu e-mail'));
  await expect(page.getByText('E-mail confirmado')).toBeVisible();
  execFileSync('node', ['dist/cli.js', 'grant-role', email, role], { cwd: server });
  await page.goto(`${ADMIN}/entrar`);
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill(password);
  await page.getByRole('button', { name: 'Entrar' }).click();
  // O painel leva cada função à primeira área que ela pode abrir.
  await expect(page).toHaveURL(role === 'moderator' ? `${ADMIN}/moderacao` : `${ADMIN}/painel`);
  return { page, email };
}
