import { expect, test, type Page } from './fixtures';
import { adminAccount, ADMIN, API, password, resetRateLimits } from './admin';
import { waitForMailLink } from './mailpit';

/*
 * Disponibilidade e navegação (Fase 13) de ponta a ponta, só pelas telas. Usa os títulos fictícios:
 * a série anime "Guardiões do Bambuzal" (Crunchyroll, primavera de 2023), o filme anime
 * "Guardiões do Bambuzal: O Filme" e o filme "Aventura no Jardim" (Netflix, animação).
 */
const SERIES = 'Guardiões do Bambuzal';
const ANIME_FILM = 'Guardiões do Bambuzal: O Filme';
const GARDEN = 'Aventura no Jardim';

async function seriesId(page: Page) {
  const res = await page.request.get(`${API}/v1/admin/catalog/titles?q=${SERIES}`);
  const { items } = (await res.json()) as { items: { id: string; title: string }[] };
  return items.find((t) => t.title === SERIES)!.id;
}

async function viewerAccount(page: Page) {
  resetRateLimits();
  const email = `e2e-navegacao-${Date.now()}@exemplo.org`;
  await page.request.post(`${API}/v1/auth/register`, {
    data: { email, password, displayName: 'Navega E2E' },
  });
  await page.goto(await waitForMailLink(email, 'Confirme seu e-mail'));
  await expect(page.getByText('E-mail confirmado')).toBeVisible();
  await page.goto('/entrar');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill(password);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await page.getByRole('button', { name: /Navega E2E/ }).click();
  await expect(page).toHaveURL(/\/navegar$/);
}

const card = (page: Page, title: string) =>
  page.getByRole('main').getByRole('link', { name: new RegExp(`^${title}( |$)`) });

test('navegação por tipo, gênero e filtros; disponibilidade com estado e serviço oculto no painel', async ({
  browser,
  page,
}) => {
  test.setTimeout(180_000);
  await viewerAccount(page);
  const nav = page.getByRole('navigation', { name: 'Principal' });

  // Animes: filtro por temporada de lançamento.
  await nav.getByRole('link', { name: 'Animes' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Animes' })).toBeVisible();
  await expect(card(page, SERIES).first()).toBeVisible();
  await expect(card(page, ANIME_FILM).first()).toBeVisible();
  await page.getByLabel('Temporada').selectOption({ label: 'Primavera de 2023' });
  await expect(page).toHaveURL(/animeSeason=2023-spring/);
  await expect(card(page, ANIME_FILM)).toHaveCount(0);
  await expect(card(page, SERIES).first()).toBeVisible();

  // Filmes: sem os animes; filtro por país de origem (só países com títulos).
  await nav.getByRole('link', { name: 'Filmes' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Filmes' })).toBeVisible();
  await expect(card(page, GARDEN).first()).toBeVisible();
  await expect(card(page, ANIME_FILM)).toHaveCount(0);
  await page.getByLabel('País de origem').selectOption({ label: 'Brasil' });
  await expect(page).toHaveURL(/originCountry=BR/);
  await expect(card(page, GARDEN).first()).toBeVisible();

  // Gêneros: a página do gênero mostra os títulos dele.
  await nav.getByRole('link', { name: 'Gêneros' }).click();
  await page.getByRole('link', { name: 'Animação', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Animação' })).toBeVisible();
  await expect(card(page, GARDEN).first()).toBeVisible();

  await nav.getByRole('link', { name: 'Documentários' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Documentários' })).toBeVisible();

  // Onde assistir: serviço e data da verificação.
  await page.goto('/animes?animeSeason=2023-spring');
  await card(page, SERIES).first().click();
  await expect(page.getByRole('heading', { level: 1, name: SERIES })).toBeVisible();
  const where = page.getByRole('region', { name: 'Onde assistir' });
  await expect(where.getByText('Crunchyroll')).toBeVisible();
  await expect(where.getByText(/Verificado em/)).toBeVisible();
  const titleUrl = page.url();

  // Painel: disponibilidade do título e o serviço oculto no site.
  const curator = await adminAccount(browser, 'Prov', 'provedores');
  const admin = curator.page;
  const id = await seriesId(admin);
  await admin.goto(`${ADMIN}/catalogo/${id}`);
  const availability = admin.getByRole('region', { name: 'Onde assistir' });
  const row = availability.getByRole('row').filter({ hasText: 'Crunchyroll' });
  await expect(row.getByText('Disponível')).toBeVisible();
  await expect(
    availability
      .getByRole('list', { name: 'Histórico de disponibilidade' })
      .getByText(/Entrou em Crunchyroll \(Assinatura\)/),
  ).toBeVisible();

  await admin.getByRole('link', { name: 'Provedores' }).click();
  await expect(admin.getByRole('heading', { level: 1, name: 'Provedores' })).toBeVisible();
  const provider = admin.getByRole('row').filter({ hasText: 'Crunchyroll' });
  await expect(provider.getByRole('cell', { name: '1', exact: true })).toBeVisible();
  await provider.getByRole('button', { name: 'Ocultar Crunchyroll' }).click();
  await expect(admin.getByText('Crunchyroll oculto no site.')).toBeVisible();
  await expect(provider.getByText('Oculto')).toBeVisible();
  try {
    await page.goto(titleUrl);
    await expect(page.getByRole('heading', { level: 1, name: SERIES })).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'Onde assistir' }).getByText('Crunchyroll'),
    ).toHaveCount(0);
  } finally {
    // Volta ao normal para as próximas execuções.
    await provider.getByRole('button', { name: 'Exibir Crunchyroll' }).click();
    await expect(admin.getByText('Crunchyroll exibido no site.')).toBeVisible();
  }
});
