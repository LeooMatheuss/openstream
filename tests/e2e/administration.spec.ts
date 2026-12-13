import { readFileSync } from 'node:fs';
import { expect, test, type Page } from './fixtures';
import { adminAccount, ADMIN, API } from './admin';
import { waitForMail, waitForMailLink } from './mailpit';
import { LONG_CLIP_PATH } from './media';

/*
 * Administração (Fase 6) de ponta a ponta: quem assiste denuncia; a moderação suspende a licença
 * e o player para; a análise é concluída e quem denunciou recebe o resultado por e-mail. Um
 * titular pede a retirada sem conta e confirma o e-mail. O painel mostra estatísticas, integrações
 * e a matriz de funções.
 */
const APP = 'http://localhost:3000';
const TITLE = 'Noite Sem Fim';
const origin = { origin: ADMIN };

async function adminPost(page: Page, path: string, data?: unknown) {
  const res = await page.request.post(`${API}${path}`, { data, headers: origin });
  expect(res.ok(), `${path}: ${res.status()} ${await res.text()}`).toBeTruthy();
  return res.status() === 204 ? null : res.json();
}

async function titleIdOf(page: Page) {
  const search = await page.request.get(`${API}/v1/admin/catalog/titles?q=${TITLE}`);
  return ((await search.json()) as { items: { id: string; title: string }[] }).items.find(
    (t) => t.title === TITLE,
  )!.id;
}

/**
 * Deixa o título com uma única licença aprovada (a deste teste) e vídeo pronto. Licenças de
 * execuções anteriores são revogadas: senão a suspensão de uma não pararia a reprodução.
 */
async function makePlayable(ana: Page, bia: Page, titleId: string) {
  const old = await (
    await ana.request.get(`${API}/v1/admin/licenses?titleId=${titleId}&pageSize=100`)
  ).json();
  for (const l of old.items as { id: string; status: string }[]) {
    if (l.status === 'approved' || l.status === 'suspended') {
      await adminPost(bia, `/v1/admin/licenses/${l.id}/revoke`, {
        reason: 'Limpeza do teste E2E.',
      });
    }
  }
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
  if (assets.some((a: { status: string }) => a.status === 'ready')) return license.id as string;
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
      {
        timeout: 180_000,
        intervals: [2_000],
      },
    )
    .toBe('ready');
  return license.id as string;
}

test('denúncia, retirada pela moderação que para o player, desfazer e concluir', async ({
  browser,
}) => {
  test.setTimeout(300_000);
  const ana = await adminAccount(browser, 'Ana', 'moderacao');
  const bia = await adminAccount(browser, 'Bia', 'moderacao');
  const mod = await adminAccount(browser, 'Moa', 'moderacao', 'moderator');
  const titleId = await titleIdOf(ana.page);
  const licenseId = await makePlayable(ana.page, bia.page, titleId);

  // Bia assiste com o próprio perfil e denuncia pela página do título.
  const viewer = await bia.page.context().newPage();
  await viewer.goto(`${APP}/perfis`);
  await viewer.getByRole('button', { name: /Bia/ }).click();
  await expect(viewer).toHaveURL(/\/navegar$/);
  await viewer.goto(`${APP}/titulo/${titleId}`);
  await viewer.getByRole('button', { name: 'Denunciar' }).click();
  await viewer.getByLabel('Motivo').selectOption('copyright');
  await expect(viewer.getByRole('link', { name: 'pedido de retirada', exact: true })).toBeVisible();
  await viewer
    .getByLabel('Detalhes (opcional)')
    .fill('Acho que este filme não é de domínio público.');
  await viewer.getByRole('button', { name: 'Enviar denúncia' }).click();
  await expect(viewer.getByText('Denúncia recebida.')).toBeVisible();
  await viewer.getByRole('button', { name: 'Fechar' }).click();

  await viewer.goto(`${APP}/assistir/${titleId}`);
  const video = viewer.getByTestId('player');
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

  // Moa (moderação) encontra a denúncia na fila, assume e suspende a licença como cautelar.
  await mod.page.goto(`${ADMIN}/moderacao`);
  await mod.page.getByRole('link', { name: TITLE }).first().click();
  await expect(
    mod.page.getByRole('heading', { name: new RegExp(`Denúncia: ${TITLE}`) }),
  ).toBeVisible();
  await mod.page.getByRole('button', { name: 'Assumir a análise' }).click();
  await expect(mod.page.getByText('Análise assumida.')).toBeVisible();
  await mod.page.getByLabel('Ação', { exact: true }).selectOption('license_suspended');
  await mod.page.getByLabel('Motivo', { exact: true }).fill('Conferir a cadeia de direitos.');
  await mod.page.getByRole('button', { name: 'Retirar do ar' }).click();
  await expect(mod.page.getByText(/Conteúdo retirado do ar/)).toBeVisible();

  // No próximo batimento o player para.
  await expect(
    viewer.getByText('A licença deste título deixou de valer.', { exact: false }),
  ).toBeVisible({
    timeout: 30_000,
  });
  // A licença aparece suspensa no painel.
  await ana.page.goto(`${ADMIN}/licencas/${licenseId}`);
  await expect(ana.page.getByText('Suspensa', { exact: true }).first()).toBeVisible();
  await expect(ana.page.getByText(/Denúncia .*Conferir a cadeia de direitos/)).toBeVisible();

  // Moa desfaz a retirada e conclui como improcedente; Bia recebe o resultado.
  await mod.page.getByRole('button', { name: 'Desfazer a retirada' }).click();
  await expect(mod.page.getByText('Retirada desfeita.')).toBeVisible();
  await mod.page.getByLabel('Decisão', { exact: true }).selectOption('dismissed');
  await mod.page
    .getByLabel('Explicação', { exact: true })
    .fill('A obra está em domínio público no Brasil.');
  await mod.page.getByRole('button', { name: 'Concluir análise' }).click();
  await expect(mod.page.getByText(/Análise concluída/)).toBeVisible();
  await expect(mod.page.getByText('Improcedente', { exact: true }).first()).toBeVisible();
  const mail = await waitForMail(bia.email, 'Sua denúncia foi analisada');
  expect(mail).toContain('domínio público no Brasil');

  // Com a suspensão desfeita, o título volta a tocar.
  await viewer.goto(`${APP}/titulo/${titleId}`);
  await expect(viewer.getByRole('link', { name: /Assistir no Open Stream/ })).toBeVisible();
});

