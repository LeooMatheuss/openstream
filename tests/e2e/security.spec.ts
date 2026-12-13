import { ADMIN } from './admin';
import { expect, test } from './fixtures';

/** Fase 8: CSP com nonce por requisição no site e no painel (ADR 0028). */
test('site e painel enviam CSP com nonce novo a cada página', async ({ page }) => {
  for (const url of ['/', '/entrar', `${ADMIN}/entrar`]) {
    const first = await page.request.get(url);
    const second = await page.request.get(url);
    const csp = first.headers()['content-security-policy'];
    expect(csp, url).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("'strict-dynamic'");
    expect(csp).not.toContain("'unsafe-eval'");
    const nonce = /'nonce-([^']+)'/.exec(csp)![1];
    expect(second.headers()['content-security-policy']).not.toContain(nonce);
    // Todos os scripts da página levam o nonce do cabeçalho.
    const html = await first.text();
    const scripts = html.match(/<script\b[^>]*>/g) ?? [];
    expect(scripts.length).toBeGreaterThan(0);
    for (const tag of scripts) expect(tag, url).toContain(`nonce="${nonce}"`);
  }
});
