import { expect, test, type Page } from './fixtures';
import { adminAccount, ADMIN, API } from './admin';

/*
 * Recomendações v2 de ponta a ponta (ADR 0040): o perfil consente usar a navegação, abre um título,
 * recebe recomendações com motivo, marca "não me interessa" e "amei", revoga o consentimento (os
 * sinais somem da cópia dos dados) e o painel ajusta pesos, exclui um título e exporta os dados de
 * treino. Usa os títulos fictícios das fixtures ("Aventura no Jardim" e a continuação).
 */
const APP = 'http://localhost:3000';

async function titleId(page: Page, title: string) {
  const res = await page.request.get(
    `${API}/v1/admin/catalog/titles?q=${encodeURIComponent(title)}`,
  );
  return ((await res.json()) as { items: { id: string; title: string }[] }).items.find(
    (t) => t.title === title,
  )!.id;
}

async function exportData(page: Page) {
  const res = await page.request.get(`${API}/v1/me/data-export`);
  expect(res.ok()).toBeTruthy();
  return res.json();
}

test('consentimento, sinais, motivo, "não me interessa", "amei" e painel', async ({ browser }) => {
  test.setTimeout(180_000);
  const rita = await adminAccount(browser, 'Rita', 'recomendacoes');
  const garden = await titleId(rita.page, 'Aventura no Jardim');
  const sequel = await titleId(rita.page, 'Aventura no Jardim 2: O Lago');

  // Escolhe o perfil e liga o consentimento na edição do perfil.
  const page = await rita.page.context().newPage();
  await page.goto(`${APP}/perfis`);
  await page.getByRole('button', { name: /Rita/ }).click();
  await expect(page).toHaveURL(/\/navegar$/);
  await expect(page.getByRole('region', { name: 'Recomendados para você' })).toHaveCount(0);

  await page.goto(`${APP}/perfis`);
  await page.getByRole('button', { name: 'Gerenciar perfis' }).click();
  await page.getByRole('button', { name: /Rita/ }).click();
  const consent = page.getByLabel('Usar minha navegação para melhorar as recomendações');
  await expect(consent).not.toBeChecked();
  await consent.check();
  await page.getByRole('button', { name: 'Salvar' }).click();
  await page.getByRole('button', { name: 'Concluído' }).click();

  // Abrir a página do título é um sinal de navegação (guardado: houve consentimento).
  const signal = page.waitForResponse(
    (r) => r.url().endsWith('/v1/me/signals') && r.request().method() === 'POST',
  );
  await page.goto(`${APP}/titulo/${garden}`);
  expect(await (await signal).json()).toEqual({ recorded: true });

  // A home já traz a continuação, com o motivo no cartão.
  await page.goto(`${APP}/navegar`);
  const recommended = page.getByRole('region', { name: 'Recomendados para você' });
  const sequelCard = recommended.getByRole('link', { name: /Aventura no Jardim 2: O Lago/ });
  await expect(sequelCard).toBeVisible();
  await expect(sequelCard.getByText('Da coleção Aventura no Jardim: a coleção')).toBeVisible();
  await expect(
    recommended
      .getByRole('link', { name: /Guardiões do Bambuzal: O Filme/ })
      .getByText('Porque você viu Aventura no Jardim'),
  ).toBeVisible();

  // Abrir pela fileira guarda a origem (só para os totais do painel) até a reprodução.
  await sequelCard.click();
  await expect(
    page.getByRole('heading', { name: 'Aventura no Jardim 2: O Lago', level: 1 }),
  ).toBeVisible();
  expect(
    await page.evaluate((id) => sessionStorage.getItem(`openstream.origin.${id}`), sequel),
  ).toContain('"origin":"recommended"');

  // "Não me interessa": sai das recomendações na hora.
  await page.getByRole('button', { name: 'Não me interessa' }).click();
  await expect(page.getByRole('button', { name: '✓ Não me interessa' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.goto(`${APP}/navegar`);
  await expect(page.getByRole('link', { name: /Aventura no Jardim 2: O Lago/ })).toHaveCount(0);

  // "Amei" no título visto.
  await page.goto(`${APP}/titulo/${garden}`);
  await page.getByRole('button', { name: /Amei/ }).click();
  await expect(page.getByRole('button', { name: /Amei/ })).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(page.getByRole('button', { name: /Amei/ })).toHaveAttribute('aria-pressed', 'true');

  let data = await exportData(page);
  let profile = data.profiles[0];
  expect(profile.browseSignals).toBe(true);
  expect(profile.browsingSignals.map((s: { title: string }) => s.title)).toContain(
    'Aventura no Jardim',
  );
  expect(profile.ratings).toEqual([expect.objectContaining({ rating: 'amei' })]);
  expect(profile.notInterested).toEqual([
    expect.objectContaining({ title: 'Aventura no Jardim 2: O Lago' }),
  ]);

  // Revogar o consentimento apaga os sinais guardados; o navegador para de enviá-los.
  await page.goto(`${APP}/perfis`);
  await page.getByRole('button', { name: 'Gerenciar perfis' }).click();
  await page.getByRole('button', { name: /Rita/ }).click();
  await page.getByLabel('Usar minha navegação para melhorar as recomendações').uncheck();
  await page.getByRole('button', { name: 'Salvar' }).click();
  await page.getByRole('button', { name: 'Concluído' }).click();
  data = await exportData(page);
  profile = data.profiles[0];
  expect(profile.browseSignals).toBe(false);
  expect(profile.browsingSignals).toEqual([]);
  let sent = false;
  page.on('request', (r) => {
    if (r.url().endsWith('/v1/me/signals')) sent = true;
  });
  await page.goto(`${APP}/titulo/${garden}`);
  await expect(page.getByRole('heading', { name: 'Aventura no Jardim', level: 1 })).toBeVisible();
  expect(sent).toBe(false);

  // Painel: situação, pesos, exclusão e exportação de treino.
  const admin = rita.page;
  await admin.goto(`${ADMIN}/recomendacoes`);
  await expect(admin.getByRole('heading', { name: 'Recomendações', level: 1 })).toBeVisible();
  await expect(admin.getByText('Com consentimento de navegação')).toBeVisible();
  const collection = admin.getByLabel('Coleção');
  await collection.fill('5');
  await admin.getByRole('button', { name: 'Gravar pesos' }).click();
  await expect(admin.getByText('Pesos gravados.')).toBeVisible();
  await expect(admin.getByLabel('Coleção')).toHaveValue('5');
  await admin.getByRole('button', { name: 'Voltar ao padrão' }).click();
  await admin.getByRole('button', { name: 'Gravar pesos' }).click();
  await expect(admin.getByLabel('Coleção')).toHaveValue('3');

  await admin.getByLabel('Motivo (opcional)').fill('Teste E2E');
  await admin.getByLabel('Excluir título das recomendações').fill('Guardiões do Bambuzal');
  await admin.getByRole('button', { name: 'Buscar', exact: true }).click();
  await admin
    .getByRole('button', { name: 'Escolher Guardiões do Bambuzal: O Filme', exact: true })
    .click();
  const excluded = admin
    .getByRole('listitem')
    .filter({ hasText: 'Guardiões do Bambuzal: O Filme' });
  await expect(excluded.getByText(/Teste E2E/)).toBeVisible();
  await excluded.getByRole('button', { name: 'Voltar a recomendar' }).click();
  await expect(admin.getByText('Nenhum título excluído.')).toBeVisible();

  const training = await admin.request.get(`${API}/v1/admin/recommendations/training-data.jsonl`);
  expect(training.ok()).toBeTruthy();
  expect(training.headers()['content-type']).toContain('application/x-ndjson');
  for (const line of (await training.text()).split('\n').filter(Boolean)) {
    expect(Object.keys(JSON.parse(line)).sort()).toEqual(['event', 'profile', 'title', 'week']);
  }
});
