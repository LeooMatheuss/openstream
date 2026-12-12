# ADR 0010 — Fila de tarefas no PostgreSQL

- Estado: aceito (2026-12-12). Ajusta a previsão do [ADR 0004](0004-outbox-transacional.md).

## Contexto

A sincronização do catálogo gera milhares de tarefas pequenas (importar um título, processar um item do
acervo) com novas tentativas e agendamento recorrente. O ADR 0004 previa BullMQ para filas pesadas.

## Decisão

Tabela `jobs` no próprio PostgreSQL, sem nova dependência:

- reserva com `FOR UPDATE SKIP LOCKED` e concessão (`locked_until`), para que uma tarefa abandonada por um
  worker que caiu volte à fila;
- `dedupe_key` único evita tarefas repetidas (as recorrentes usam `tipo@período`);
- novas tentativas com espera exponencial (30 s × 2ⁿ, até 1 h); `PermanentJobError` encerra sem repetir;
- agendador no worker, verificado a cada minuto;
- tarefas concluídas apagadas após 14 dias; execuções de sincronização (`sync_runs`), após 90.

## Consequências

Enfileirar participa da mesma transação da mudança. O volume da Fase 2 (dezenas de milhares de tarefas por
dia) está muito abaixo do limite do PostgreSQL. A transcodificação da Fase 3 será reavaliada com medição;
só então uma fila dedicada (BullMQ) seria introduzida, se houver necessidade mensurável.
