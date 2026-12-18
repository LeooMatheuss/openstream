import { expect, test, type Page } from './fixtures';
import { adminAccount, ADMIN, API, password, resetRateLimits } from './admin';
import { waitForMailLink } from './mailpit';

/*
 * Animes com o AniList (Fase 12) de ponta a ponta, só pelas telas. O seed liga os animes fictícios
 * com as fixtures do AniList: a série "Guardiões do Bambuzal" (duas temporadas, pelo Wikidata) e o
 * filme "Guardiões do Bambuzal: O Filme" (sugestão em revisão). Nada aqui chama o AniList real:
 * ligar uma obra nova pelo painel consulta o AniList e está nos testes de integração.
 */
const SERIES = 'Guardiões do Bambuzal';
const MOVIE = 'Guardiões do Bambuzal: O Filme';

async function titleIds(page: Page) {
  const res = await page.request.get(`${API}/v1/admin/catalog/titles?q=Guardiões do Bambuzal`);
  const { items } = (await res.json()) as { items: { id: string; title: string }[] };
  const id = (title: string) => items.find((t) => t.title === title)!.id;
  return { series: id(SERIES), movie: id(MOVIE) };
}

async function viewerAccount(page: Page) {
  resetRateLimits();
  const email = `e2e-anime-${Date.now()}@exemplo.org`;
  await page.request.post(`${API}/v1/auth/register`, {
    data: { email, password, displayName: 'Anime E2E' },
  });
  await page.goto(await waitForMailLink(email, 'Confirme seu e-mail'));
  await expect(page.getByText('E-mail confirmado')).toBeVisible();
  await page.goto('/entrar');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill(password);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await page.getByRole('button', { name: /Anime E2E/ }).click();
  await expect(page).toHaveURL(/\/navegar$/);
}

test('quem assiste vê temporada, vozes e estúdio; a curadoria revisa e ajusta no painel', async ({
  browser,
  page,
}) => {
  test.setTimeout(180_000);
  const curator = await adminAccount(browser, 'Anime', 'anime');
  const admin = curator.page;
  const ids = await titleIds(admin);

  // Quem assiste: série ligada ao AniList.
  await viewerAccount(page);
  await page.goto(`/titulo/${ids.series}`);
  await expect(page.getByRole('heading', { level: 1, name: SERIES })).toBeVisible();
  await expect(page.getByText('Primavera de 2023')).toBeVisible();

  const voices = page.getByRole('region', { name: 'Vozes' });
  const rin = voices.getByRole('listitem').filter({ hasText: 'Rin' });
  await expect(rin.getByRole('link', { name: 'Aoi Hoshino' })).toBeVisible();
  await expect(rin.getByRole('link', { name: 'Bruna Fictícia' })).toBeVisible();
  await expect(rin.getByText('Japonês')).toBeVisible();
  await expect(rin.getByText('Português')).toBeVisible();

  const details = page.getByRole('region', { name: 'Ficha técnica' });
  await expect(details.getByText('Estúdio Bambu')).toBeVisible();
  await expect(details.getByText(/Chikurin no Shugosha/)).toBeVisible();
  await expect(details.getByRole('list', { name: 'Tags' }).getByText('Shounen')).toBeVisible();
  await expect(details.getByRole('link', { name: 'AniList' })).toHaveAttribute(
    'href',
    'https://anilist.co/anime/1999990601',
  );
  await expect(
    page
      .getByRole('region', { name: 'Mais informações' })
      .getByRole('link', { name: 'MyAnimeList' }),
  ).toHaveAttribute('href', 'https://myanimelist.net/anime/1999990611');

  // Página da dubladora: papéis de voz.
  await rin.getByRole('link', { name: 'Aoi Hoshino' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Aoi Hoshino' })).toBeVisible();
  const roles = page.getByRole('region', { name: 'Vozes em animes' });
  await expect(roles.getByText('Voz de Rin (japonês)')).toBeVisible();

  // O filme ainda não está ligado: sem temporada nem vozes.
  await page.goto(`/titulo/${ids.movie}`);
  await expect(page.getByRole('heading', { level: 1, name: MOVIE })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Vozes' })).toHaveCount(0);

  // Painel: lista de animes com a situação da ligação.
  await admin.goto(`${ADMIN}/catalogo`);
  await admin.getByRole('link', { name: 'Animes' }).click();
  await expect(admin.getByRole('heading', { level: 1, name: 'Animes' })).toBeVisible();
  const row = (title: string) =>
    admin.getByRole('row').filter({ has: admin.getByRole('link', { name: title, exact: true }) });
  await expect(row(SERIES).getByText('Ligado')).toBeVisible();
  await expect(row(SERIES).getByText('Primavera de 2023')).toBeVisible();
  await expect(row(MOVIE).getByText('Em revisão')).toBeVisible();

  // Revisão do filme: a sugestão aparece com a confiança; recusar.
  await row(MOVIE).getByRole('link', { name: MOVIE, exact: true }).click();
  await expect(admin.getByRole('heading', { name: 'Sugestões em revisão' })).toBeVisible();
  await expect(admin.getByText(/confiança 85%/)).toBeVisible();
  await admin
    .getByRole('button', { name: 'Recusar Chikurin no Shugosha Movie: Kaze no Uta' })
    .click();
  await expect(admin.getByText('Sugestão recusada.')).toBeVisible();
  await expect(admin.getByRole('heading', { name: 'Sugestões em revisão' })).toHaveCount(0);

  // Série: obras ligadas por temporada e obras relacionadas que faltam no catálogo.
  await admin.goto(`${ADMIN}/animes/${ids.series}`);
  const linked = admin.getByRole('row').filter({ hasText: 'Chikurin no Shugosha 2nd Season' });
  await expect(linked.getByText('Continuação da obra principal')).toBeVisible();
  await linked.getByLabel('Temporada de Chikurin no Shugosha 2nd Season').selectOption('1');
  await expect(admin.getByText('Temporada salva.')).toBeVisible();
  await expect(linked.getByText('Confirmada no painel')).toBeVisible();
  await expect(
    admin.getByRole('link', { name: 'Chikurin no Shugosha: Tsuki no Yoru' }),
  ).toHaveAttribute('href', 'https://anilist.co/anime/1999990603');

  // Integrações: o AniList aparece com o aviso de uso não comercial.
  await admin.goto(`${ADMIN}/integracoes`);
  await expect(admin.getByText('AniList (animes)')).toBeVisible();
  await expect(admin.getByText(/só para fins não comerciais/)).toBeVisible();
});
