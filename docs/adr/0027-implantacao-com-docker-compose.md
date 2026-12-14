# ADR 0027 — Implantação com imagens Docker e Compose num único servidor

- Estado: aceito (2026-12-13)
- Atualização: na Fase 10, o MediaMTX e as portas de entrada do ao vivo saíram; só o Caddy fica exposto ([ADR 0034](0034-plataforma-somente-sob-demanda.md)).

## Contexto

Até a Fase 7 não havia forma oficial de colocar uma instância no ar: quem operasse precisava montar Node,
FFmpeg, proxy e certificados à mão. O público-alvo (associações, coletivos, acervos públicos) costuma ter
um servidor e pouca equipe de operação.

## Decisão

- **Um Dockerfile com quatro alvos** (`infra/docker/Dockerfile`): `server` (API e CLI), `worker` (mesmo
  código com FFmpeg), `web` e `admin` (Next.js `standalone`). Base `node:22-trixie-slim`, dependências
  instaladas com o lockfile congelado, `pnpm deploy --prod` para o servidor, usuário sem privilégios e
  `HEALTHCHECK` em cada imagem. `NEXT_PUBLIC_API_URL` entra no build dos front-ends (vai no JavaScript).
- **Compose de produção** (`infra/production/docker-compose.yml`): PostgreSQL, Valkey, Meilisearch,
  MediaMTX, API, worker, site, painel e **Caddy** com HTTPS automático (Let's Encrypt, HTTP/3) em
  `DOMÍNIO`, `api.DOMÍNIO` e `admin.DOMÍNIO`. Só o Caddy e as portas de entrada do ao vivo ficam expostos.
  Um serviço `migrate` aplica as migrations antes da API e do worker. SeaweedFS (`s3-local`) e a pilha de
  observabilidade (`observability`) são perfis opcionais.
- Configuração só pelo `.env` (modelo em `.env.example`); dados do operador para as políticas públicas
  também (ADR 0032).
- O CI constrói as quatro imagens a cada mudança. Publicação em registro fica para quando houver versões.

## Alternativas

- **Kubernetes / Helm**: escala, mas exige uma operação que o público-alvo não tem; o Compose cobre um
  servidor e o mesmo Dockerfile serve a um cluster no futuro.
- **Nginx + Certbot**: dois componentes e renovação por cron; o Caddy resolve certificados sozinho.
- **Uma imagem por app com Dockerfiles separados**: repetiria a etapa de dependências do monorepo.

## Consequências

Instalação em poucos comandos (docs/deployment.md) e atualização com `docker compose up -d --build`.
Um servidor só é ponto único de falha: o backup fora dele (ADR 0031) é parte obrigatória da operação.
