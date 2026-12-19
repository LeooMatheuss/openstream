import { defineConfig, devices } from '@playwright/test';

/**
 * Testes ponta a ponta contra a stack real: navegador → Next.js → API → PostgreSQL/Valkey/Meilisearch → worker → SMTP (Mailpit).
 * Pré-requisitos: `pnpm infra:up`, migrations aplicadas e `pnpm build`.
 * Servidores já em execução são reaproveitados localmente.
 */
const reuse = !process.env.CI;

export default defineConfig({
  testDir: '.',
  globalSetup: './global-setup.ts',
  globalTeardown: './global-teardown.ts',
  timeout: 60_000,
  // Asserções e esperas de navegação (toHaveURL) com folga para a máquina carregada: com 5 s, o
  // primeiro acesso a uma rota do Next.js às vezes passava do limite (ADR 0033).
  expect: { timeout: 10_000 },
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:3000',
    trace: 'retain-on-failure',
    locale: 'pt-BR',
    // O mesmo fuso da instância (APP_TIME_ZONE): as datas do painel seguem o relógio de quem administra.
    timezoneId: 'America/Sao_Paulo',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        // O player inicia a reprodução sozinho; sem um gesto antes, a política de autoplay do
        // Chromium podia segurar o vídeo e deixar os atalhos de teclado sem efeito.
        launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] },
      },
    },
  ],
  webServer: [
    {
      command: 'pnpm --dir apps/server start',
      url: 'http://localhost:4000/health/ready',
      reuseExistingServer: reuse,
      cwd: '../..',
      // Recálculo das recomendações poucos segundos depois de um sinal (ADR 0040; padrão 60 s).
      env: { RECOMMENDATIONS_REFRESH_DELAY_SECONDS: '2' },
    },
    {
      // Worker: processa a outbox (e-mails, índice de busca) e a fila de tarefas. Expõe apenas a saúde.
      command: 'pnpm --dir apps/server start:worker',
      url: 'http://127.0.0.1:4100/health/live',
      reuseExistingServer: reuse,
      cwd: '../..',
      // No CI, os logs do worker (outbox, e-mails, fila) vão para a saída do job: um e-mail que não
      // chega fica diagnosticável.
      stdout: process.env.CI ? 'pipe' : 'ignore',
      env: { RECOMMENDATIONS_REFRESH_DELAY_SECONDS: '2' },
    },
    {
      command: 'pnpm --dir apps/web start',
      url: 'http://localhost:3000',
      reuseExistingServer: reuse,
      cwd: '../..',
      // Dados do operador mostrados nas políticas (legal.spec.ts).
      env: {
        OPERATOR_NAME: 'Instância de testes E2E',
        OPERATOR_DOCUMENT: '00.000.000/0001-00',
        OPERATOR_ADDRESS: 'Rua dos Testes, 1, São Paulo, SP',
        OPERATOR_CONTACT_EMAIL: 'contato@e2e.exemplo.org',
        DPO_NAME: 'Encarregada de testes',
        DPO_EMAIL: 'privacidade@e2e.exemplo.org',
        SOURCE_CODE_URL: 'https://codigo.e2e.exemplo.org',
      },
    },
    {
      command: 'pnpm --dir apps/admin start',
      url: 'http://localhost:3001/entrar',
      reuseExistingServer: reuse,
      cwd: '../..',
    },
  ],
});
