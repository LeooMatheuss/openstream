# Open Stream

Plataforma **open source** de streaming. Reúne em um só lugar o catálogo de vários serviços,
com links para o provedor original, e reproduz conteúdos próprios, de domínio público, Creative Commons
ou devidamente licenciados.

> **Estado atual: Fase 1 (Fundação) concluída.** Contas, verificação de e-mail, sessões e dispositivos,
> perfis com controle parental, funções e permissões, auditoria e painel administrativo de usuários.
> O catálogo chega na Fase 2 e a reprodução na Fase 3. Veja o [roadmap](docs/architecture/overview.md#roadmap).

O Open Stream **não** implementa obtenção não autorizada de conteúdo, extração de vídeos de serviços
pagos, compartilhamento de credenciais, contorno de DRM nem listas IPTV não autorizadas. Nenhum conteúdo
é reproduzido sem uma licença válida registrada (Fase 3).

## Estrutura

```
apps/server     API NestJS (REST /v1, OpenAPI) + worker (outbox, e-mails, manutenção)
apps/web        App do espectador (Next.js)
apps/admin      Painel administrativo (Next.js)
packages/ui           Componentes React e tokens de design (Tailwind v4)
packages/api-client   Cliente TypeScript gerado do OpenAPI
infra/compose   PostgreSQL 18, Valkey e Mailpit para desenvolvimento
tests/e2e       Testes ponta a ponta (Playwright)
docs/           Arquitetura, ADRs, instalação, API, modelo de dados, manual administrativo
```

## Início rápido

Requisitos: Node.js 22+, pnpm 9, Docker com Compose.

```bash
pnpm install
pnpm infra:up
cp apps/server/.env.example apps/server/.env   # troque JWT_SECRET (openssl rand -base64 48)
pnpm build
pnpm db:migrate
```

Em terminais separados:

```bash
pnpm --dir apps/server start          # API      → http://localhost:4000 (docs em /docs)
pnpm --dir apps/server start:worker   # e-mails e manutenção
pnpm --dir apps/web dev               # web      → http://localhost:3000
pnpm --dir apps/admin dev             # admin    → http://localhost:3001
```

Os e-mails de desenvolvimento chegam ao Mailpit: http://localhost:8025.
Para dar acesso administrativo a uma conta já confirmada:

```bash
pnpm --dir apps/server cli grant-role voce@exemplo.org admin
```

Detalhes em [docs/installation.md](docs/installation.md) e [docs/development.md](docs/development.md).

## Testes

| Comando                 | O que cobre                                                    |
| ----------------------- | -------------------------------------------------------------- |
| `pnpm test`             | Unitários (regras de domínio, tokens, CSRF, templates)         |
| `pnpm test:integration` | API completa contra PostgreSQL e Valkey reais (Testcontainers) |
| `pnpm test:e2e`         | Navegador → web → API → banco → worker → e-mail (Playwright)   |

## Documentação

- [Visão de arquitetura e roadmap](docs/architecture/overview.md)
- [Decisões de arquitetura (ADRs)](docs/adr/)
- [API](docs/api.md) · [Modelo de dados](docs/data-model/identity.md) · [Retenção de dados](docs/architecture/data-retention.md)
- [Manual administrativo](docs/admin-manual.md)
- [Como contribuir](CONTRIBUTING.md) · [Política de segurança](SECURITY.md)

## Licença

[GNU Affero General Public License v3.0](LICENSE). Quem oferecer o Open Stream modificado como serviço
precisa disponibilizar o código-fonte das modificações aos usuários.
