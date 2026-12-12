## O que muda e por quê

<!-- Descreva o problema e a solução. Link para a issue, se houver. -->

## Como foi verificado

- [ ] `pnpm lint && pnpm typecheck && pnpm test`
- [ ] `pnpm test:integration` (se tocou a API ou o banco)
- [ ] `pnpm test:e2e` (se tocou fluxos do usuário)
- [ ] `pnpm openapi` executado (se mudou a API)

## Checklist

- [ ] Migrations novas têm `up` e `down` e `schema.ts` foi atualizado
- [ ] Ações administrativas e de segurança registram auditoria
- [ ] Nenhum segredo ou credencial no código
- [ ] Decisão de arquitetura documentada em `docs/adr/` (se aplicável)
- [ ] Nenhuma fonte de conteúdo não autorizada
