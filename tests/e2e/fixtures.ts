import { expect, test as base, type BrowserContext } from '@playwright/test';

export { expect };
export type { Page } from '@playwright/test';

/**
 * Todo teste falha se o navegador bloquear algo pela CSP (ADR 0028), no site e no painel: uma
 * violação é uma tela quebrada para o usuário. Vale também para contextos abertos com newContext.
 */
export const test = base.extend<{ cspGuard: void }>({
  cspGuard: [
    async ({ context, browser }, use) => {
      const violations: string[] = [];
      const watch = (ctx: BrowserContext) =>
        ctx.on('console', (message) => {
          if (/Content Security Policy/i.test(message.text()))
            violations.push(`${message.location().url}: ${message.text()}`);
        });
      watch(context);
      const newContext = browser.newContext.bind(browser);
      browser.newContext = async (...args) => {
        const ctx = await newContext(...args);
        watch(ctx);
        return ctx;
      };
      await use();
      browser.newContext = newContext;
      expect(violations, 'violações da CSP').toEqual([]);
    },
    { auto: true },
  ],
});
