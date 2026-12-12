# Como contribuir

Obrigado pelo interesse! Este guia resume o que esperamos de uma contribuição.

## Antes de começar

- Abra uma issue descrevendo o problema ou a proposta antes de mudanças grandes.
- Mudanças de arquitetura exigem um ADR em `docs/adr/` (copie o formato dos existentes).
- Funcionalidades que envolvem conteúdo de terceiros devem respeitar a
  [política de conteúdo](docs/architecture/overview.md#princípios-de-conteúdo): nada de fontes não autorizadas.

## Fluxo

1. Crie um branch a partir de `main`.
2. Rode localmente: `pnpm lint && pnpm typecheck && pnpm test && pnpm test:integration`.
3. Se alterou a API: `pnpm openapi` e versione `packages/api-client/openapi.json` e `src/schema.d.ts`.
4. Se alterou o fluxo do usuário: rode `pnpm test:e2e`.
5. Abra o pull request explicando **o porquê** da mudança e como foi verificada.

## Regras do projeto

- **Uma funcionalidade só está pronta com teste** cobrindo o comportamento real (integração ou E2E),
  não apenas a interface.
- **Migrations** ficam em `apps/server/src/platform/database/migrations`, são registradas em `index.ts`,
  têm `up` e `down` e nunca são editadas depois de publicadas. O CI testa `down` → `up`.
- **Tipos do banco** (`schema.ts`) são atualizados junto com a migration.
- **Módulos** só importam outros módulos pelo serviço público; nada de acessar tabelas de outro domínio
  sem passar pelo serviço dono delas, exceto leituras documentadas.
- **Segredos** nunca entram no código nem no repositório; use variáveis de ambiente.
- **Erros** da API usam `AppError`/`Errors` (problem+json com `code` estável) e mensagens em pt-BR.
- **Auditoria**: toda ação administrativa ou de segurança registra um evento na mesma transação.
- **SQL**: use o query builder ou `sql` com valores interpolados (parametrizados). `sql.raw` é proibido pelo lint.

## Estilo

Prettier e ESLint definem o estilo (`pnpm format`). Commits em português ou inglês, no imperativo,
descrevendo o efeito ("Adiciona limite de perfis por conta").

## Código de conduta

Seja respeitoso. Assédio e discriminação não são tolerados.

## Configuração do repositório (mantenedores)

- Merge apenas por _squash_; branches apagados após o merge.
- Dependabot: alertas, correções de segurança e atualizações semanais (`.github/dependabot.yml`).
- Proteção da `main` (PR obrigatório, CI verde nos 3 jobs, histórico linear, sem force-push nem exclusão)
  está em `.github/rulesets/main.json`. Em repositório privado exige GitHub Pro; quando o repositório
  for público (ou com Pro), aplique com:

  ```bash
  gh api -X POST repos/LeooMatheuss/openstream/rulesets --input .github/rulesets/main.json
  ```

- Ao tornar o repositório público, ative também a varredura de segredos com proteção de push e o
  relato privado de vulnerabilidades (Settings → Code security).
