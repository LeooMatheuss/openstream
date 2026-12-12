# API

- Base: `http://localhost:4000/v1` (saúde em `/health/live` e `/health/ready`, sem prefixo).
- Documentação interativa: `http://localhost:4000/docs` com `SWAGGER_ENABLED=true`.
- Especificação versionada: [`packages/api-client/openapi.json`](../packages/api-client/openapi.json).
- Cliente TypeScript: `@openstream/api-client` (tipos gerados; renova a sessão automaticamente em 401).

## Autenticação

| Cliente         | Como                                                                                                                                                                                     |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Navegador       | `POST /v1/auth/login` define cookies `HttpOnly` (`os_at`, `os_rt`, `os_auth`, `os_did`). Requisições com `credentials: 'include'`. Escritas precisam vir de uma origem em `CORS_ORIGINS` |
| App nativo / TV | `POST /v1/auth/login` com `"delivery": "body"` retorna `accessToken` e `refreshToken`. Use `Authorization: Bearer <accessToken>` e `POST /v1/auth/refresh` com `{"refreshToken": "..."}` |

## Erros

Formato `application/problem+json` (RFC 9457) com `code` estável para os clientes:

```json
{
  "type": "about:blank",
  "title": "Bad Request",
  "status": 400,
  "code": "WEAK_PASSWORD",
  "detail": "A senha deve ter ao menos 10 caracteres.",
  "errors": [{ "field": "password", "messages": ["A senha deve ter ao menos 10 caracteres."] }],
  "requestId": "…"
}
```

Códigos do catálogo (Fase 2): `PROFILE_NOT_SELECTED` (409: escolha um perfil antes), `SEARCH_UNAVAILABLE` (503),
`HIDDEN_REASON_REQUIRED`, `TMDB_NOT_CONFIGURED`, `TMDB_IMPORT_FAILED`, `TMDB_IMPORT_REJECTED`,
`MATCH_ALREADY_RESOLVED`, `MATCH_TARGET_REQUIRED`.

Códigos da Fase 1: `VALIDATION_FAILED`, `WEAK_PASSWORD`, `INVALID_CREDENTIALS`, `EMAIL_NOT_VERIFIED`,
`ACCOUNT_BLOCKED`, `ACCOUNT_TEMPORARILY_LOCKED`, `RATE_LIMITED`, `INVALID_TOKEN`, `INVALID_CURRENT_PASSWORD`,
`REGISTRATION_DISABLED`, `PROFILE_LIMIT_REACHED`, `PROFILE_NAME_TAKEN`, `LAST_PROFILE`,
`KIDS_PROFILE_NEEDS_RATING`, `INVALID_MATURITY_RATING`, `INVALID_PIN`, `UNKNOWN_ROLE`, `LAST_ADMIN`,
`CANNOT_BLOCK_SELF`, `INVALID_SETTING_VALUE`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`.

## Limites de taxa (por IP)

| Rota                                                                | Limite                                                      |
| ------------------------------------------------------------------- | ----------------------------------------------------------- |
| `auth/login`                                                        | 10 por minuto (+ bloqueio da conta após 5 falhas em 15 min) |
| `auth/register`, `auth/resend-verification`, `auth/forgot-password` | 5 por hora                                                  |
| `auth/reset-password`, `auth/verify-email`                          | 10 e 20 por hora                                            |
| `auth/refresh`                                                      | 60 por minuto                                               |
| Seleção de perfil com PIN                                           | 5 tentativas por perfil a cada 15 min                       |
| `search`                                                            | 120 por minuto                                              |
| `admin/catalog/tmdb/search`, `admin/catalog/import`                 | 60 e 30 por minuto                                          |

Ao exceder: `429` com cabeçalho `Retry-After`.

## Endpoints da Fase 1

`auth/*` (register, verify-email, resend-verification, login, refresh, logout, forgot-password, reset-password),
`me` (GET/PATCH, password, deletion, sessions), `me/profiles` (CRUD e select), `maturity-ratings`,
`admin/users` (lista, detalhe, block, unblock, roles, sessions), `admin/roles`, `admin/audit-logs`, `admin/settings`.
Detalhes de cada um no OpenAPI.

## Endpoints da Fase 2

Exigem um perfil escolhido na sessão ([ADR 0012](adr/0012-perfil-ativo-na-sessao.md)); a classificação
indicativa do perfil é aplicada no servidor (título acima do limite responde 404):
`catalog/home` (fileiras), `titles/:id`, `titles/:id/seasons/:number`, `people/:id`,
`search` (`q`, `kind`, `genreId`, `providerId`, `free`, paginação), `genres`, `watch-providers`.

Painel (`catalog.read` / `catalog.manage`): `admin/catalog/titles` (lista, detalhe, `status`),
`admin/catalog/tmdb/search`, `admin/catalog/import`, `admin/catalog/sync` (GET visão geral, POST dispara —
responde 202), `admin/catalog/matches` (lista e `resolve`).

Imagens vêm como URLs absolutas das fontes (`image.tmdb.org`, `archive.org`).

## Versionamento

Prefixo `/v1`. Mudanças incompatíveis exigem `/v2` convivendo com `/v1` por um período de transição.
