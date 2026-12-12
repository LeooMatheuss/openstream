import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { waitForMailLink } from './mailpit';
import { CLIP_PATH } from './media';

/*
 * Reprodução própria de ponta a ponta, só pelas telas: uma pessoa cadastra a licença e envia o
 * vídeo no painel; outra aprova (regra de quatro olhos) e assiste no app; a revogação corta o
 * player. O vídeo é o clipe sintético do global-setup, processado pelo worker com FFmpeg real.
 */
const API = 'http://localhost:4000';
const ADMIN = 'http://localhost:3001';
const password = 'luar sobre o rio doce';
const server = resolve(__dirname, '../../apps/server');

async function adminAccount(browser: Browser, name: string) {
  const email = `e2e-licencas-${name.toLowerCase()}-${Date.now()}@exemplo.org`;
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.request.post(`${API}/v1/auth/register`, {
    data: { email, password, displayName: name },
  });
  await page.goto(await waitForMailLink(email, 'Confirme seu e-mail'));
  await expect(page.getByText('E-mail confirmado')).toBeVisible();
  execFileSync('node', ['dist/cli.js', 'grant-role', email, 'admin'], { cwd: server });
  await page.goto(`${ADMIN}/entrar`);
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill(password);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL(`${ADMIN}/usuarios`);
  return { page, email };
}

async function fixtureTitleId(page: Page) {
  const res = await page.request.get(`${API}/v1/admin/catalog/titles?q=Aventura no Jardim`);
  const { items } = (await res.json()) as { items: { id: string; title: string }[] };
  return items.find((t) => t.title === 'Aventura no Jardim')!.id;
}

test('licença com quatro olhos, envio pelo painel, reprodução no app e revogação', async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const ana = await adminAccount(browser, 'Ana');
  const bia = await adminAccount(browser, 'Bia');
  const titleId = await fixtureTitleId(ana.page);

  // Ana cadastra a licença pelo título no catálogo e a envia para revisão.
  await ana.page.goto(`${ADMIN}/catalogo/${titleId}`);
  await ana.page.getByRole('link', { name: 'Nova licença' }).click();
  await ana.page.getByLabel('Licenciante').fill('Domínio público');
  await ana.page.getByLabel('Fonte (URL https)').fill('https://exemplo.org/aventura-no-jardim');
  await ana.page.getByRole('button', { name: 'Criar rascunho' }).click();
  await expect(ana.page).toHaveURL(/\/licencas\/[0-9a-f-]{36}$/);
  const licenseUrl = ana.page.url();
  await ana.page.getByRole('button', { name: 'Enviar para revisão' }).click();
  await expect(ana.page.getByText('Enviada para revisão.')).toBeVisible();
  // Quem enviou não aprova.
  await ana.page.getByRole('button', { name: 'Aprovar' }).click();
  await expect(ana.page.getByText(/outra pessoa/i)).toBeVisible();

  // Ana envia o vídeo; o worker converte e publica o pacote.
  await ana.page.goto(`${ADMIN}/catalogo/${titleId}/midia`);
  await ana.page.locator('input[type=file][accept^="video"]').setInputFiles(CLIP_PATH);
  await ana.page.getByRole('button', { name: 'Enviar' }).click();
  await expect(ana.page.getByText('Arquivo recebido.')).toBeVisible({ timeout: 30_000 });
  await expect(ana.page.getByText('Pronto', { exact: true })).toBeVisible({ timeout: 120_000 });
  await expect(ana.page.getByText(/Qualidades: 360p/)).toBeVisible();

  // Bia aprova.
  await bia.page.goto(licenseUrl);
  await bia.page.getByRole('button', { name: 'Aprovar' }).click();
  await expect(bia.page.getByText('Licença aprovada.')).toBeVisible();
  await expect(bia.page.getByText('Autoriza reprodução agora')).toBeVisible();

  // Bia assiste no app com o próprio perfil (a sessão do painel vale para o app: mesma API).
  const viewer = await bia.page.context().newPage();
  await viewer.goto('http://localhost:3000/perfis');
  await viewer.getByRole('button', { name: /Bia/ }).click();
  await expect(viewer).toHaveURL(/\/navegar$/);
  await viewer.goto(`http://localhost:3000/titulo/${titleId}`);
  await viewer.getByRole('link', { name: /Assistir no Open Stream/ }).click();
  await expect(viewer).toHaveURL(new RegExp(`/assistir/${titleId}$`));
  await expect(viewer.getByText('Domínio público', { exact: false }).first()).toBeVisible();
  const video = viewer.getByTestId('player');
  // Sem gesto do usuário o navegador pode bloquear áudio: inicia sem som.
  await expect
    .poll(
      () =>
        video.evaluate(async (v: HTMLVideoElement) => {
          v.muted = true;
          if (v.paused) await v.play().catch(() => undefined);
          return v.currentTime;
        }),
      { timeout: 30_000 },
    )
    .toBeGreaterThan(1);

  // Ana revoga: no próximo batimento o player para.
  await ana.page.goto(licenseUrl);
  await ana.page.getByLabel('Motivo da revogação').fill('Teste de revogação E2E.');
  await ana.page.getByRole('button', { name: 'Revogar licença' }).click();
  await expect(ana.page.getByText(/Licença revogada/)).toBeVisible();
  await expect(
    viewer.getByText('A licença deste título deixou de valer.', { exact: false }),
  ).toBeVisible({
    timeout: 30_000,
  });
  await viewer.goto(`http://localhost:3000/titulo/${titleId}`);
  await expect(viewer.getByRole('heading', { name: 'Aventura no Jardim', level: 1 })).toBeVisible();
  await expect(viewer.getByRole('link', { name: /Assistir no Open Stream/ })).toHaveCount(0);
});
