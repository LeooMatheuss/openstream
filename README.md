# Open Stream

Plataforma **open source** de streaming **sob demanda**: filmes, séries e, em breve, animes. Reúne em um só lugar o catálogo de vários serviços,
com links para o provedor original, e reproduz conteúdos próprios, de domínio público, Creative Commons
ou devidamente licenciados.

> **Estado atual: Fase 14 (player avançado) concluída.** Além da fundação (contas, perfis com controle parental,
> funções, auditoria), do catálogo (TMDB, Wikidata, Internet Archive, busca, "onde assistir"), da reprodução
> própria licenciada (revisão em quatro olhos, FFmpeg DASH/HLS, player Shaka, limite de telas) e da
> experiência por perfil (continuar assistindo, Minha lista, recomendações, português e inglês), há
> administração completa (denúncias e retirada, licenças, estatísticas, relatórios) e o site instalável no
> computador (PWA). A TV ao vivo da Fase 5 saiu: a plataforma é só sob demanda
> ([ADR 0034](docs/adr/0034-plataforma-somente-sob-demanda.md)). O catálogo tem animes e formatos, coleções,
> franquias com três ordens para assistir, títulos relacionados, produtoras, países, idiomas, tags e
> trailers que só carregam com um clique ([ADR 0035](docs/adr/0035-anime-franquias-e-relacoes.md),
> [ADR 0036](docs/adr/0036-trailers-incorporados.md)). Os animes são ligados ao AniList, que traz temporada de
> lançamento, estúdio, vozes japonesas e brasileiras, demografia e relações, com revisão no painel
> ([ADR 0037](docs/adr/0037-anilist-fonte-de-animes.md)). "Onde assistir" mostra se a oferta está confirmada, quando
> foi verificada e de onde o título saiu, com menus Filmes, Séries, Animes, Documentários e Gêneros e filtros por
> país, idioma e temporada ([ADR 0038](docs/adr/0038-disponibilidade-e-navegacao.md)). O player escolhe áudio e
> legenda pelas preferências do perfil, pula abertura e recapitulação e emenda o próximo episódio
> ([ADR 0039](docs/adr/0039-player-avancado.md)). Para produção: imagens
> Docker e Compose com HTTPS automático, CSP com nonce, scan DAST no CI, testes de carga, OpenTelemetry,
> backup com teste de restauração e políticas públicas (termos, privacidade e cookies, cópia dos dados pela
> LGPD). Uma instância de demonstração, com curtas em domínio público, sobe com `pnpm demo:seed`. Veja o
> [roadmap](docs/architecture/overview.md#roadmap) e o [plano sob demanda](docs/architecture/plano-sob-demanda.md).

O Open Stream **não** implementa obtenção não autorizada de conteúdo, extração de vídeos de serviços
pagos, compartilhamento de credenciais, contorno de DRM nem listas IPTV não autorizadas. Nenhum conteúdo
é reproduzido sem uma licença válida, registrada e aprovada por revisão humana.

## Estrutura

```
apps/server     API NestJS (REST /v1, OpenAPI) + worker (outbox, fila de tarefas, sincronização, e-mails)
apps/web        App do espectador (Next.js)
apps/admin      Painel administrativo (Next.js)
packages/ui           Componentes React e tokens de design (Tailwind v4)
packages/api-client   Cliente TypeScript gerado do OpenAPI
infra/compose   PostgreSQL 18, Valkey, Meilisearch, SeaweedFS (S3) e Mailpit para desenvolvimento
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
pnpm --dir apps/server start:worker   # e-mails, busca, sincronização do catálogo
pnpm --dir apps/web dev               # web      → http://localhost:3000
pnpm --dir apps/admin dev             # admin    → http://localhost:3001
```

Os e-mails de desenvolvimento chegam ao Mailpit: http://localhost:8025.
Para dar acesso administrativo a uma conta já confirmada:

```bash
pnpm --dir apps/server cli grant-role voce@exemplo.org admin
```

Para trazer filmes e séries, coloque um token de leitura do TMDB em `TMDB_API_TOKEN` (veja
[instalação](docs/installation.md#catálogo)). Sem token, o worker ainda traz os filmes de licença aberta do
Internet Archive para revisão no painel. Para ver a plataforma com curtas em domínio público já licenciados
e prontos para assistir ([demonstração](docs/development.md#demonstração)):

```bash
pnpm demo:seed    # contas, títulos e vídeos; pnpm demo:clean remove tudo
```

Para ver as telas com dados fictícios, sem chamar o TMDB:

```bash
pnpm --dir apps/server cli catalog:seed-fixtures src/modules/catalog/test/fixtures
pnpm --dir apps/server cli catalog:remove-fixtures   # para remover depois
```

Detalhes em [docs/installation.md](docs/installation.md) e [docs/development.md](docs/development.md).

## Testes

| Comando                 | O que cobre                                                                 |
| ----------------------- | --------------------------------------------------------------------------- |
| `pnpm test`             | Unitários (regras de domínio, tokens, CSRF, templates)                      |
| `pnpm test:integration` | API completa contra PostgreSQL, Valkey e Meilisearch reais (Testcontainers) |
| `pnpm test:e2e`         | Navegador → web → API → banco → worker → e-mail (Playwright)                |
| `pnpm dast`             | Scan de segurança OWASP ZAP no site, no painel e na API (ADR 0028)          |
| `pnpm load:test`        | Carga com k6: navegação, busca e reprodução (ADR 0030)                      |
| `pnpm test:cleanup`     | Remove do banco local as contas e títulos deixados pelos testes             |

## Documentação

- [Visão de arquitetura e roadmap](docs/architecture/overview.md)
- [Decisões de arquitetura (ADRs)](docs/adr/)
- [API](docs/api.md) · Modelo de dados: [identidade](docs/data-model/identity.md), [catálogo](docs/data-model/catalog.md), [reprodução](docs/data-model/playback.md), [experiência](docs/data-model/experience.md), [administração](docs/data-model/administration.md) · [Retenção de dados](docs/architecture/data-retention.md)
- [Política de conteúdo e licenciamento](docs/policies/content-and-licensing.md) (denúncias e pedidos de retirada)
- [Manual administrativo](docs/admin-manual.md) · [Produção: instalação, backup e operação](docs/deployment.md)
- [Como contribuir](CONTRIBUTING.md) · [Política de segurança](SECURITY.md)

## Licença

[GNU Affero General Public License v3.0](LICENSE). Quem oferecer o Open Stream modificado como serviço
precisa disponibilizar o código-fonte das modificações aos usuários.
