# ADR 0003 — Sessões com token de acesso curto e refresh rotativo

- Estado: aceito (2026-12-12)

## Decisão

- Token de acesso JWT HS256 de 15 min (`sub`, `sid`); refresh opaco de 256 bits, rotativo, guardado como SHA-256.
- Reuso de refresh já trocado encerra a sessão (indício de roubo).
- Revogação imediata: ids de sessões encerradas ficam 15 min no Valkey e o guard recusa os tokens.
- Navegadores: cookies `HttpOnly`, `SameSite=Lax`, refresh restrito a `/v1/auth`, mais checagem de `Origin`.
  Apps nativos: tokens no corpo e `Authorization: Bearer`.
- Implementação própria (sem Keycloak) para reduzir infraestrutura; OIDC pode ser adicionado depois.

## Consequências

Uma consulta ao Valkey por requisição autenticada; nenhuma ao banco. Trocar `JWT_SECRET` derruba só os tokens de acesso.
