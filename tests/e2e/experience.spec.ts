import { readFileSync } from 'node:fs';
import { expect, test, type Page } from './fixtures';
import { adminAccount, ADMIN, API } from './admin';
import { LONG_CLIP_PATH } from './media';

/*
 * Experiência personalizada de ponta a ponta: com um título licenciado (licença aprovada por
 * duas pessoas e vídeo processado pelo worker, preparados pela API do painel), o perfil assiste
 * um trecho, retoma pelo "Continuar assistindo", guarda na lista, avalia, recebe recomendações,
 * apaga o histórico e passa a interface para o inglês.
 */
const APP = 'http://localhost:3000';
// Título só deste teste: outros testes enviam vídeos para "Noite Sem Fim" em paralelo, e um vídeo
// novo substitui o anterior (apagando o pacote que estava sendo assistido).
const TITLE = 'Farol do Norte';
const origin = { origin: ADMIN };

async function adminPost(page: Page, path: string, data?: unknown) {
  const res = await page.request.post(`${API}${path}`, { data, headers: origin });
  expect(res.ok(), `${path}: ${res.status()} ${await res.text()}`).toBeTruthy();
  return res.status() === 204 ? null : res.json();
}

/** Licença aprovada (quatro olhos) e vídeo pronto para o título; reaproveita o vídeo de execuções anteriores. */
async function makePlayable(ana: Page, bia: Page, titleId: string) {
  const license = await adminPost(ana, '/v1/admin/licenses', {
    titleId,
    kind: 'public_domain',
    allowsStreaming: true,
    licensor: 'Domínio público',
    territories: ['WW'],
    validFrom: '2020-01-01',
    sourceUrl: 'https://exemplo.org/noite-sem-fim',
  });
  await adminPost(ana, `/v1/admin/licenses/${license.id}/submit`);
  await adminPost(bia, `/v1/admin/licenses/${license.id}/review`, { decision: 'approve' });

  const assets = await (await ana.request.get(`${API}/v1/admin/media?titleId=${titleId}`)).json();
  if (assets.some((a: { status: string }) => a.status === 'ready')) return;
  const file = readFileSync(LONG_CLIP_PATH);
  const upload = await adminPost(ana, '/v1/admin/media/uploads', {
    titleId,
    fileName: 'noite-sem-fim.mp4',
    sizeBytes: file.length,
  });
  for (let part = 0; part * upload.partSize < file.length; part++) {
    const res = await ana.request.put(
      `${API}/v1/admin/media/${upload.asset.id}/parts/${part + 1}`,
      {
        data: file.subarray(part * upload.partSize, (part + 1) * upload.partSize),
        headers: { ...origin, 'content-type': 'application/octet-stream' },
      },
    );
    expect(res.ok()).toBeTruthy();
  }
  await adminPost(ana, `/v1/admin/media/${upload.asset.id}/complete`);
  await expect
    .poll(
      async () =>
        (await (await ana.request.get(`${API}/v1/admin/media/${upload.asset.id}`)).json()).status,
      { timeout: 180_000, intervals: [2_000] },
    )
    .toBe('ready');
}

