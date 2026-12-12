# ADR 0005 — Valkey no lugar do Redis

- Estado: aceito (2026-12-12)

## Decisão

Valkey 8 (licença BSD, protocolo compatível) para limite de taxa, bloqueios de login, cache de permissões e
revogação de sessões. O cliente `ioredis` funciona com Redis ou Valkey.

## Consequências

Sem restrição de licença para quem redistribuir o projeto; troca transparente se o operador preferir Redis.
