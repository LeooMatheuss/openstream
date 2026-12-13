# ADR 0028 — CSP com nonce, HSTS e scan DAST no CI

- Estado: aceito (2026-12-13)

## Contexto

Site e painel tinham cabeçalhos básicos (`X-Frame-Options`, `nosniff`), mas nenhuma CSP: uma falha de XSS
teria acesso livre à página. Para produção, o roadmap pedia CSP, HSTS e testes de segurança dinâmicos.

## Decisão

- **CSP por requisição com nonce** (`packages/ui/src/csp.ts`), aplicada no `proxy.ts` do site e do painel:
  scripts só com o nonce e `'strict-dynamic'`, sem `unsafe-inline` nem `unsafe-eval` em produção; estilos
  com nonce (atributos `style=""` liberados, não executam código); imagens, mídia e conexões só da própria
  origem, da API e das fontes de capas autorizadas (TMDB, Internet Archive); `object-src 'none'`,
  `frame-ancestors 'none'`, `base-uri` e `form-action` restritos; `upgrade-insecure-requests` em HTTPS.
  As páginas passam a ser renderizadas por requisição para receber o nonce.
- Os testes E2E falham se o navegador bloquear qualquer coisa pela CSP (`tests/e2e/fixtures.ts`).
- **Fontes externas removidas do CSS** (a Roboto do Shaka vinha do Google Fonts): ninguém de fora recebe
  o IP de quem assiste e a CSP não libera origens de fontes.
- `Cross-Origin-Opener-Policy` e `Cross-Origin-Resource-Policy: same-origin`, `Permissions-Policy` no
  painel. **Sem COEP**: exigiria CORP nas capas do TMDB e do Internet Archive, que não o enviam.
- **HSTS** de um ano com `includeSubDomains` no Caddy (ADR 0027), sem `preload` (decisão de cada operador).
- **DAST com OWASP ZAP** no CI (`tests/dast/scan.sh`): baseline com spider no site e no painel e scan ativo
  da API guiado pelo OpenAPI. Qualquer alerta FAIL reprova; ajustes justificados em `zap-rules.tsv`.

## Alternativas

- **CSP com hashes** em vez de nonce: não funciona com os scripts inline que o Next.js gera por página.
- **CSP só em modo relatório**: não protege; os testes E2E já garantem que nada legítimo é bloqueado.

## Consequências

Sem páginas estáticas em cache no site e no painel (o nonce muda a cada requisição). Novas origens de
imagem ou mídia precisam entrar em `csp.ts`. O scan DAST acrescenta alguns minutos ao CI.