test('pedido de retirada público só entra na fila depois de confirmar o e-mail', async ({
  browser,
}) => {
  const ana = await adminAccount(browser, 'Ana', 'retirada');
  const titleId = await titleIdOf(ana.page);
  const email = `e2e-titular-${Date.now()}@estudio.example`;

  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(APP);
  await page.getByRole('link', { name: 'Pedido de retirada' }).click();
  await expect(page.getByRole('heading', { name: 'Pedido de retirada de conteúdo' })).toBeVisible();
  await page.getByLabel('Endereço do conteúdo no Open Stream').fill(`${APP}/titulo/${titleId}`);
  await page.getByLabel('Seu nome').fill('Estúdio Exemplo');
  await page.getByLabel('E-mail').fill(email);
  await page
    .getByLabel('Obra protegida e direito que você detém')
    .fill('Somos os produtores e detemos os direitos.');
  await page.getByLabel(/Declaro, de boa-fé/).check();
  await page.getByRole('button', { name: 'Enviar pedido' }).click();
  await expect(page.getByText(/Pedido recebido/)).toBeVisible();

  // Antes da confirmação o pedido não aparece na fila.
  const before = await (
    await ana.page.request.get(
      `${API}/v1/admin/moderation/reports?kind=takedown&status=pending&pageSize=100`,
    )
  ).json();
  expect(JSON.stringify(before)).not.toContain(email);

  await page.goto(await waitForMailLink(email, 'Confirme seu pedido de retirada'));
  await expect(page.getByText(/E-mail confirmado. Seu pedido está em análise/)).toBeVisible();
  await waitForMail(email, 'Pedido de retirada recebido');

  await ana.page.goto(`${ADMIN}/moderacao`);
  await ana.page.getByLabel('Tipo').selectOption('takedown');
  await ana.page.getByRole('link', { name: TITLE }).first().click();
  await expect(ana.page.getByText(email)).toBeVisible();
  await expect(ana.page.getByText('Somos os produtores e detemos os direitos.')).toBeVisible();
  // Conclui para não acumular pedidos entre execuções.
  await ana.page.getByLabel('Decisão', { exact: true }).selectOption('dismissed');
  await ana.page.getByLabel('Explicação', { exact: true }).fill('Teste E2E.');
  await ana.page.getByRole('button', { name: 'Concluir análise' }).click();
  await expect(ana.page.getByText(/Análise concluída/)).toBeVisible();
});

test('painel com estatísticas, monitoramento, integrações, relatórios e funções', async ({
  browser,
}) => {
  const { page } = await adminAccount(browser, 'Ana', 'painel');
  await expect(page.getByRole('heading', { name: 'Painel', level: 1 })).toBeVisible();
  await expect(page.getByText('Assistindo agora')).toBeVisible();
  await expect(page.getByText(/Reproduções por dia/)).toBeVisible();
  await page.getByText('Ver tabela').click();
  await expect(page.getByRole('columnheader', { name: 'Reproduções' })).toBeVisible();

  await page.getByRole('link', { name: 'Monitoramento' }).click();
  await expect(page.getByRole('heading', { name: 'Monitoramento da reprodução' })).toBeVisible();

  await page.getByRole('link', { name: 'Integrações' }).click();
  const storage = page.getByRole('row', { name: /Armazenamento S3/ });
  await expect(storage.getByText('Funcionando')).toBeVisible();
  await expect(
    page.getByRole('row', { name: /Meilisearch/ }).getByText('Funcionando'),
  ).toBeVisible();

  await page.getByRole('link', { name: 'Relatórios' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Baixar CSV' }).nth(1).click();
  expect((await download).suggestedFilename()).toBe('licencas-pendencias.csv');

  await page.getByRole('link', { name: 'Funções' }).click();
  await expect(page.getByRole('columnheader', { name: 'Moderação' })).toBeVisible();
  await expect(page.getByText('moderation.manage')).toBeVisible();
});
