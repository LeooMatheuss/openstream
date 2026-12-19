<div align="center">

# Open Stream

**Plataforma open source de streaming sob demanda: filmes, séries e animes num só lugar.**

Reúne o catálogo de vários serviços, mostra onde cada título está disponível e reproduz
conteúdos próprios, de domínio público, Creative Commons ou devidamente licenciados.

[![CI](https://github.com/LeooMatheuss/openstream/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/LeooMatheuss/openstream/actions/workflows/ci.yml)
[![Licença: AGPL v3](https://img.shields.io/badge/licen%C3%A7a-AGPL%20v3-blue.svg)](LICENSE)
![Node.js 22+](https://img.shields.io/badge/node-%E2%89%A522.12-339933?logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript&logoColor=white)

[Funcionalidades](#funcionalidades) · [Arquitetura](#arquitetura) · [Início rápido](#início-rápido) ·
[Produção](#produção) · [Testes](#testes) · [Documentação](#documentação)

</div>

---

## Sobre

O Open Stream é uma plataforma web completa (site para quem assiste, painel administrativo, API e
worker) para operar um serviço de streaming sob demanda com respeito a direitos autorais e à
privacidade de quem usa.

- **Catálogo agregado** do TMDB, Wikidata, AniList e Internet Archive, com "onde assistir" verificado
  periodicamente e link direto para o provedor original.
- **Reprodução própria** só do que tem licença registrada e aprovada por revisão humana.
- **Privacidade por padrão**: dados mínimos, consentimento explícito para sinais de navegação, cópia dos
  dados e retenção documentada, conforme a LGPD.

> [!IMPORTANT]
> O Open Stream **não** implementa obtenção não autorizada de conteúdo, extração de vídeos de serviços
> pagos, compartilhamento de credenciais, contorno de DRM nem listas IPTV não autorizadas. Nenhum
> conteúdo é reproduzido sem uma licença válida, registrada e aprovada por revisão humana.

## Funcionalidades

### Para quem assiste

- **Perfis** por conta, com perfil infantil, classificação indicativa máxima e PIN.
- **Catálogo** de filmes, séries e animes, com menus Filmes, Séries, Animes, Documentários e Gêneros, busca
  instantânea com filtros (país, idioma, temporada de anime, ordem) e títulos relacionados.
- **Franquias e coleções** com três ordens para assistir (lançamento, cronológica e recomendada).
- **Onde assistir**: ofertas por serviço com estado (disponível ou não confirmada), data da última
  verificação e títulos que saíram recentemente.
- **Player** DASH/HLS (Shaka) com várias faixas de áudio, legendas, preferências por perfil, pular
  abertura e recapitulação e próximo episódio com contagem.
- **Experiência pessoal**: continuar assistindo, Minha lista, histórico, "Gostei", "Amei" e "Não me
  interessa".
- **Recomendações explicáveis**: cada cartão diz por que foi sugerido, há diversidade entre gêneros e
  franquias, e o uso da navegação depende de consentimento do perfil.
- **Português e inglês**, site instalável (PWA) e acessível por teclado e leitor de tela.

### Para quem opera

- **Painel administrativo** com funções e permissões granulares, auditoria de todas as ações e
  configurações validadas.
- **Curadoria** de animes, tags, relações, franquias e coleções; revisão das ligações com o AniList.
- **Licenças** com revisão em quatro olhos, documentos anexos e revogação.
- **Mídia**: envio em partes, conversão com FFmpeg para DASH/HLS, faixas de áudio, legendas, marcações
  de abertura e créditos e reprocessamento.
- **Moderação**: denúncias e pedidos de retirada com prazos.
- **Recomendações**: pesos ajustáveis, exclusões, totais agregados e exportação anonimizada para
  treino.
- **Relatórios e estatísticas** de uso, sem expor dados de um perfil específico.

## Arquitetura

Monólito modular em TypeScript, com API e worker no mesmo código e duas aplicações Next.js
([ADR 0001](docs/adr/0001-monolito-modular.md)).

```mermaid
flowchart LR
  web["Site (Next.js)"] --> api["API NestJS · REST /v1"]
  admin["Painel (Next.js)"] --> api
  api --> pg[(PostgreSQL 18)]
  api --> valkey[(Valkey)]
  api --> meili[(Meilisearch)]
  api --> s3[(S3)]
  worker["Worker: fila, outbox, sincronização, FFmpeg, e-mail"] --> pg
  worker --> meili
  worker --> s3
  worker --> ext["TMDB · Wikidata · AniList · Internet Archive"]
```

| Camada       | Tecnologias                                                                                 |
| ------------ | ------------------------------------------------------------------------------------------- |
| API e worker | NestJS, Kysely com migrations reversíveis, fila de tarefas e outbox no PostgreSQL, OpenAPI  |
| Web e painel | Next.js, React 19, Tailwind CSS v4, next-intl, Shaka Player                                 |
| Dados        | PostgreSQL 18, Valkey (sessões e limites), Meilisearch (busca), S3 (mídia)                  |
| Mídia        | FFmpeg (CMAF, DASH e HLS), URLs assinadas, limite de telas simultâneas                      |
| Operação     | Docker Compose com Caddy (HTTPS automático), OpenTelemetry, backup com teste de restauração |

```
apps/server           API NestJS (REST /v1, OpenAPI) e worker
apps/web              Site de quem assiste (Next.js)
apps/admin            Painel administrativo (Next.js)
packages/ui           Componentes React e tokens de design
packages/api-client   Cliente TypeScript gerado do OpenAPI
infra/compose         Serviços de desenvolvimento (PostgreSQL, Valkey, Meilisearch, SeaweedFS, Mailpit)
infra/production      Compose de produção, Caddyfile, backup e restauração
tests/                E2E (Playwright), carga (k6) e DAST (OWASP ZAP)
docs/                 Arquitetura, ADRs, API, modelo de dados, manuais e políticas
```

## Início rápido

**Requisitos:** Node.js 22.12+, pnpm 9 e Docker com Compose.

```bash
git clone https://github.com/LeooMatheuss/openstream.git
cd openstream
pnpm install
pnpm infra:up
cp apps/server/.env.example apps/server/.env   # troque JWT_SECRET: openssl rand -base64 48
pnpm build
pnpm db:migrate
```

Em terminais separados:

```bash
pnpm --dir apps/server start          # API    → http://localhost:4000 (documentação em /docs)
pnpm --dir apps/server start:worker   # fila, busca, sincronização, vídeo e e-mails
pnpm --dir apps/web dev               # site   → http://localhost:3000
pnpm --dir apps/admin dev             # painel → http://localhost:3001
```

Os e-mails de desenvolvimento chegam ao Mailpit, em http://localhost:8025. Para dar acesso
administrativo a uma conta já confirmada:

```bash
pnpm --dir apps/server cli grant-role voce@exemplo.org admin
```

### Dados para explorar

| Objetivo                                           | Como                                                                                       |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Instância de demonstração com curtas para assistir | `pnpm demo:seed` (remova com `pnpm demo:clean`)                                            |
| Telas com títulos fictícios, sem chamar o TMDB     | `pnpm load:seed` (remova com `pnpm load:clean`)                                            |
| Catálogo real de filmes e séries                   | Token de leitura do TMDB em `TMDB_API_TOKEN` ([instalação](docs/installation.md#catálogo)) |

Sem token do TMDB, o worker ainda traz filmes de licença aberta do Internet Archive para revisão no
painel. Mais detalhes em [instalação](docs/installation.md) e [desenvolvimento](docs/development.md).

## Produção

Um único servidor com Docker Compose, Caddy com HTTPS automático e HTTP/3, CSP com nonce, OpenTelemetry e
backup num bucket de outro provedor, com teste de restauração ([ADR 0027](docs/adr/0027-implantacao-com-docker-compose.md)).

```bash
cd infra/production
cp .env.example .env && chmod 600 .env   # preencha domínio, segredos, S3, SMTP e dados do operador
docker compose up -d --build --wait
```

O passo a passo, a atualização, o backup e a restauração estão em
[docs/deployment.md](docs/deployment.md). Antes de abrir ao público, revise os termos e a política de
privacidade com assessoria jurídica.

## Testes

A qualidade é verificada de ponta a ponta contra serviços reais, sem simulações das dependências.

| Comando                 | O que cobre                                                                             |
| ----------------------- | --------------------------------------------------------------------------------------- |
| `pnpm lint`             | ESLint e Prettier                                                                       |
| `pnpm typecheck`        | TypeScript em todos os pacotes                                                          |
| `pnpm test`             | Unidade: regras de domínio, tokens, CSRF, recomendações                                 |
| `pnpm test:integration` | API completa contra PostgreSQL, Valkey, Meilisearch, S3 e FFmpeg reais (Testcontainers) |
| `pnpm test:e2e`         | Navegador → site e painel → API → banco → worker → e-mail (Playwright)                  |
| `pnpm dast`             | Varredura de segurança OWASP ZAP no site, no painel e na API                            |
| `pnpm load:test`        | Carga com k6: navegação, busca e reprodução                                             |

O CI executa qualidade, integração, imagens Docker e DAST em cada pull request.

## Documentação

| Assunto                | Onde                                                                                                                                                                                                                               |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Arquitetura e roadmap  | [Visão geral](docs/architecture/overview.md) · [Plano sob demanda](docs/architecture/plano-sob-demanda.md)                                                                                                                         |
| Decisões               | [ADRs](docs/adr/) (registro de cada decisão de arquitetura, com contexto e alternativas)                                                                                                                                           |
| API                    | [Referência](docs/api.md) e OpenAPI em `/docs` na API                                                                                                                                                                              |
| Modelo de dados        | [Identidade](docs/data-model/identity.md) · [Catálogo](docs/data-model/catalog.md) · [Reprodução](docs/data-model/playback.md) · [Experiência](docs/data-model/experience.md) · [Administração](docs/data-model/administration.md) |
| Operação               | [Instalação](docs/installation.md) · [Desenvolvimento](docs/development.md) · [Produção](docs/deployment.md) · [Manual do painel](docs/admin-manual.md)                                                                            |
| Privacidade e conteúdo | [Retenção de dados](docs/architecture/data-retention.md) · [Política de conteúdo e licenciamento](docs/policies/content-and-licensing.md)                                                                                          |

## Contribuindo

Contribuições são bem-vindas. Leia o [guia de contribuição](CONTRIBUTING.md) antes de abrir um pull
request: ele descreve o fluxo de branches, os padrões de código e os testes esperados. Vulnerabilidades
devem ser relatadas em particular, conforme a [política de segurança](SECURITY.md).

## Licença

Distribuído sob a [GNU Affero General Public License v3.0](LICENSE). Quem oferecer o Open Stream
modificado como serviço precisa disponibilizar aos usuários o código-fonte das modificações.

Dados de catálogo fornecidos pelo [TMDB](https://www.themoviedb.org/), [Wikidata](https://www.wikidata.org/),
[AniList](https://anilist.co/) e [Internet Archive](https://archive.org/); informações de onde
assistir pela [JustWatch](https://www.justwatch.com/), via TMDB. Este produto usa a API do
TMDB, mas não é endossado nem certificado pelo TMDB.