test('continuar assistindo, minha lista, avaliação, recomendações, histórico e inglês', async ({
  browser,
}) => {
  test.setTimeout(300_000);
  const ana = await adminAccount(browser, 'Caio', 'experiencia');
  const bia = await adminAccount(browser, 'Dora', 'experiencia');
  const search = await ana.page.request.get(`${API}/v1/admin/catalog/titles?q=${TITLE}`);
  const titleId = ((await search.json()) as { items: { id: string; title: string }[] }).items.find(
    (t) => t.title === TITLE,
  )!.id;
  await makePlayable(ana.page, bia.page, titleId);

  // Dora entra no app com o próprio perfil: perfil novo só vê as fileiras gerais (e o que toca aqui).
  const page = await bia.page.context().newPage();
  await page.goto(`${APP}/perfis`);
  await page.getByRole('button', { name: /Dora/ }).click();
  await expect(page).toHaveURL(/\/navegar$/);
  await expect(page.getByRole('region', { name: 'Assista no Open Stream' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Continuar assistindo' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: /Recomendados/ })).toHaveCount(0);

  // Assiste um trecho: pula para 45 s de 90 e sai; a saída grava a posição.
  await page.goto(`${APP}/assistir/${titleId}`);
  const video = page.getByTestId('player');
  await expect
    .poll(
      () =>
        video.evaluate(async (v: HTMLVideoElement) => {
          v.muted = true;
          if (v.paused) await v.play().catch(() => undefined);
          return v.readyState;
        }),
      { timeout: 30_000 },
    )
    .toBeGreaterThanOrEqual(2);
  await video.evaluate((v: HTMLVideoElement) => {
    v.currentTime = 45;
  });
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(44);
  await page.getByRole('link', { name: /Voltar ao título/ }).click();
  await expect(page.getByRole('heading', { name: TITLE, level: 1 })).toBeVisible();

  // A página do título oferece retomar; a home mostra a fileira "Continuar assistindo".
  await expect(async () => {
    await page.reload();
    await expect(page.getByText('Continuar de 0 min')).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  await page.goto(`${APP}/navegar`);
  const continueRow = page.getByRole('region', { name: 'Continuar assistindo' });
  await expect(
    continueRow.getByRole('link', { name: new RegExp(`Continuar ${TITLE}`) }),
  ).toBeVisible();

  // Retomar pela fileira: a sessão leva a origem, que o painel mostra só em totais (ADR 0040).
  await continueRow.getByRole('link', { name: new RegExp(`Continuar ${TITLE}`) }).click();
  await expect(page.getByTestId('player')).toBeVisible();
  const overview = await (await ana.page.request.get(`${API}/v1/admin/recommendations`)).json();
  expect(overview.origins).toEqual(
    expect.arrayContaining([expect.objectContaining({ origin: 'continue' })]),
  );
  await page.goto(`${APP}/navegar`);

  // Minha lista e "Gostei" pela página do título.
  await page.goto(`${APP}/titulo/${titleId}`);
  await page.getByRole('button', { name: '+ Minha lista' }).click();
  await expect(page.getByRole('button', { name: '✓ Na minha lista' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: /Gostei/ }).click();
  await expect(page.getByRole('button', { name: /Gostei/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.reload();
  await expect(page.getByRole('button', { name: '✓ Na minha lista' })).toBeVisible();

  await page.getByRole('link', { name: 'Minha lista', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Minha lista', level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: new RegExp(TITLE) })).toBeVisible();

  // Recomendações: mesmo elenco, com o motivo no cartão, sem repetir o que já foi visto nem um
  // título entre as fileiras pessoais (ADR 0040). Os sinais novos, sem nada guardado ainda, são
  // calculados na hora.
  await page.goto(`${APP}/navegar`);
  const recommended = page.getByRole('region', { name: 'Recomendados para você' });
  const garden = recommended.getByRole('link', { name: 'Aventura no Jardim (2024)' });
  await expect(garden).toBeVisible();
  await expect(garden.getByText('Com Atriz Fictícia')).toBeVisible();
  await expect(recommended.getByRole('link', { name: new RegExp(TITLE) })).toHaveCount(0);
  const because = page.getByRole('region', { name: `Porque você assistiu ${TITLE}` });
  await expect(because.getByRole('link', { name: 'Aventura no Jardim (2024)' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Minha lista' })).toBeVisible();

  // Buscas recentes do perfil.
  await page.goto(`${APP}/buscar`);
  await page.getByRole('searchbox').fill('noite');
  await page.getByRole('button', { name: 'Buscar', exact: true }).click();
  await expect(page).toHaveURL(/q=noite/);
  await page.goto(`${APP}/buscar`);
  const recent = page.getByRole('region', { name: 'Buscas recentes' });
  await expect(recent.getByRole('button', { name: 'noite', exact: true })).toBeVisible();
  await recent.getByRole('button', { name: 'Apagar a busca “noite”' }).click();
  await expect(page.getByRole('region', { name: 'Buscas recentes' })).toHaveCount(0);

  // Histórico: apagar o item também o tira de "Continuar assistindo".
  await page.getByRole('link', { name: 'Histórico' }).click();
  await expect(page.getByRole('heading', { name: 'Histórico', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: `Apagar ${TITLE} do histórico` }).click();
  await expect(page.getByText('Nada assistido ainda.')).toBeVisible();
  await page.goto(`${APP}/navegar`);
  await expect(page.getByRole('region', { name: 'Minha lista' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Continuar assistindo' })).toHaveCount(0);

  // Idioma da conta: a interface passa para o inglês.
  await page.goto(`${APP}/conta`);
  await page.getByLabel('Idioma').selectOption('en-US');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByRole('heading', { name: 'Account', level: 1 })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en-US');
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await expect(page.getByRole('region', { name: 'My list' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Recommended for you' })).toBeVisible();

  // E volta ao português.
  await page.goto(`${APP}/conta`);
  await page.getByLabel('Language').selectOption('pt-BR');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: 'Conta', level: 1 })).toBeVisible();
});
