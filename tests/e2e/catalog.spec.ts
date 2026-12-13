import { expect, test, type Page } from './fixtures';
import { waitForMailLink } from './mailpit';

/*
 * Usa os títulos fictícios das fixtures (importados no global-setup, sem chamar o TMDB):
 * "Aventura no Jardim" (L), "Noite Sem Fim" (18) e a série "Crônicas do Vale" (12).
 */
const password = 'luar sobre o rio doce';

async function signUpAndLogin(page: Page, name: string) {
  const email = `e2e-catalogo-${Date.now()}@exemplo.org`;
  await page.request.post('http://localhost:4000/v1/auth/register', {
    data: { email, password, displayName: name },
  });
  await page.goto(await waitForMailLink(email, 'Confirme seu e-mail'));
  await expect(page.getByText('E-mail confirmado')).toBeVisible();
  await page.goto('/entrar');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill(password);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { name: 'Quem está assistindo?' })).toBeVisible();
}

/**
 * A busca é indexada pelo worker de forma assíncrona: repete a consulta até o título aparecer. Confere
 * o título, não o total: o banco local pode ter outros títulos (a demonstração, por exemplo).
 */
async function searchFor(page: Page, q: string, title: string) {
  await expect(async () => {
    await page.goto(`/buscar?q=${encodeURIComponent(q)}`);
    await expect(page.getByRole('link', { name: title })).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
}

test('navegar, buscar e abrir títulos; perfil infantil respeita a classificação', async ({
  page,
}) => {
  await signUpAndLogin(page, 'Catálogo E2E');

  // Sem perfil escolhido, o catálogo leva à escolha de perfil e volta depois.
  await page.goto('/navegar');
  await expect(page).toHaveURL(/\/perfis\?next=%2Fnavegar$/);
  await page.getByRole('button', { name: /Catálogo E2E/ }).click();
  await expect(page).toHaveURL(/\/navegar$/);

  const trending = page.getByRole('region', { name: 'Em alta' });
  await expect(trending.getByRole('link', { name: 'Aventura no Jardim (2024)' })).toBeVisible();
  await expect(trending.getByRole('link', { name: 'Noite Sem Fim (2023)' })).toBeVisible();

  // Série: temporadas e episódios vêm da API.
  await trending.getByRole('link', { name: 'Crônicas do Vale (2022)' }).click();
  await expect(page.getByRole('heading', { name: 'Crônicas do Vale', level: 1 })).toBeVisible();
  await expect(page.getByText('2 temporadas')).toBeVisible();
  await expect(page.getByText('Prime Video')).toBeVisible();
  await page.getByLabel('Temporada', { exact: true }).selectOption({ label: 'Temporada 2' });
  await expect(page.getByText('Episódio 1 da temporada 2 (fictício).')).toBeVisible();

  // Busca tolerante a palavra incompleta.
  await searchFor(page, 'noit', 'Noite Sem Fim (2023)');
  await page.getByRole('link', { name: 'Noite Sem Fim (2023)' }).click();
  await expect(page.getByRole('heading', { name: 'Noite Sem Fim', level: 1 })).toBeVisible();
  const adultOnly = page.url();

  // Perfil infantil limitado a 10 anos.
  await page.getByRole('link', { name: 'Perfis' }).click();
  await page.getByRole('button', { name: 'Gerenciar perfis' }).click();
  await page.getByText('Adicionar perfil').click();
  await page.getByLabel('Nome').fill('Criança');
  await page.getByLabel('Perfil infantil').check();
  await page.getByLabel('Classificação indicativa máxima').selectOption('BR-10');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await page.getByRole('button', { name: 'Concluído' }).click();
  await page.getByRole('button', { name: /Criança/ }).click();
  await expect(page).toHaveURL(/\/navegar$/);

  const kidsRow = page.getByRole('region', { name: 'Em alta' });
  await expect(kidsRow.getByRole('link', { name: 'Aventura no Jardim (2024)' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Noite Sem Fim/ })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /Crônicas do Vale/ })).toHaveCount(0);

  // A busca responde (com ou sem outros títulos livres), mas sem o título acima da classificação.
  await page.goto('/buscar?q=noite');
  await expect(page.getByText(/^(\d+ títulos?|Nenhum título encontrado\.)$/)).toBeVisible();
  await expect(page.getByRole('link', { name: /Noite Sem Fim/ })).toHaveCount(0);
  await page.goto(adultOnly);
  await expect(
    page.getByText('Título não encontrado ou indisponível para este perfil.'),
  ).toBeVisible();
});
