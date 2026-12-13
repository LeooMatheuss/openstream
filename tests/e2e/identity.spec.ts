import { readFileSync } from 'node:fs';
import { expect, test } from './fixtures';
import { waitForMailLink } from './mailpit';

const password = 'sol de inverno na serra';

test('cadastro, confirmação por e-mail, login, perfis e saída', async ({ page }) => {
  const email = `e2e-${Date.now()}@exemplo.org`;

  await page.goto('/cadastro');
  await page.getByLabel('Nome').fill('Teste E2E');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill(password);
  await page.getByRole('button', { name: 'Criar conta' }).click();
  await expect(page.getByRole('heading', { name: 'Confirme seu e-mail' })).toBeVisible();

  // Antes de confirmar, o login é recusado com a opção de reenvio.
  await page.goto('/entrar');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill(password);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByText('Confirme seu e-mail antes de entrar')).toBeVisible();

  const link = await waitForMailLink(email, 'Confirme seu e-mail');
  await page.goto(link);
  await expect(page.getByText('E-mail confirmado')).toBeVisible();
  // O token sai da barra de endereço depois de lido.
  expect(page.url()).not.toContain('token');

  await page.getByRole('link', { name: 'Entrar' }).last().click();
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill(password);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { name: 'Quem está assistindo?' })).toBeVisible();

  // Cria um perfil infantil protegido por PIN.
  await page.getByRole('button', { name: 'Gerenciar perfis' }).click();
  await page.getByText('Adicionar perfil').click();
  await page.getByLabel('Nome').fill('Pequeno');
  await page.getByLabel('Perfil infantil').check();
  await page.getByLabel('Classificação indicativa máxima').selectOption('BR-10');
  await page.getByRole('button', { name: 'Definir PIN' }).click();
  await page.getByLabel('Novo PIN (4 a 6 dígitos)').fill('2468');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await page.getByRole('button', { name: 'Concluído' }).click();

  await page.getByRole('button', { name: /Pequeno/ }).click();
  await page.getByRole('textbox', { name: 'PIN' }).fill('1111');
  await page.getByRole('button', { name: 'Abrir perfil' }).click();
  await expect(page.getByText('PIN incorreto.')).toBeVisible();
  await page.getByRole('textbox', { name: 'PIN' }).fill('2468');
  await page.getByRole('button', { name: 'Abrir perfil' }).click();

  // Depois de escolher o perfil, a pessoa chega ao catálogo.
  await expect(page).toHaveURL(/\/navegar$/);
  await page.getByRole('link', { name: 'Conta' }).click();
  await expect(page.getByText(email)).toBeVisible();
  await expect(page.getByText('este dispositivo')).toBeVisible();

  // Cópia dos dados (LGPD): o arquivo traz a conta e os perfis, sem senha nem PIN.
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Baixar meus dados' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^open-stream-meus-dados-\d{4}-\d{2}-\d{2}\.json$/);
  const data = JSON.parse(readFileSync((await file.path())!, 'utf8'));
  expect(data.account.email).toBe(email);
  expect(data.profiles.map((p: { name: string }) => p.name)).toEqual(['Teste E2E', 'Pequeno']);
  expect(JSON.stringify(data)).not.toMatch(/argon2|2468/);

  await page.getByRole('button', { name: 'Sair' }).click();
  await expect(page).toHaveURL(/\/entrar$/);
  await page.goto('/conta');
  await expect(page).toHaveURL(/\/entrar\?next=%2Fconta$/);
});

test('redefinição de senha por e-mail', async ({ page, request }) => {
  const email = `e2e-reset-${Date.now()}@exemplo.org`;
  await request.post('http://localhost:4000/v1/auth/register', {
    data: { email, password, displayName: 'Reset' },
  });
  await page.goto(await waitForMailLink(email, 'Confirme seu e-mail'));
  await expect(page.getByText('E-mail confirmado')).toBeVisible();

  await page.goto('/esqueci-senha');
  await page.getByLabel('E-mail').fill(email);
  await page.getByRole('button', { name: 'Enviar link' }).click();
  await expect(page.getByText(/você receberá o link/)).toBeVisible();

  await page.goto(await waitForMailLink(email, 'Redefinição de senha'));
  await page.getByLabel('Nova senha', { exact: true }).fill('nova frase de senha segura');
  await page.getByLabel('Confirme a nova senha').fill('nova frase de senha segura');
  await page.getByRole('button', { name: 'Salvar nova senha' }).click();
  await expect(page.getByText('Senha alterada')).toBeVisible();

  await page.goto('/entrar');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill('nova frase de senha segura');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { name: 'Quem está assistindo?' })).toBeVisible();
});
