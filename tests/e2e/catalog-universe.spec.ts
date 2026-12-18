import { expect, test, type Page } from './fixtures';
import { adminAccount, ADMIN, API, password, resetRateLimits } from './admin';
import { waitForMailLink } from './mailpit';

/*
 * Catálogo ampliado (Fase 11) de ponta a ponta, só pelas telas. Usa os títulos fictícios das
 * fixtures: "Aventura no Jardim" e a continuação "Aventura no Jardim 2: O Lago", da mesma coleção
 * fictícia do TMDB. A curadoria cria a franquia e a relação no painel; quem assiste vê a coleção, a
 * franquia nas três ordens, os relacionados e o trailer, que só carrega depois do clique.
 */
const FIRST = 'Aventura no Jardim';
const SEQUEL = 'Aventura no Jardim 2: O Lago';

async function titleIds(page: Page) {
  const res = await page.request.get(`${API}/v1/admin/catalog/titles?q=Aventura no Jardim`);
  const { items } = (await res.json()) as { items: { id: string; title: string }[] };
  const id = (title: string) => items.find((t) => t.title === title)!.id;
  return { first: id(FIRST), sequel: id(SEQUEL) };
}

async function viewerAccount(page: Page) {
  resetRateLimits();
  const email = `e2e-universo-${Date.now()}@exemplo.org`;
  await page.request.post(`${API}/v1/auth/register`, {
    data: { email, password, displayName: 'Universo E2E' },
  });
  await page.goto(await waitForMailLink(email, 'Confirme seu e-mail'));
  await expect(page.getByText('E-mail confirmado')).toBeVisible();
  await page.goto('/entrar');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill(password);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await page.getByRole('button', { name: /Universo E2E/ }).click();
  await expect(page).toHaveURL(/\/navegar$/);
}

