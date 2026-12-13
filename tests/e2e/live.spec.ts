import { spawn, type ChildProcess } from 'node:child_process';
import { expect, test, type Page } from '@playwright/test';
import { adminAccount, ADMIN, API } from './admin';

/*
 * Ao vivo de ponta a ponta, na stack real com MediaMTX: a administradora cadastra o canal pelo
 * painel, gera a chave e envia o guia XMLTV; o FFmpeg manda o sinal de teste por SRT; a licença é
 * aprovada por outra pessoa e o canal é publicado. No app, o perfil vê o canal no ar, assiste com
 * o selo AO VIVO, vê o programa atual do guia e favorita. A revogação da licença corta o player.
 */
const APP = 'http://localhost:3000';
const origin = { origin: ADMIN };
let encoder: ChildProcess | undefined;

test.afterAll(() => {
  encoder?.kill('SIGKILL');
});

async function adminPost(page: Page, path: string, data?: unknown) {
  const res = await page.request.post(`${API}${path}`, { data, headers: origin });
  expect(res.ok(), `${path}: ${res.status()} ${await res.text()}`).toBeTruthy();
  return res.status() === 204 ? null : res.json();
}

/** Guia de teste: o programa atual e o seguinte, em horas cheias (UTC). */
function guideXml() {
  const hour = 3_600_000;
  const base = Math.floor(Date.now() / hour) * hour;
  const fmt = (ms: number) =>
    new Date(ms).toISOString().replace(/[-:T]/g, '').slice(0, 14) + ' +0000';
  return `<?xml version="1.0" encoding="UTF-8"?>
<tv>
  <channel id="e2e.tv"><display-name>Canal E2E</display-name></channel>
  <programme start="${fmt(base)}" stop="${fmt(base + hour)}" channel="e2e.tv"><title>Oficina de ciências</title></programme>
  <programme start="${fmt(base + hour)}" stop="${fmt(base + 2 * hour)}" channel="e2e.tv"><title>Concerto da noite</title></programme>
</tv>`;
}

test('canal autorizado: painel, sinal SRT, guia, reprodução, favorito e revogação', async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const ana = await adminAccount(browser, 'Elis', 'aovivo');
  const bia = await adminAccount(browser, 'Fabi', 'aovivo');
  const name = `Canal E2E ${Date.now()}`;

  // Cadastro pelo painel.
  const panel = ana.page;
  await panel.goto(`${ADMIN}/ao-vivo`);
  await panel.getByRole('link', { name: 'Novo canal' }).click();
  await panel.getByLabel('Nome').fill(name);
  await panel.getByLabel('Categoria').selectOption('education');
  await panel.getByLabel('Classificação indicativa').selectOption('BR-L');
  await panel.getByLabel('Identificador do canal no XMLTV').fill('e2e.tv');
  await panel.getByRole('button', { name: 'Criar rascunho' }).click();
  await expect(panel.getByRole('heading', { name, level: 1 })).toBeVisible();
  const channelId = panel.url().split('/').pop()!;

  // Chave de envio, mostrada uma vez, e guia por arquivo.
  await panel.getByRole('button', { name: 'Gerar chave de envio' }).click();
  await expect(panel.getByTestId('stream-key')).toBeVisible();
  const srtUrl = (await panel.getByTestId('srt-url').textContent())!.trim();
  await panel.locator('input[type=file][accept*="xml"]').setInputFiles({
    name: 'guia.xml',
    mimeType: 'application/xml',
    buffer: Buffer.from(guideXml()),
  });
  await expect(panel.getByText('Guia importado.')).toBeVisible();
  await expect(panel.getByText('Oficina de ciências')).toBeVisible();

  // Sem licença, não publica.
  await panel.getByRole('button', { name: 'Publicar' }).click();
  await expect(panel.getByText(/licença/i).first()).toBeVisible();

  // O "encoder do parceiro": barras e tom de teste por SRT.
  encoder = spawn('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-re',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=640x360:rate=24',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:sample_rate=48000',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-tune',
    'zerolatency',
    '-g',
    '48',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-t',
    '300',
    '-f',
    'mpegts',
    srtUrl,
  ]);

  // Licença do canal aprovada por outra pessoa; publicação pelo painel.
  const license = await adminPost(panel, '/v1/admin/licenses', {
    channelId,
    kind: 'own_production',
    allowsStreaming: true,
    licensor: 'Emissora parceira E2E',
    territories: ['BR'],
    validFrom: '2020-01-01',
    sourceUrl: 'https://exemplo.org/autorizacao-e2e',
  });
  await adminPost(panel, `/v1/admin/licenses/${license.id}/submit`);
  await adminPost(bia.page, `/v1/admin/licenses/${license.id}/review`, { decision: 'approve' });
  await panel.reload();
  await panel.getByRole('button', { name: 'Publicar' }).click();
  await expect(panel.getByText('Canal publicado.')).toBeVisible();

  // O worker cria o caminho no MediaMTX e lê a saúde (a cada 30 s).
  await expect(async () => {
    await panel.reload();
    await expect(panel.getByText('No ar').first()).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 90_000, intervals: [5_000] });

  // App: o perfil de Fabi vê o canal, assiste ao vivo e favorita.
  const page = await bia.page.context().newPage();
  await page.goto(`${APP}/perfis`);
  await page.getByRole('button', { name: /Fabi/ }).click();
  await expect(page).toHaveURL(/\/navegar$/);
  const liveRow = page.getByRole('region', { name: 'Ao vivo agora' });
  await expect(liveRow.getByRole('link', { name: new RegExp(name) })).toBeVisible();
  await page.getByRole('link', { name: 'Ao vivo', exact: true }).click();
  await page.getByLabel('Buscar canal').fill(name);
  await page.getByRole('link', { name: new RegExp(name) }).click();

  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
  await expect(page.getByTestId('now-title')).toHaveText('Oficina de ciências');
  await expect(page.getByText('Concerto da noite')).toBeVisible();
  await expect(page.getByTestId('live-badge')).toBeVisible();
  const video = page.getByTestId('player');
  await expect
    .poll(
      () =>
        video.evaluate(async (v: HTMLVideoElement) => {
          v.muted = true;
          if (v.paused) await v.play().catch(() => undefined);
          return v.readyState;
        }),
      { timeout: 45_000 },
    )
    .toBeGreaterThanOrEqual(2);
  const t0 = await video.evaluate((v: HTMLVideoElement) => v.currentTime);
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(t0 + 1);

  await page.getByRole('button', { name: /Favoritar/ }).click();
  await expect(page.getByRole('button', { name: /Favoritado/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // Grade de programação.
  const guide = await page.context().newPage();
  await guide.goto(`${APP}/ao-vivo/guia`);
  await expect(guide.getByRole('heading', { name: 'Grade de programação' })).toBeVisible();
  await expect(guide.getByText('Oficina de ciências').first()).toBeVisible();
  await guide.close();

  // Revogação: o próximo batimento encerra a reprodução e o canal sai do app.
  await adminPost(panel, `/v1/admin/licenses/${license.id}/revoke`, {
    reason: 'Fim da parceria (E2E).',
  });
  await expect(page.getByText(/autorização deste canal deixou de valer/)).toBeVisible({
    timeout: 40_000,
  });
  await page.goto(`${APP}/ao-vivo`);
  await expect(page.getByRole('heading', { name: 'Ao vivo', level: 1 })).toBeVisible();
  await expect(page.getByText('Carregando…')).toHaveCount(0);
  await expect(page.getByRole('link', { name: new RegExp(name) })).toHaveCount(0);
});
