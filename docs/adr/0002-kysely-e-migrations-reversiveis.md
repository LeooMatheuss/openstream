# ADR 0002 — Kysely e migrations reversíveis

- Estado: aceito (2026-12-12)

## Contexto

Requisito: migrations reversíveis. Prisma e Drizzle não geram `down`. Consultas de catálogo serão complexas.

## Decisão

Kysely (query builder tipado, próximo do SQL) com migrations TypeScript `up`/`down`, registradas
explicitamente em `migrations/index.ts`. Tipos das tabelas mantidos à mão em `schema.ts`.

## Consequências

SQL explícito e revisável; `sql.raw` proibido pelo lint. Custo: manter `schema.ts` em sincronia
(revisão no PR e testes de integração pegam divergências).
