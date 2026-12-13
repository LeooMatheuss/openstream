# Desenvolvimento

## Rodando em modo de desenvolvimento

```bash
pnpm infra:up
pnpm --dir apps/server dev          # API com recompilação
pnpm --dir apps/server start:worker # worker (use o build; o dev da API recria dist/)
pnpm --dir apps/web dev
pnpm --dir apps/admin dev
```

## Convenções do servidor

- **Novo módulo**: `src/modules/<nome>/{domain,application,http}` + `<nome>.module.ts`, importado em `api.module.ts`.
- **Rotas são autenticadas por padrão.** Use `@Public()` para abrir e `@RequirePermissions('x.y')` para restringir.
- **Toda escrita relevante** em transação, com `AuditService.record(..., trx)` e efeitos externos pela outbox.
- **Revogações** de sessão: chame `SessionService.publishRevocations(ids)` _depois_ do commit.
- **DTOs** de entrada com `class-validator`; de saída com `@ApiProperty` e `@ApiOkResponse` para o OpenAPI.

## Nova migration

1. Crie `src/platform/database/migrations/000N_descricao.ts` com `up` e `down`.
2. Registre em `migrations/index.ts` e atualize `schema.ts`.
3. `pnpm --dir apps/server build && pnpm db:migrate`; o teste de integração verifica a reversão.

## Cliente da API

Depois de mudar controllers ou DTOs: `pnpm openapi` (gera `openapi.json` e `schema.d.ts`). O CI falha se estiverem desatualizados.

## App instalável (PWA)

O manifesto fica em `apps/web/app/manifest.ts`, os ícones em `apps/web/public` e o service worker em
`apps/web/public/sw.js` ([ADR 0026](adr/0026-plataforma-web-instalavel.md)). O service worker só é
registrado no build de produção (`pnpm build && pnpm --dir apps/web start`): em `next dev` ele atrapalharia
o recarregamento. Ele guarda apenas a página `/offline` e os ícones; nunca acrescente API, mídia ou páginas
autenticadas ao cache. Ao mudar o `sw.js`, troque o nome do cache (`openstream-shell-vN`).

## Demonstração

Para ver a plataforma com conteúdo de verdade ([ADR 0033](adr/0033-demonstracao-e-limpeza-de-testes.md)),
com a API e o worker em execução:

```bash
DEMO_PASSWORD='uma senha forte' pnpm demo:seed   # sem DEMO_PASSWORD, a senha é gerada e mostrada uma vez
pnpm demo:live                                   # sinal de teste do Canal Demonstração (Ctrl+C para parar)
pnpm demo:clean                                  # remove tudo o que a demonstração criou
```

O `demo:seed` cria sete curtas em domínio público com licença aprovada em quatro olhos e vídeo importado do
Internet Archive, três contas (`demo.espectador@exemplo.org` com perfil infantil, `demo.curadoria@` e
`demo.revisao@exemplo.org` no painel) e o canal ao vivo com guia. Ele espera o worker converter os vídeos
(`--no-wait` para sair antes); sem internet, ou com `--offline`, usa um clipe sintético. Não roda com
`NODE_ENV=production`.

## Testes

- Unitários: `*.spec.ts` ao lado do código.
- Integração: `*.int-spec.ts`; sobem PostgreSQL e Valkey com Testcontainers (Docker necessário).
- E2E: `tests/e2e`; reaproveitam servidores locais em execução ou sobem os builds de produção (`CI=true`).
  O setup zera os contadores de limite de taxa no Valkey local. O teardown roda `pnpm test:cleanup`, que
  apaga as contas `e2e-…` e `carga-…@exemplo.org`, os canais e denúncias delas e os títulos fictícios;
  rode-o à mão depois de uma execução interrompida.
