# Instalação

## Requisitos

- Node.js 22.12+ (`.nvmrc`), pnpm 9 (`corepack enable`)
- Docker com Compose v2
- Portas livres: 55432 (PostgreSQL), 56379 (Valkey), 1025/8025 (Mailpit), 4000, 4100, 3000, 3001

## Passo a passo

```bash
pnpm install
pnpm infra:up                                   # PostgreSQL 18, Valkey 8, Mailpit
cp apps/server/.env.example apps/server/.env    # edite JWT_SECRET
cp apps/web/.env.example apps/web/.env.local
cp apps/admin/.env.example apps/admin/.env.local
pnpm build
pnpm db:migrate
```

Suba API, worker, web e admin (veja o README). Verifique:

```bash
curl http://localhost:4000/health/ready       # {"status":"ok","database":"ok","valkey":"ok"}
curl http://127.0.0.1:4100/health/live        # worker
```

## Variáveis do servidor

| Variável                                                           | Obrigatória | Descrição                                              |
| ------------------------------------------------------------------ | ----------- | ------------------------------------------------------ |
| `DATABASE_URL`                                                     | sim         | Conexão PostgreSQL 18                                  |
| `VALKEY_URL`                                                       | sim         | Valkey ou Redis compatível                             |
| `JWT_SECRET`                                                       | sim         | ≥ 32 caracteres aleatórios                             |
| `API_PUBLIC_URL`, `WEB_PUBLIC_URL`                                 | sim         | Usadas em links de e-mail e na checagem de origem      |
| `CORS_ORIGINS`                                                     | sim         | Origens dos apps web/admin, separadas por vírgula      |
| `SMTP_URL`, `MAIL_FROM`                                            | sim         | Envio de e-mails                                       |
| `COOKIE_DOMAIN`                                                    | produção    | Ex.: `.exemplo.org` para web e API em subdomínios      |
| `TRUST_PROXY`                                                      | produção    | Quantos proxies reversos confiáveis há à frente da API |
| `SWAGGER_ENABLED`                                                  | não         | Publica `/docs`                                        |
| `LOG_LEVEL`, `API_PORT`, `WORKER_HEALTH_PORT`, `DATABASE_POOL_MAX` | não         | Ajustes                                                |

O processo recusa iniciar se alguma variável for inválida e informa qual.

## Produção (antes da Fase 8)

Ainda não há imagens Docker oficiais. Requisitos mínimos ao operar: HTTPS (cookies `Secure` em `NODE_ENV=production`),
`TRUST_PROXY` correto, `SWAGGER_ENABLED=false`, backups do PostgreSQL e SMTP real com SPF/DKIM.
