import { expect, test } from './fixtures';

/** Fase 8: políticas públicas com os dados de quem opera a instância (LGPD, art. 9º). */
test('termos, privacidade e cookies a partir do rodapé, com os dados do operador', async ({
  page,
}) => {
  await page.goto('/');
  const footer = page.getByRole('contentinfo');

  await footer.getByRole('link', { name: 'Política de privacidade' }).click();
  await expect(page).toHaveURL(/\/privacidade$/);
  await expect(page).toHaveTitle('Política de privacidade · Open Stream');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Política de privacidade' }),
  ).toBeVisible();
  await expect(
    page.getByText('Controlador: Instância de testes E2E, 00.000.000/0001-00'),
  ).toBeVisible();
  await expect(
    page.getByText(/Encarregado pelo tratamento.*privacidade@e2e\.exemplo\.org/),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: '6. Seus direitos' })).toBeVisible();

  await page.getByRole('contentinfo').getByRole('link', { name: 'Política de cookies' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Política de cookies' })).toBeVisible();
  // Cada cookie que o sistema grava está descrito.
  for (const name of ['os_at', 'os_rt', 'os_auth', 'os_did', 'os_locale'])
    await expect(page.getByText(new RegExp(`^${name} —`))).toBeVisible();

  await page.getByRole('contentinfo').getByRole('link', { name: 'Termos de uso' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Termos de uso' })).toBeVisible();
  await expect(page.getByText(/disponível em https:\/\/codigo\.e2e\.exemplo\.org/)).toBeVisible();

  // Também nas telas de entrada.
  await page.goto('/entrar');
  await expect(
    page.getByRole('contentinfo').getByRole('link', { name: 'Termos de uso' }),
  ).toBeVisible();
});