test('curadoria cria franquia e relação; o site mostra coleção, franquia, relacionados e trailer', async ({
  browser,
  page,
}) => {
  test.setTimeout(180_000);
  const curator = await adminAccount(browser, 'Cura', 'universo');
  const admin = curator.page;
  const ids = await titleIds(admin);

  // Relação: "O Lago" é continuação de "Aventura no Jardim" (cadastrada a partir da continuação).
  await admin.goto(`${ADMIN}/catalogo/${ids.sequel}`);
  await expect(admin.getByRole('heading', { name: 'Curadoria' })).toBeVisible();
  await admin.getByLabel('O título escolhido é').selectOption({ label: 'Prequela deste' });
  await admin.getByLabel('Buscar título relacionado').fill(FIRST);
  await admin.getByRole('button', { name: 'Buscar' }).click();
  await admin.getByRole('button', { name: `Escolher ${FIRST}`, exact: true }).click();
  await expect(admin.getByText('Relação adicionada.')).toBeVisible();
  const relations = admin.getByRole('region', { name: 'Relações com outros títulos' });
  await expect(relations.getByText('Prequela', { exact: true })).toBeVisible();
  await expect(relations.getByRole('link', { name: FIRST })).toBeVisible();

  // Franquia com as três ordens: a recomendada começa pela continuação (só para o teste).
  const name = `E2E Universo das Formigas ${Date.now()}`;
  await admin.getByRole('link', { name: 'Franquias' }).click();
  await admin.getByLabel('Nome da nova franquia').fill(name);
  await admin.getByRole('button', { name: 'Criar franquia' }).click();
  await expect(admin.getByRole('heading', { name, level: 1 })).toBeVisible();
  const franchiseUrl = admin.url();
  const franchiseId = franchiseUrl.split('/').pop()!;
  for (const title of [FIRST, SEQUEL]) {
    await admin.getByLabel('Adicionar título à franquia').fill(title);
    await admin.getByRole('button', { name: 'Buscar' }).click();
    await admin.getByRole('button', { name: `Escolher ${title}`, exact: true }).click();
  }
  await admin.getByLabel(`Ordem recomendada de ${SEQUEL}`, { exact: true }).fill('1');
  await admin.getByLabel(`Ordem recomendada de ${FIRST}`, { exact: true }).fill('2');
  await admin.getByLabel(`Observação de ${SEQUEL}`, { exact: true }).fill('Funciona sozinho');
  await admin.getByRole('button', { name: 'Salvar títulos e ordens' }).click();
  await expect(admin.getByText('Títulos e ordens salvos.')).toBeVisible();

  // Ordem repetida é recusada com a explicação.
  await admin.getByLabel(`Ordem cronológica de ${SEQUEL}`, { exact: true }).fill('1');
  await admin.getByRole('button', { name: 'Salvar títulos e ordens' }).click();
  await expect(admin.getByText(/ordem cronológica deve numerar/)).toBeVisible();
  await admin.reload();
  await expect(admin.getByLabel(`Ordem cronológica de ${SEQUEL}`, { exact: true })).toHaveValue(
    '2',
  );

  // Coleção: criada pela importação; os dois filmes já estão no catálogo.
  await admin.getByRole('link', { name: 'Coleções' }).click();
  await expect(
    admin.getByRole('cell', { name: 'Aventura no Jardim: a coleção', exact: true }),
  ).toBeVisible();

  // Quem assiste.
  await viewerAccount(page);
  await page.goto(`/titulo/${ids.first}`);
  await expect(page.getByRole('heading', { name: FIRST, level: 1 })).toBeVisible();
  await expect(page.getByText('Diretora Fictícia')).toBeVisible();

  const details = page.getByRole('region', { name: 'Ficha técnica' });
  await expect(
    details.getByText('Estúdio Formiga (fictício), Jardim Filmes (fictício)'),
  ).toBeVisible();
  await expect(details.getByText('Brasil, Portugal')).toBeVisible();

  const universe = page.getByRole('region', { name: 'Coleção, franquia e relacionados' });
  await expect(universe.getByRole('link', { name: `${SEQUEL} (2026)` })).toBeVisible();
  await expect(universe.getByRole('link', { name: `${SEQUEL} (2026)` })).toContainText(
    'Continuação',
  );

  // Trailer: nada do YouTube antes do clique; depois, o player sem cookies. O teste não sai para a
  // internet: a resposta do YouTube é simulada.
  const youtube: string[] = [];
  await page.route('https://www.youtube-nocookie.com/**', (route) => {
    youtube.push(route.request().url());
    return route.fulfill({ contentType: 'text/html', body: '<p>player</p>' });
  });
  const trailers = page.getByRole('region', { name: 'Trailers' });
  await expect(trailers.locator('iframe')).toHaveCount(0);
  expect(youtube).toEqual([]);
  await trailers.getByRole('button', { name: /Assistir: Trailer oficial \(fictício\)/ }).click();
  await expect(trailers.locator('iframe')).toHaveAttribute(
    'src',
    'https://www.youtube-nocookie.com/embed/fictPT00001?autoplay=1&rel=0',
  );
  await expect.poll(() => youtube.length).toBeGreaterThan(0);

  // Coleção.
  await universe.getByRole('link', { name: /Aventura no Jardim: a coleção/ }).click();
  await expect(page.getByRole('heading', { name: 'Aventura no Jardim: a coleção' })).toBeVisible();
  const films = page.getByRole('region', { name: 'Em ordem de lançamento' });
  await expect(films.getByRole('link')).toHaveCount(2);
  await expect(films.getByRole('link').first()).toHaveAccessibleName(`${FIRST} (2024)`);
  await expect(films.getByRole('link').last()).toHaveAccessibleName(`${SEQUEL} (2026)`);

  // Franquia nas três ordens.
  await page.goto(`/franquia/${franchiseId}`);
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
  const order = page.getByRole('region', { name: 'Ordem para assistir' });
  await expect(order.getByRole('listitem')).toHaveText([/1º.*Aventura no Jardim/, /2º.*O Lago/]);
  await order.getByRole('button', { name: 'Recomendada' }).click();
  await expect(order.getByRole('button', { name: 'Recomendada' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(order.getByRole('listitem')).toHaveText([
    /1º.*O Lago.*Funciona sozinho/,
    /2º.*Aventura no Jardim/,
  ]);

  // A continuação mostra a prequela e a posição na franquia.
  await page.goto(`/titulo/${ids.sequel}`);
  const sequelUniverse = page.getByRole('region', { name: 'Coleção, franquia e relacionados' });
  await expect(sequelUniverse.getByRole('link', { name: `${FIRST} (2024)` })).toContainText(
    'Prequela',
  );
  await expect(sequelUniverse.getByText(/2º de 2 no lançamento/)).toBeVisible();

  // Excluir a franquia tira a página do ar; os títulos continuam.
  admin.on('dialog', (dialog) => dialog.accept());
  await admin.goto(franchiseUrl);
  await admin.getByRole('button', { name: 'Excluir franquia' }).click();
  await expect(admin).toHaveURL(`${ADMIN}/franquias`);
  await page.goto(`/franquia/${franchiseId}`);
  await expect(
    page.getByText('Franquia não encontrada ou indisponível para este perfil.'),
  ).toBeVisible();

  // Limpa a relação para a próxima execução (os títulos fictícios também saem no teardown).
  await admin.request.delete(`${API}/v1/admin/catalog/titles/${ids.sequel}/relations/${ids.first}`);
});
