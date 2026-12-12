# ADR 0001 — Monólito modular com API e worker

- Estado: aceito (2026-12-12)

## Contexto

O escopo é amplo (catálogo, mídia, licenças, ao vivo), mas não há carga medida que justifique microsserviços.

## Decisão

Um único código NestJS (`apps/server`) com dois pontos de entrada: `main.api.ts` (HTTP) e `main.worker.ts`
(tarefas assíncronas). Módulos de domínio com limites explícitos e comunicação por serviços exportados ou outbox.

## Consequências

Deploy e depuração simples; API e worker escalam separadamente. Extrair um módulo para serviço exige
apenas trocar chamadas internas por HTTP/eventos, sem reescrever o domínio.
