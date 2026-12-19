import { expect, test, type Locator, type Page } from './fixtures';
import { adminAccount, ADMIN, API } from './admin';
import { CLIP_PATH, DUAL_AUDIO_CLIP_PATH } from './media';

/*
 * Player avançado (Fase 14) de ponta a ponta. No painel, a curadoria envia dois episódios da série
 * fictícia "Crônicas do Vale": o T1E1 com dois áudios (um sem idioma, outro em japonês). Ela corrige o
 * idioma, marca abertura e créditos e envia uma legenda. No app, o perfil prefere áudio em japonês:
 * o player começa nele, liga a legenda em português, oferece "Pular abertura" e passa sozinho ao
 * próximo episódio depois da contagem.
 */
const SERIES = 'Crônicas do Vale';
const APP = 'http://localhost:3000';

async function seriesId(page: Page) {
  const res = await page.request.get(`${API}/v1/admin/catalog/titles?q=${SERIES}`);
  const { items } = (await res.json()) as { items: { id: string; title: string }[] };
  return items.find((t) => t.title === SERIES)!.id;
}

async function upload(page: Page, file: string, episode: number) {
  await page.getByLabel('Temporada').first().fill('1');
  await page.getByLabel('Episódio').first().fill(String(episode));
  await page.locator('input[type=file][accept^="video"]').setInputFiles(file);
  await page.getByRole('button', { name: 'Enviar', exact: true }).click();
  await expect(page.getByText('Arquivo recebido.')).toBeVisible({ timeout: 30_000 });
  // O vídeo novo aparece primeiro; um de execuções anteriores pode estar pronto até ser substituído.
  await expect(
    page.getByRole('article', {
      name: new RegExp(`^Vídeo T1 E${episode} \\((Recebendo arquivo|Na fila|Processando)\\)$`),
    }),
  ).toHaveCount(0, { timeout: 120_000 });
  const card = page.getByRole('article', { name: `Vídeo T1 E${episode} (Pronto)` }).first();
  await expect(card).toBeVisible();
  return card;
}

/** Chamada à API com a sessão do painel (o Origin é exigido contra CSRF). */
const adminPost = (page: Page, path: string, data?: object) =>
  page.request.post(`${API}${path}`, { headers: { origin: ADMIN }, ...(data ? { data } : {}) });

const playerState = (container: Locator) =>
  container.evaluate((el: HTMLElement) => ({
    audio: el.dataset.audioLanguage,
    text: el.dataset.textLanguage,
  }));

test('faixas de áudio, preferências do perfil, pular abertura e próximo episódio', async ({
  browser,
}) => {
  test.setTimeout(300_000);
  const ana = await adminAccount(browser, 'Ana', 'player');
  const bia = await adminAccount(browser, 'Bia', 'player');
  const titleId = await seriesId(ana.page);

  // Licença aprovada por duas pessoas (o fluxo pelas telas está em playback.spec).
  const license = await adminPost(ana.page, '/v1/admin/licenses', {
    titleId,
    kind: 'public_domain',
    licensor: 'Domínio público',
    territories: ['BR'],
    validFrom: '2020-01-01',
    allowsStreaming: true,
    sourceUrl: 'https://exemplo.org/cronicas-do-vale',
  });
  expect(license.status()).toBe(201);
  const { id: licenseId } = (await license.json()) as { id: string };
  expect((await adminPost(ana.page, `/v1/admin/licenses/${licenseId}/submit`)).ok()).toBe(true);
  const review = await adminPost(bia.page, `/v1/admin/licenses/${licenseId}/review`, {
    decision: 'approve',
  });
  expect(review.ok()).toBe(true);

  // Painel: dois episódios; o primeiro com dois áudios.
  const admin = ana.page;
  await admin.goto(`${ADMIN}/catalogo/${titleId}/midia`);
  await upload(admin, CLIP_PATH, 2);
  const card = await upload(admin, DUAL_AUDIO_CLIP_PATH, 1);
  await expect(card.getByText(/não informou o idioma/)).toBeVisible();
  await expect(card.getByLabel('Rótulo da faixa 2')).toHaveValue('Original');
  await card.getByLabel('Idioma da faixa 1').selectOption('pt');
  await card.getByLabel('Rótulo da faixa 1').fill('Dublado');
  await card.getByRole('button', { name: 'Salvar áudio' }).click();
  await expect(admin.getByText('Faixas de áudio salvas.')).toBeVisible();
  await expect(card.getByText(/não informou o idioma/)).toHaveCount(0);

  await card.getByLabel('Abertura: início').fill('0:01');
  await card.getByLabel('Abertura: fim').fill('0:05');
  await card.getByLabel('Créditos: início').fill('0:09');
  await card.getByLabel('Créditos: fim').fill('0:12');
  await card.getByRole('button', { name: 'Salvar marcações' }).click();
  await expect(admin.getByText('Marcações salvas.')).toBeVisible();

  await card.getByLabel('Idioma', { exact: true }).selectOption('pt-BR');
  await card.locator('input[type=file][accept^=".srt"]').setInputFiles({
    name: 'pt.vtt',
    mimeType: 'text/vtt',
    buffer: Buffer.from('WEBVTT\n\n00:00:00.500 --> 00:00:11.000\nLegenda de teste\n'),
  });
  await expect(admin.getByText('Legenda adicionada.')).toBeVisible();

  // App: Bia prefere áudio em japonês, com legendas automáticas (idioma do perfil: português).
  const app = await bia.page.context().newPage();
  await app.goto(`${APP}/perfis`);
  await app.getByRole('button', { name: 'Gerenciar perfis' }).click();
  await app.getByRole('button', { name: /Bia/ }).click();
  await app.getByLabel('Áudio', { exact: true }).selectOption({ label: 'Japonês' });
  await expect(app.getByLabel('Legendas')).toHaveValue('auto');
  await expect(app.getByLabel('Reproduzir o próximo episódio automaticamente')).toBeChecked();
  await app.getByRole('button', { name: 'Salvar' }).click();
  await app.getByRole('button', { name: 'Concluído' }).click();
  await app.getByRole('button', { name: /Bia/ }).click();
  await expect(app).toHaveURL(/\/navegar$/);

  await app.goto(`${APP}/assistir/${titleId}?temporada=1&episodio=1`);
  const video = app.getByTestId('player');
  const container = app.locator('[data-shaka-player-container]');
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
  // Áudio em japonês (a preferência) e, como não é o idioma do perfil, a legenda em português.
  await expect.poll(() => playerState(container)).toEqual({ audio: 'ja', text: 'pt-BR' });

  // Abertura de 0:01 a 0:05: o botão leva ao fim dela.
  const skip = app.getByRole('button', { name: 'Pular abertura' });
  await expect(skip).toBeVisible();
  await skip.click();
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThanOrEqual(5);

  // Créditos a partir de 0:09: contagem para o T1E2, que começa sozinho.
  const next = app.getByRole('region', { name: 'Próximo episódio' });
  await expect(next).toBeVisible({ timeout: 15_000 });
  await expect(next.getByText('T1 E2 · Episódio 2')).toBeVisible();
  await expect(next.getByText(/Próximo episódio em \d+ segundos?/)).toBeVisible();
  await expect(app).toHaveURL(new RegExp(`/assistir/${titleId}\\?temporada=1&episodio=2$`), {
    timeout: 20_000,
  });
  await expect(app.getByRole('heading', { level: 1, name: /T1 E2/ })).toBeVisible();

  // Último episódio com vídeo: no fim, só a volta ao título.
  await expect
    .poll(
      () =>
        video.evaluate(async (v: HTMLVideoElement) => {
          v.muted = true;
          if (v.paused) await v.play().catch(() => undefined);
          if (v.duration > 2 && v.currentTime < v.duration - 2) v.currentTime = v.duration - 1.5;
          return v.currentTime >= v.duration - 2;
        }),
      { timeout: 30_000 },
    )
    .toBe(true);
  await expect(container.getByRole('link', { name: 'Voltar ao título' })).toBeVisible({
    timeout: 10_000,
  });
  await expect(app.getByRole('region', { name: 'Próximo episódio' })).toHaveCount(0);
});
